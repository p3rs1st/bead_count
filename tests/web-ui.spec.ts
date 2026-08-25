import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test as base } from "@playwright/test";
import type { Locator, Page } from "@playwright/test";
import JSZip from "jszip";
import * as XLSX from "xlsx";
import { createBackupZipBase64 } from "../src/lib/files";
import { MARD_COCO_221_COLORS } from "../src/lib/palette";

const STORAGE_KEY = "bead-count/state/v1";
const UI_ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases", "ui");
const GENERATED_LEGEND_PATTERN_PATH = path.join(
  process.cwd(),
  "docs",
  "test-cases",
  "patterns",
  "generated-legend-priority-pattern.jpg",
);
const GENERATED_INCOMPLETE_LEGEND_PATTERN_PATH = path.join(
  process.cwd(),
  "docs",
  "test-cases",
  "patterns",
  "generated-incomplete-legend-pattern.jpg",
);
const GENERATED_GRID_PATTERN_PATH = path.join(
  process.cwd(),
  "docs",
  "test-cases",
  "patterns",
  "generated-grid-pattern.jpg",
);
const REAL_WEBP_PATTERN_FIXTURES = [
  {
    id: "pixelbeads-cute-cat",
    patternName: "真实猫咪图纸",
    localImagePath: path.join(process.cwd(), "docs", "test-cases", "patterns", "pixelbeads-cute-cat.webp"),
    metadataPath: path.join(process.cwd(), "docs", "test-cases", "patterns", "pixelbeads-cute-cat.json"),
    expectedDetailRowText: "M H7 / C B09",
  },
  {
    id: "pixelbeads-spongebob",
    patternName: "真实海绵宝宝图纸",
    localImagePath: path.join(process.cwd(), "docs", "test-cases", "patterns", "pixelbeads-spongebob.webp"),
    metadataPath: path.join(process.cwd(), "docs", "test-cases", "patterns", "pixelbeads-spongebob.json"),
    expectedDetailRowText: undefined,
  },
] as const;
const WEB_IMPORT_EXCEL_PATH = path.join(UI_ARTIFACT_DIR, "web-import-deltas.xlsx");
const WEB_MISSING_AMOUNT_EXCEL_PATH = path.join(UI_ARTIFACT_DIR, "web-missing-amount-deltas.xlsx");
const WEB_IMPORT_BACKUP_PATH = path.join(UI_ARTIFACT_DIR, "web-import-backup.zip");
const WEB_DIRTY_BACKUP_PATH = path.join(UI_ARTIFACT_DIR, "web-dirty-backup.zip");
const WEB_MISSING_PATTERN_IMAGE_BACKUP_PATH = path.join(UI_ARTIFACT_DIR, "web-missing-pattern-image-backup.zip");
const WEB_MALFORMED_PATTERN_IMAGE_MAP_BACKUP_PATH = path.join(UI_ARTIFACT_DIR, "web-malformed-pattern-image-map-backup.zip");
const WEB_EMPTY_EXCEL_PATH = path.join(UI_ARTIFACT_DIR, "web-empty-deltas.xlsx");
const WEB_INVALID_BACKUP_PATH = path.join(UI_ARTIFACT_DIR, "web-invalid-backup.zip");
const WEB_CORRUPT_MANIFEST_BACKUP_PATH = path.join(UI_ARTIFACT_DIR, "web-corrupt-manifest-backup.zip");
const WEB_MISSING_MANIFEST_BACKUP_PATH = path.join(UI_ARTIFACT_DIR, "web-missing-manifest-backup.zip");
const WEB_INCOMPATIBLE_BACKUP_PATH = path.join(UI_ARTIFACT_DIR, "web-incompatible-backup.zip");
const WEB_INCOMPLETE_BACKUP_PATH = path.join(UI_ARTIFACT_DIR, "web-incomplete-backup.zip");
const WEB_INVALID_PATTERN_PATH = path.join(UI_ARTIFACT_DIR, "invalid-pattern.txt");
const WINDOWED_LIST_CHECKED_ITEMS = [
  "inventory window shows initial mounted count and hidden color summary",
  "inventory show-more control keeps range text and processing aria label",
  "inventory show-more expands hidden rows without changing inventory",
  "inventory collapse control keeps range text and processing aria label",
  "inventory collapse hides extra rows without changing inventory",
  "pattern list window shows initial mounted count and hidden pattern summary",
  "pattern list show-more control keeps range text and processing aria label",
  "pattern list show-more expands hidden rows without changing patterns or inventory",
  "pattern detail window shows initial mounted count and hidden color summary",
  "pattern detail show-more control keeps range text and processing aria label",
  "pattern detail show-more expands hidden rows without changing patterns or inventory",
  "pattern detail collapse control keeps range text and processing aria label",
  "pattern detail collapse hides extra rows without changing patterns or inventory",
  "pattern list collapse control keeps range text and processing aria label",
  "pattern list collapse hides extra rows without changing patterns or inventory",
  "account list window shows initial mounted count and hidden account summary",
  "account show-more control keeps range text and processing aria label",
  "account show-more expands hidden rows without switching accounts",
  "account collapse control keeps range text and processing aria label",
  "account collapse hides extra rows without switching accounts",
] as const;
const TEST_PATTERN_IMAGE_URI = `data:image/jpeg;base64,${readFileSync(
  GENERATED_LEGEND_PATTERN_PATH,
  "base64",
)}`;
const TEST_GRID_PATTERN_IMAGE_URI = `data:image/jpeg;base64,${readFileSync(GENERATED_GRID_PATTERN_PATH, "base64")}`;
const STABLE_BACKUP_FIXTURE_EXPORTED_AT = "2026-07-27T00:00:00.000Z";
const STABLE_BACKUP_FIXTURE_ENTRY_DATE = new Date(STABLE_BACKUP_FIXTURE_EXPORTED_AT);
const stableBackupZipFileOptions = { date: STABLE_BACKUP_FIXTURE_ENTRY_DATE, createFolders: false };
const stableTimestampedDownloadName = (fileName: string) =>
  fileName.replace(/_\d+(\.(?:xlsx|zip))$/, "_<timestamp>$1");
type RealWebpPatternMetadata = {
  name: string;
  sourcePage: string;
  sourceImage: string;
  expectedSummaryFromSourcePage: {
    totalBeads: number;
    colorCount: number;
    gridSize: string;
  };
};

const realWebpPatternFixtures = REAL_WEBP_PATTERN_FIXTURES.map((fixture) => ({
  ...fixture,
  metadata: JSON.parse(readFileSync(fixture.metadataPath, "utf8")) as RealWebpPatternMetadata,
}));

type ConsoleDiagnostics = {
  consoleErrors: string[];
  consoleWarnings: string[];
};

const collectConsoleDiagnostics = (page: Page) => {
  const consoleErrors: string[] = [];
  const consoleWarnings: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
    if (message.type() === "warning") {
      consoleWarnings.push(message.text());
    }
  });
  page.on("pageerror", (error) => {
    consoleErrors.push(error.message);
  });
  return { consoleErrors, consoleWarnings };
};

const test = base.extend<{ consoleDiagnostics: ConsoleDiagnostics }>({
  consoleDiagnostics: [
    async ({ page }, use) => {
      const diagnostics = collectConsoleDiagnostics(page);
      await use(diagnostics);
      expect(diagnostics.consoleErrors).toEqual([]);
      expect(diagnostics.consoleWarnings).toEqual([]);
    },
    { auto: true },
  ],
});

const seededState = {
  activeAccountId: "acct_a",
  accounts: [
    { id: "acct_a", name: "主账号", createdAt: "2026-07-27T00:00:00.000Z" },
    { id: "acct_b", name: "备用账号", createdAt: "2026-07-27T00:00:00.000Z" },
  ],
  dataByAccount: {
    acct_a: {
      inventory: [
        { id: "F2", mard: "F2", coco: "C02", count: 100, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "B2", mard: "B2", coco: "F08", count: 80, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "C5", mard: "C5", coco: "H07", count: 15, updatedAt: "2026-07-27T00:00:00.000Z" },
      ],
      patterns: [
        {
          id: "pattern_legend",
          name: "优先级测试图纸",
          imageUri: TEST_PATTERN_IMAGE_URI,
          importedAt: "2026-07-27T00:00:00.000Z",
          beads: [
            { key: "F2::C02", mard: "F2", coco: "C02", count: 12, colorHex: "#F73D48" },
            { key: "F3::C03", mard: "F3", coco: "C03", count: 8, colorHex: "#EF4D3E" },
          ],
          status: "available",
          recognitionStatus: "success",
          recognition: {
            method: "legend-usage",
            confidence: "high",
            note: "已优先读取图纸色号用量栏；未使用豆子颜色估算。",
          },
        },
      ],
    },
    acct_b: {
      inventory: [
        { id: "H7", mard: "H7", coco: "B09", count: 7, updatedAt: "2026-07-27T00:00:00.000Z" },
      ],
      patterns: [],
    },
  },
};

const emptyState = {
  activeAccountId: "acct_default",
  accounts: [
    { id: "acct_default", name: "默认账号", createdAt: "2026-07-27T00:00:00.000Z" },
  ],
  dataByAccount: {
    acct_default: {
      inventory: [],
      patterns: [],
    },
  },
};

const accountManagementState = {
  activeAccountId: "acct_a",
  accounts: [
    { id: "acct_a", name: "主账号", createdAt: "2026-07-27T00:00:00.000Z" },
    { id: "acct_b", name: "备用账号", createdAt: "2026-07-27T00:00:00.000Z" },
    { id: "acct_c", name: "临时账号", createdAt: "2026-07-27T00:00:00.000Z" },
    { id: "acct_target", name: "达标账号", createdAt: "2026-07-27T00:00:00.000Z" },
  ],
  dataByAccount: {
    acct_a: {
      inventory: [
        { id: "F2", mard: "F2", coco: "C02", count: 100, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "B2", mard: "B2", coco: "F08", count: 80, updatedAt: "2026-07-27T00:00:00.000Z" },
      ],
      patterns: [
        {
          id: "pattern_account",
          name: "账号图纸",
          importedAt: "2026-07-27T00:00:00.000Z",
          beads: [
            { key: "B2::F08", mard: "B2", coco: "F08", count: 8, colorHex: "#64F343" },
            { key: "F2::C02", mard: "F2", coco: "C02", count: 12, colorHex: "#F73D48" },
          ],
          status: "available",
          recognitionStatus: "success",
          recognition: {
            method: "legend-usage",
            confidence: "high",
            note: "账号列表测试图纸。",
          },
        },
      ],
    },
    acct_b: {
      inventory: [
        { id: "H7", mard: "H7", coco: "B09", count: 7, updatedAt: "2026-07-27T00:00:00.000Z" },
      ],
      patterns: [],
    },
    acct_c: {
      inventory: [
        { id: "C5", mard: "C5", coco: "H07", count: 5, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "F3", mard: "F3", coco: "C03", count: 6, updatedAt: "2026-07-27T00:00:00.000Z" },
      ],
      patterns: [],
    },
    acct_target: {
      inventory: [
        { id: "B2", mard: "B2", coco: "F08", count: 10, updatedAt: "2026-07-27T00:00:00.000Z" },
      ],
      patterns: [],
    },
  },
};

const patternActionState = {
  activeAccountId: "acct_patterns",
  accounts: [
    { id: "acct_patterns", name: "图纸账号", createdAt: "2026-07-27T00:00:00.000Z" },
  ],
  dataByAccount: {
    acct_patterns: {
      inventory: [
        { id: "F2", mard: "F2", coco: "C02", count: 40, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "B2", mard: "B2", coco: "F08", count: 30, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "C5", mard: "C5", coco: "H07", count: 6, updatedAt: "2026-07-27T00:00:00.000Z" },
      ],
      patterns: [
        {
          id: "pattern_enough",
          name: "库存充足图纸",
          imageUri: TEST_PATTERN_IMAGE_URI,
          importedAt: "2026-07-27T00:00:00.000Z",
          beads: [
            { key: "F2::C02", mard: "F2", coco: "C02", count: 12, colorHex: "#F73D48" },
            { key: "B2::F08", mard: "B2", coco: "F08", count: 8, colorHex: "#64F343" },
          ],
          status: "available",
          recognitionStatus: "success",
          recognition: {
            method: "legend-usage",
            confidence: "high",
            note: "库存充足图纸识别成功。",
          },
        },
        {
          id: "pattern_shortage",
          name: "库存不足图纸",
          imageUri: TEST_GRID_PATTERN_IMAGE_URI,
          importedAt: "2026-07-27T00:00:00.000Z",
          beads: [
            { key: "C5::H07", mard: "C5", coco: "H07", count: 10, colorHex: "#06ABE3" },
          ],
          status: "available",
          recognitionStatus: "success",
          recognition: {
            method: "grid-color-count",
            confidence: "medium",
            note: "库存不足图纸识别成功。",
          },
        },
      ],
    },
  },
};

const emptyUsagePatternState = {
  activeAccountId: "acct_empty_usage_pattern",
  accounts: [
    { id: "acct_empty_usage_pattern", name: "空用量图纸账号", createdAt: "2026-07-27T00:00:00.000Z" },
  ],
  dataByAccount: {
    acct_empty_usage_pattern: {
      inventory: [
        { id: "F2", mard: "F2", coco: "C02", count: 12, updatedAt: "2026-07-27T00:00:00.000Z" },
      ],
      patterns: [
        {
          id: "pattern_empty_usage_success",
          name: "空用量成功图纸",
          imageUri: TEST_GRID_PATTERN_IMAGE_URI,
          importedAt: "2026-07-27T00:00:00.000Z",
          beads: [],
          status: "available",
          recognitionStatus: "success",
          recognition: {
            method: "grid-color-count",
            confidence: "low",
            note: "识别完成但没有可操作图纸用量。",
          },
        },
      ],
    },
  },
};

const longPatternShortageState = {
  activeAccountId: "acct_long_pattern",
  accounts: [
    { id: "acct_long_pattern", name: "长缺口账号", createdAt: "2026-07-27T00:00:00.000Z" },
  ],
  dataByAccount: {
    acct_long_pattern: {
      inventory: [],
      patterns: [
        {
          id: "pattern_long_shortage",
          name: "长缺口图纸",
          imageUri: TEST_GRID_PATTERN_IMAGE_URI,
          importedAt: "2026-07-27T00:00:00.000Z",
          beads: MARD_COCO_221_COLORS.slice(0, 8).map((color) => ({
            key: `${color.mard}::${color.coco}`,
            mard: color.mard,
            coco: color.coco,
            count: 6,
            colorHex: color.hex ?? "#AAB5C0",
          })),
          status: "available",
          recognitionStatus: "success",
          recognition: {
            method: "grid-color-count",
            confidence: "medium",
            note: "长缺口图纸测试。",
          },
        },
      ],
    },
  },
};

const longPatternDeductState = {
  activeAccountId: "acct_long_deduct",
  accounts: [
    { id: "acct_long_deduct", name: "长扣减账号", createdAt: "2026-07-27T00:00:00.000Z" },
  ],
  dataByAccount: {
    acct_long_deduct: {
      inventory: MARD_COCO_221_COLORS.slice(0, 8).map((color) => ({
        id: color.mard,
        mard: color.mard,
        coco: color.coco,
        count: 10,
        updatedAt: "2026-07-27T00:00:00.000Z",
      })),
      patterns: [
        {
          id: "pattern_long_deduct",
          name: "长扣减图纸",
          imageUri: TEST_GRID_PATTERN_IMAGE_URI,
          importedAt: "2026-07-27T00:00:00.000Z",
          beads: MARD_COCO_221_COLORS.slice(0, 8).map((color) => ({
            key: `${color.mard}::${color.coco}`,
            mard: color.mard,
            coco: color.coco,
            count: 6,
            colorHex: color.hex ?? "#AAB5C0",
          })),
          status: "available",
          recognitionStatus: "success",
          recognition: {
            method: "grid-color-count",
            confidence: "medium",
            note: "长扣减图纸测试。",
          },
        },
      ],
    },
  },
};

const longQueryDemandState = {
  activeAccountId: "acct_long_query",
  accounts: [
    { id: "acct_long_query", name: "长需求账号", createdAt: "2026-07-27T00:00:00.000Z" },
  ],
  dataByAccount: {
    acct_long_query: {
      inventory: [
        { id: "C5", mard: "C5", coco: "H07", count: 2, updatedAt: "2026-07-27T00:00:00.000Z" },
      ],
      patterns: [12, 10, 8, 6].map((count, index) => ({
        id: `pattern_query_demand_${index + 1}`,
        name: `查询需求图纸${index + 1}`,
        imageUri: TEST_GRID_PATTERN_IMAGE_URI,
        importedAt: "2026-07-27T00:00:00.000Z",
        beads: [
          { key: "C5::H07", mard: "C5", coco: "H07", count, colorHex: "#06ABE3" },
        ],
        status: "available",
        recognitionStatus: "success",
        recognition: {
          method: "grid-color-count",
          confidence: "medium",
          note: "查询颜色长需求测试。",
        },
      })),
    },
  },
};

const patternRerunState = {
  ...patternActionState,
  dataByAccount: {
    acct_patterns: {
      ...patternActionState.dataByAccount.acct_patterns,
      inventory: [
        ...patternActionState.dataByAccount.acct_patterns.inventory,
        { id: "F3", mard: "F3", coco: "C03", count: 10, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "F4", mard: "F4", coco: "C06", count: 10, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "G1", mard: "G1", coco: "Z02", count: 10, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "H7", mard: "H7", coco: "B09", count: 10, updatedAt: "2026-07-27T00:00:00.000Z" },
      ],
    },
  },
};

const failedPatternRecoveryState = {
  activeAccountId: "acct_failed_pattern",
  accounts: [
    { id: "acct_failed_pattern", name: "失败图纸账号", createdAt: "2026-07-27T00:00:00.000Z" },
  ],
  dataByAccount: {
    acct_failed_pattern: {
      inventory: [
        { id: "F2", mard: "F2", coco: "C02", count: 40, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "F3", mard: "F3", coco: "C03", count: 20, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "F4", mard: "F4", coco: "C06", count: 20, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "G1", mard: "G1", coco: "Z02", count: 20, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "H7", mard: "H7", coco: "B09", count: 20, updatedAt: "2026-07-27T00:00:00.000Z" },
      ],
      patterns: [
        {
          id: "pattern_failed_recovery",
          name: "待恢复失败图纸",
          imageUri: TEST_PATTERN_IMAGE_URI,
          importedAt: "2026-07-27T00:00:00.000Z",
          beads: [],
          status: "available",
          recognitionStatus: "failed",
          recognition: {
            confidence: "low",
            note: "待恢复失败图纸 识别失败。图片加载失败，请重新识别。",
          },
        },
      ],
    },
  },
};

const windowedListState = {
  activeAccountId: "acct_windowed_lists",
  accounts: [
    { id: "acct_windowed_lists", name: "长列表账号", createdAt: "2026-07-27T00:00:00.000Z" },
    ...Array.from({ length: 13 }, (_, index) => ({
      id: `acct_windowed_extra_${index + 1}`,
      name: `窗口账号${String(index + 2).padStart(2, "0")}`,
      createdAt: "2026-07-27T00:00:00.000Z",
    })),
  ],
  dataByAccount: {
    acct_windowed_lists: {
      inventory: MARD_COCO_221_COLORS.slice(0, 60).map((color, index) => ({
        id: `window_inventory_${index + 1}`,
        mard: color.mard,
        coco: color.coco,
        count: 1,
        updatedAt: "2026-07-27T00:00:00.000Z",
      })),
      patterns: [
        ...MARD_COCO_221_COLORS.slice(0, 12).map((color, index) => ({
          id: `window_pattern_${index + 1}`,
          name: `窗口图纸${String(index + 1).padStart(2, "0")}`,
          importedAt: "2026-07-27T00:00:00.000Z",
          beads: [
            {
              key: `${color.mard}::${color.coco}`,
              mard: color.mard,
              coco: color.coco,
              count: 1,
              colorHex: color.hex ?? "#AAB5C0",
            },
          ],
          status: "available",
          recognitionStatus: "success",
          recognition: {
            method: "legend-usage",
            confidence: "high",
            note: "长列表窗口化测试。",
          },
        })),
        {
          id: "window_pattern_detail_long",
          name: "长明细图纸",
          importedAt: "2026-07-27T00:00:00.000Z",
          beads: MARD_COCO_221_COLORS.slice(0, 30).map((color) => ({
            key: `${color.mard}::${color.coco}`,
            mard: color.mard,
            coco: color.coco,
            count: 1,
            colorHex: color.hex ?? "#AAB5C0",
          })),
          status: "available",
          recognitionStatus: "success",
          recognition: {
            method: "legend-usage",
            confidence: "high",
            note: "长图纸明细窗口化测试。",
          },
        },
      ],
    },
    ...Object.fromEntries(
      Array.from({ length: 13 }, (_, index) => [
        `acct_windowed_extra_${index + 1}`,
        { inventory: [], patterns: [] },
      ]),
    ),
  },
};

const seedPageState = async (page: Page, state: unknown) => {
  await page.addInitScript(({ key, value }) => {
    const seedFlag = `${key}/seeded`;
    if (window.sessionStorage.getItem(seedFlag)) {
      return;
    }
    window.localStorage.setItem(key, JSON.stringify(value));
    window.sessionStorage.setItem(seedFlag, "1");
  }, { key: STORAGE_KEY, value: state });
};
const failNextStateLoadOnStartup = async (page: Page, errorMessage: string) => {
  await page.addInitScript(({ storageKey, message }) => {
    const originalGetItem = Storage.prototype.getItem;
    const loadFailureFlag = `${storageKey}/load-failed`;
    Storage.prototype.getItem = function getItemWithOneFailure(key: string) {
      if (key === storageKey && window.sessionStorage.getItem(loadFailureFlag) !== "1") {
        window.sessionStorage.setItem(loadFailureFlag, "1");
        throw new Error(message);
      }
      return originalGetItem.call(this, key);
    };
  }, { storageKey: STORAGE_KEY, message: errorMessage });
};
const seedCorruptStateOnStartup = async (page: Page, rawState: string) => {
  await page.addInitScript(({ key, value }) => {
    window.localStorage.setItem(key, value);
  }, { key: STORAGE_KEY, value: rawState });
};

const operationNotice = (page: Page) => page.getByLabel("操作通知", { exact: true });
const textInputByLabel = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const batchCodesInput = (page: Page) => page.getByPlaceholder("每行一种颜色，例如：\nA01 C01\nA02,C02\nF2 5\nC02 -2\nA03 C03 5");
const batchDeltaInput = (page: Page) => page.getByPlaceholder("每种同增删数量，可留空用每行数量");
const accountNameInput = (page: Page) => page.getByRole("textbox", { name: "重命名账号名称", exact: true });
const dynamicActionButton = (page: Page, name: RegExp) => page.getByRole("button", { name });
const getSingleClearButton = (page: Page) => dynamicActionButton(page, /^(清空单色编辑(，处理中)?|单色编辑暂无内容可清空)$/);
const getBatchResetButton = (page: Page) => dynamicActionButton(page, /^(重置批量输入(，处理中)?|批量输入暂无内容可重置)$/);
const getQueryClearButton = (page: Page) => dynamicActionButton(page, /^(清空查询颜色(，处理中)?|查询颜色暂无内容可清空)$/);
const getInventorySearchClearButton = (page: Page) => dynamicActionButton(page, /^(清空库存搜索(，处理中)?|库存搜索暂无内容可清空)$/);
const getInventoryResetButton = (page: Page) => dynamicActionButton(page, /^(恢复全部库存筛选和搜索(，处理中)?|库存已显示全部筛选和搜索)$/);
const getLowStockTargetResetButton = (page: Page) => dynamicActionButton(page, /^(重置(无效)?补货目标(，处理中)?|补货目标已是默认值)$/);
const getPatternNameClearButton = (page: Page) => dynamicActionButton(page, /^(清空图纸名称(，处理中)?|图纸名称暂无内容可清空)$/);
const getPatternSearchClearButton = (page: Page) => dynamicActionButton(page, /^(清空图纸搜索(，处理中)?|图纸搜索暂无内容可清空)$/);
const getPatternResetButton = (page: Page) => dynamicActionButton(page, /^(恢复全部图纸筛选和搜索(，处理中)?|图纸已显示全部筛选和搜索)$/);
const getAccountSearchClearButton = (page: Page) => dynamicActionButton(page, /^(清空账号搜索(，处理中)?|账号搜索暂无内容可清空)$/);
const getAccountSearchRestoreButton = (page: Page) => dynamicActionButton(page, /^(恢复全部账号搜索(，处理中)?|账号已显示全部搜索结果)$/);
const getAccountCreateNameClearButton = (page: Page) => dynamicActionButton(page, /^(清空新账号名称(，处理中)?|新账号名称暂无内容可清空)$/);
const getAccountCreateButton = (page: Page) => dynamicActionButton(page, /^创建账号并切换(，(待名称|名称重复|检查中|保存中))?$/);
const getRenameAccountNameClearButton = (page: Page) => dynamicActionButton(page, /^(清空重命名账号名称(，处理中)?|重命名账号名称暂无内容可清空)$/);
const getRenameAccountSaveButton = (page: Page) => dynamicActionButton(page, /^保存重命名账号(，(待名称|未改名|名称重复|检查中|保存中))?$/);
const escapeRegexText = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const patternActionButton = (page: Page, patternName: string, action: string) =>
  dynamicActionButton(page, new RegExp(`^${escapeRegexText(patternName)} ${escapeRegexText(action)}(，.+)?$`));
const replaceInputValue = async (input: Locator, value: string) => {
  await input.fill(value);
  if (await input.inputValue() !== value) {
    await input.evaluate((element, nextValue) => {
      const inputElement = element as HTMLInputElement | HTMLTextAreaElement;
      inputElement.value = nextValue;
      inputElement.dispatchEvent(new Event("input", { bubbles: true }));
      inputElement.dispatchEvent(new Event("change", { bubbles: true }));
    }, value);
  }
  await expect(input).toHaveValue(value);
};
const failNthStateSave = async (page: Page, failureNumber: number, errorMessage: string) => {
  await page.evaluate(({ storageKey, message, failAt }) => {
    const originalSetItem = Storage.prototype.setItem;
    let stateSaveCount = 0;
    (window as typeof window & { __restoreBeadCountSetItem?: () => void }).__restoreBeadCountSetItem = () => {
      Storage.prototype.setItem = originalSetItem;
    };
    Storage.prototype.setItem = function setItemWithOneFailure(key: string, value: string) {
      if (key === storageKey) {
        stateSaveCount += 1;
      }
      if (key === storageKey && stateSaveCount === failAt) {
        throw new Error(message);
      }
      return originalSetItem.call(this, key, value);
    };
  }, { storageKey: STORAGE_KEY, message: errorMessage, failAt: failureNumber });
};
const failNextStateSave = async (page: Page, errorMessage: string) => failNthStateSave(page, 1, errorMessage);
const restoreStateSave = async (page: Page) => {
  await page.evaluate(() => {
    (window as typeof window & { __restoreBeadCountSetItem?: () => void }).__restoreBeadCountSetItem?.();
    delete (window as typeof window & { __restoreBeadCountSetItem?: () => void }).__restoreBeadCountSetItem;
  });
};
const failNextBrowserDownload = async (page: Page, errorMessage: string) => {
  await page.evaluate((message) => {
    const originalCreateObjectURL = URL.createObjectURL;
    let failNextDownload = true;
    (window as typeof window & { __restoreBeadCountCreateObjectURL?: () => void }).__restoreBeadCountCreateObjectURL = () => {
      URL.createObjectURL = originalCreateObjectURL;
    };
    URL.createObjectURL = function createObjectURLWithOneFailure(object: Blob | MediaSource) {
      if (failNextDownload) {
        failNextDownload = false;
        throw new Error(message);
      }
      return originalCreateObjectURL.call(URL, object);
    };
  }, errorMessage);
};
const restoreBrowserDownload = async (page: Page) => {
  await page.evaluate(() => {
    (window as typeof window & { __restoreBeadCountCreateObjectURL?: () => void }).__restoreBeadCountCreateObjectURL?.();
    delete (window as typeof window & { __restoreBeadCountCreateObjectURL?: () => void }).__restoreBeadCountCreateObjectURL;
  });
};

const snapshotActiveAccountData = async (page: Page) => page.evaluate((storageKey: string) => {
  const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
    activeAccountId?: string;
    accounts?: Array<{ id?: string; name?: string }>;
    dataByAccount?: Record<string, {
      inventory?: Array<{ mard?: string; coco?: string; count?: number }>;
      patterns?: Array<{ name?: string; status?: string; imageUri?: string; beads?: Array<{ count?: number }> }>;
    }>;
  };
  const activeAccount = saved.accounts?.find((account) => account.id === saved.activeAccountId);
  const data = activeAccount?.id ? saved.dataByAccount?.[activeAccount.id] : undefined;
  return {
    activeAccountId: saved.activeAccountId,
    activeAccountName: activeAccount?.name,
    inventory: (data?.inventory ?? [])
      .map((item) => ({ mard: item.mard, coco: item.coco, count: item.count }))
      .sort((left, right) => String(left.mard).localeCompare(String(right.mard))),
    patterns: (data?.patterns ?? [])
      .map((pattern) => ({
        name: pattern.name,
        status: pattern.status,
        imageUri: pattern.imageUri,
        beadCount: pattern.beads?.length ?? 0,
        beadTotal: pattern.beads?.reduce((sum, bead) => sum + (bead.count ?? 0), 0) ?? 0,
      }))
      .sort((left, right) => String(left.name).localeCompare(String(right.name))),
  };
}, STORAGE_KEY);

const importInvalidBackupAndExpectUnchangedInventory = async (page: Page, filePath: string, expectedMessage: string) => {
  const beforeImport = await snapshotActiveAccountData(page);

  await page.getByText("数据", { exact: true }).click();
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "导入完整数据备份到主账号" }).click();
  await (await fileChooserPromise).setFiles(filePath);
  await expect(operationNotice(page)).toContainText("解析备份");
  await expect(operationNotice(page)).toContainText(expectedMessage);
  await expect(page.getByLabel("正在处理：选择备份")).toHaveCount(0);
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeImport);
  await page.getByText("库存", { exact: true }).click();
  await expect(page.getByLabel("当前账号总览")).toContainText("主账号 · 3 色 · 195 个 · 低库存 0 色");
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("优先级测试图纸", { exact: true })).toBeVisible();
  await expect(page.getByText("备份导入图纸")).toHaveCount(0);
};

type LayoutAuditIssue = {
  kind: "text-overflow" | "small-touch-target" | "interactive-overlap" | "low-contrast-text";
  text?: string;
  role?: string;
  width?: number;
  height?: number;
  detail?: string;
};

const runLayoutAudit = async (page: Page, label: string) =>
  page.evaluate(({ auditLabel }) => {
    const visible = (element: Element) => {
      const style = window.getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        Number(style.opacity) !== 0 &&
        rect.width > 0 &&
        rect.height > 0 &&
        rect.right > 0 &&
        rect.bottom > 0 &&
        rect.left < window.innerWidth &&
        rect.top < window.innerHeight
      );
    };
    const textOf = (element: Element) => (element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    const centerPoint = (rect: DOMRect) => ({
      x: Math.min(window.innerWidth - 1, Math.max(0, rect.left + rect.width / 2)),
      y: Math.min(window.innerHeight - 1, Math.max(0, rect.top + rect.height / 2)),
    });
    const isTopmostAtCenter = (element: Element, rect: DOMRect) => {
      const point = centerPoint(rect);
      const topElements = document.elementsFromPoint(point.x, point.y);
      return topElements.some((topElement) => element === topElement || element.contains(topElement));
    };
    const isBottomTab = (item: { element: Element; text: string; rect: DOMRect }) =>
      (
        /^切换到(库存|图纸|数据|账号)页/.test(item.element.getAttribute("aria-label") ?? "") ||
        /^(库存|图纸|数据|账号)/.test(item.text)
      ) && item.rect.bottom > window.innerHeight - 90;
    const issues: Array<LayoutAuditIssue & { label: string }> = [];
    const parseRgb = (value: string) => {
      const match = value.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
      if (!match) {
        return null;
      }
      const alpha = match[4] === undefined ? 1 : Number(match[4]);
      if (alpha === 0) {
        return null;
      }
      return {
        r: Number(match[1]),
        g: Number(match[2]),
        b: Number(match[3]),
      };
    };
    const relativeLuminance = (color: { r: number; g: number; b: number }) => {
      const channel = (value: number) => {
        const scaled = value / 255;
        return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
    };
    const contrastRatio = (foreground: { r: number; g: number; b: number }, background: { r: number; g: number; b: number }) => {
      const lighter = Math.max(relativeLuminance(foreground), relativeLuminance(background));
      const darker = Math.min(relativeLuminance(foreground), relativeLuminance(background));
      return (lighter + 0.05) / (darker + 0.05);
    };
    const findBackgroundColor = (element: Element) => {
      let current: Element | null = element;
      while (current) {
        const background = parseRgb(window.getComputedStyle(current).backgroundColor);
        if (background) {
          return background;
        }
        current = current.parentElement;
      }
      return { r: 255, g: 255, b: 255 };
    };

    const activeDialog = Array.from(document.querySelectorAll("[role='dialog'], dialog, [aria-label$='对话框']"))
      .find((element) => visible(element));
    const auditRoot = activeDialog ?? document;
    const queryVisibleElements = (selector: string) =>
      Array.from(auditRoot.querySelectorAll(selector)).filter((element) => visible(element));

    queryVisibleElements("span, div, p, h1, h2, h3, button, a").forEach((element) => {
      if (!visible(element) || !textOf(element)) {
        return;
      }
      const hasTextChild = Array.from(element.children).some((child) => textOf(child));
      if (hasTextChild) {
        return;
      }
      const htmlElement = element as HTMLElement;
      const style = window.getComputedStyle(htmlElement);
      const allowsHorizontalScroll = style.overflowX === "scroll" || style.overflowX === "auto";
      const allowsVerticalScroll = style.overflowY === "scroll" || style.overflowY === "auto";
      const foreground = parseRgb(style.color);
      if (foreground) {
        const background = findBackgroundColor(element);
        const contrast = contrastRatio(foreground, background);
        const fontSize = Number.parseFloat(style.fontSize) || 14;
        const fontWeight = Number.parseInt(style.fontWeight, 10) || 400;
        const minContrast = fontSize >= 18 || fontWeight >= 700 ? 3 : 4.5;
        if (contrast < minContrast) {
          issues.push({
            label: auditLabel,
            kind: "low-contrast-text",
            text: textOf(htmlElement),
            width: htmlElement.clientWidth,
            height: htmlElement.clientHeight,
            detail: `contrast=${contrast.toFixed(2)} min=${minContrast}`,
          });
        }
      }
      if (!allowsHorizontalScroll && htmlElement.scrollWidth > Math.ceil(htmlElement.clientWidth) + 2) {
        issues.push({
          label: auditLabel,
          kind: "text-overflow",
          text: textOf(htmlElement),
          width: htmlElement.clientWidth,
          height: htmlElement.clientHeight,
          detail: `scrollWidth=${htmlElement.scrollWidth}`,
        });
      }
      if (!allowsVerticalScroll && htmlElement.scrollHeight > Math.ceil(htmlElement.clientHeight) + 3) {
        issues.push({
          label: auditLabel,
          kind: "text-overflow",
          text: textOf(htmlElement),
          width: htmlElement.clientWidth,
          height: htmlElement.clientHeight,
          detail: `scrollHeight=${htmlElement.scrollHeight}`,
        });
      }
    });

    const interactiveElements = queryVisibleElements("button, a, input, textarea, [role='button'], [tabindex]")
      .map((element) => ({
        element,
        rect: element.getBoundingClientRect(),
        text: textOf(element),
        role: element.getAttribute("role") ?? element.tagName.toLowerCase(),
      }))
      .filter((item) => item.rect.width > 0 && item.rect.height > 0)
      .filter((item) => isTopmostAtCenter(item.element, item.rect));

    interactiveElements.forEach((item) => {
      const isTextInput = item.role === "input" || item.role === "textarea";
      const minSize = isTextInput ? 32 : 34;
      if (Math.round(item.rect.width) < minSize || Math.round(item.rect.height) < minSize) {
        issues.push({
          label: auditLabel,
          kind: "small-touch-target",
          text: item.text,
          role: item.role,
          width: Math.round(item.rect.width),
          height: Math.round(item.rect.height),
        });
      }
    });

    for (let leftIndex = 0; leftIndex < interactiveElements.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < interactiveElements.length; rightIndex += 1) {
        const left = interactiveElements[leftIndex];
        const right = interactiveElements[rightIndex];
        if (left.element.contains(right.element) || right.element.contains(left.element)) {
          continue;
        }
        if (isBottomTab(left) !== isBottomTab(right)) {
          continue;
        }
        const overlapWidth = Math.min(left.rect.right, right.rect.right) - Math.max(left.rect.left, right.rect.left);
        const overlapHeight = Math.min(left.rect.bottom, right.rect.bottom) - Math.max(left.rect.top, right.rect.top);
        if (overlapWidth <= 1 || overlapHeight <= 1) {
          continue;
        }
        const overlapArea = overlapWidth * overlapHeight;
        const smallerArea = Math.min(left.rect.width * left.rect.height, right.rect.width * right.rect.height);
        if (overlapArea / smallerArea > 0.25) {
          issues.push({
            label: auditLabel,
            kind: "interactive-overlap",
            text: `${left.text || left.role} / ${right.text || right.role}`.slice(0, 80),
            detail: `overlap=${Math.round(overlapArea)} smaller=${Math.round(smallerArea)}`,
          });
        }
      }
    }

    return issues;
  }, { auditLabel: label });

test.beforeAll(() => {
  mkdirSync(UI_ARTIFACT_DIR, { recursive: true });
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    XLSX.utils.json_to_sheet([
      { mard: "F2", coco: "C02", 数量: 11 },
      { mard: "B2", coco: "F08", 数量: 4 },
      { mard: "C5", coco: "H07", 数量: -2 },
    ]),
    "库存增删",
  );
  writeFileSync(WEB_IMPORT_EXCEL_PATH, XLSX.write(workbook, { type: "buffer", bookType: "xlsx" }));
  const missingAmountWorkbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    missingAmountWorkbook,
    XLSX.utils.json_to_sheet([
      { mard: "F2", coco: "C02", 数量: "" },
      { mard: "C5", coco: "H07", 数量: 0 },
      { mard: "A5", coco: "D03", 数量: 0.5 },
      { mard: "B2", coco: "F08", 数量: 6 },
    ]),
    "库存增删",
  );
  writeFileSync(WEB_MISSING_AMOUNT_EXCEL_PATH, XLSX.write(missingAmountWorkbook, { type: "buffer", bookType: "xlsx" }));
  const emptyWorkbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(emptyWorkbook, XLSX.utils.json_to_sheet([{ note: "no bead delta columns" }]), "空导入");
  writeFileSync(WEB_EMPTY_EXCEL_PATH, XLSX.write(emptyWorkbook, { type: "buffer", bookType: "xlsx" }));
  writeFileSync(WEB_INVALID_PATTERN_PATH, "not an image");
  writeFileSync(WEB_INVALID_BACKUP_PATH, "not a backup zip");
});

test.beforeAll(async () => {
  const base64 = await createBackupZipBase64(
    { id: "acct_exported", name: "导入源账号", createdAt: "2026-07-27T00:00:00.000Z" },
    {
      inventory: [
        { id: "F2", mard: "F2", coco: "C02", count: 12, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "B2", mard: "B2", coco: "F08", count: 8, updatedAt: "2026-07-27T00:00:00.000Z" },
      ],
      patterns: [
        {
          id: "pattern_backup",
          name: "备份导入图纸",
          imageUri: TEST_GRID_PATTERN_IMAGE_URI,
          importedAt: "2026-07-27T00:00:00.000Z",
          beads: [
            { key: "F2::C02", mard: "F2", coco: "C02", count: 4, colorHex: "#F73D48" },
            { key: "B2::F08", mard: "B2", coco: "F08", count: 3, colorHex: "#64F343" },
          ],
          status: "available",
          recognitionStatus: "success",
          recognition: {
            method: "grid-color-count",
            confidence: "medium",
            note: "备份导入测试图纸。",
          },
        },
      ],
    },
    undefined,
    undefined,
    {
      exportedAt: STABLE_BACKUP_FIXTURE_EXPORTED_AT,
      entryDate: STABLE_BACKUP_FIXTURE_ENTRY_DATE,
    },
  );
  writeFileSync(WEB_IMPORT_BACKUP_PATH, Buffer.from(base64, "base64"));
  const dirtyBackupBase64 = await createBackupZipBase64(
    { id: "acct_dirty", name: "脏数据备份", createdAt: "2026-07-27T00:00:00.000Z" },
    {
      inventory: [
        { id: "F2", mard: "F2", coco: "C02", count: 5, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "A5", mard: "A5", coco: "D03", count: 0.5, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "C5", mard: "C5", coco: "H07", count: -3, updatedAt: "2026-07-27T00:00:00.000Z" },
        { id: "bad", mard: "UNKNOWN", coco: "", count: 12, updatedAt: "2026-07-27T00:00:00.000Z" },
      ],
      patterns: [
        {
          id: "pattern_dirty",
          name: "脏备份图纸",
          imageUri: TEST_GRID_PATTERN_IMAGE_URI,
          importedAt: "2026-07-27T00:00:00.000Z",
          beads: [
            { key: "F2::C02", mard: "F2", coco: "C02", count: 2, colorHex: "#F73D48" },
            { key: "A5::D03", mard: "A5", coco: "D03", count: 0.5, colorHex: "#FFE44B" },
            { key: "C5::H07", mard: "C5", coco: "H07", count: -1, colorHex: "#06ABE3" },
            { key: "unknown", mard: "UNKNOWN", coco: "", count: 9, colorHex: "#000000" },
          ],
          status: "available",
          recognitionStatus: "success",
          recognition: {
            method: "grid-color-count",
            confidence: "medium",
            note: "脏备份清洗测试图纸。",
          },
        },
        {
          id: "pattern_empty_after_clean",
          name: "清洗后空图纸",
          imageUri: TEST_GRID_PATTERN_IMAGE_URI,
          importedAt: "2026-07-27T00:00:00.000Z",
          beads: [
            { key: "A5::D03", mard: "A5", coco: "D03", count: 0.5, colorHex: "#FFE44B" },
            { key: "unknown", mard: "UNKNOWN", coco: "", count: 9, colorHex: "#000000" },
          ],
          status: "available",
          recognitionStatus: "success",
          recognition: {
            method: "grid-color-count",
            confidence: "low",
            note: "应被过滤的空图纸。",
          },
        },
      ],
    },
    undefined,
    undefined,
    {
      exportedAt: STABLE_BACKUP_FIXTURE_EXPORTED_AT,
      entryDate: STABLE_BACKUP_FIXTURE_ENTRY_DATE,
    },
  );
  writeFileSync(WEB_DIRTY_BACKUP_PATH, Buffer.from(dirtyBackupBase64, "base64"));
  const missingPatternImageBackupZip = new JSZip();
  missingPatternImageBackupZip.file(
    "bead-count-backup.json",
    JSON.stringify({
      schema: "bead-count-backup",
      version: 1,
      exportedAt: STABLE_BACKUP_FIXTURE_EXPORTED_AT,
      account: { id: "acct_missing_image", name: "缺图备份", createdAt: "2026-07-27T00:00:00.000Z" },
      data: {
        inventory: [
          { id: "C5", mard: "C5", coco: "H07", count: 6, updatedAt: "2026-07-27T00:00:00.000Z" },
        ],
        patterns: [
          {
            id: "pattern_missing_image",
            name: "缺图备份图纸",
            imageUri: "file:///missing-pattern-image.jpg",
            importedAt: "2026-07-27T00:00:00.000Z",
            beads: [
              { key: "C5::H07", mard: "C5", coco: "H07", count: 6, colorHex: "#06ABE3" },
            ],
            status: "available",
            recognitionStatus: "success",
            recognition: {
              method: "grid-color-count",
              confidence: "medium",
              note: "缺图备份导入测试图纸。",
            },
          },
        ],
      },
      patternImages: {
        pattern_missing_image: "patterns/missing-pattern-image.jpg",
      },
    }, null, 2),
    stableBackupZipFileOptions,
  );
  const missingPatternImageBackupBase64 = await missingPatternImageBackupZip.generateAsync({ type: "base64" });
  writeFileSync(WEB_MISSING_PATTERN_IMAGE_BACKUP_PATH, Buffer.from(missingPatternImageBackupBase64, "base64"));
  const malformedPatternImageMapBackupZip = new JSZip();
  malformedPatternImageMapBackupZip.file(
    "bead-count-backup.json",
    JSON.stringify({
      schema: "bead-count-backup",
      version: 1,
      exportedAt: STABLE_BACKUP_FIXTURE_EXPORTED_AT,
      account: { id: "acct_malformed_image_map", name: "脏图片映射备份", createdAt: "2026-07-27T00:00:00.000Z" },
      data: {
        inventory: [
          { id: "B2", mard: "B2", coco: "F08", count: 4, updatedAt: "2026-07-27T00:00:00.000Z" },
        ],
        patterns: [
          {
            id: "pattern_malformed_image_map",
            name: "脏图片映射图纸",
            imageUri: "file:///malformed-pattern-image-map.jpg",
            importedAt: "2026-07-27T00:00:00.000Z",
            beads: [
              { key: "B2::F08", mard: "B2", coco: "F08", count: 4, colorHex: "#64F343" },
            ],
            status: "available",
            recognitionStatus: "success",
            recognition: {
              method: "grid-color-count",
              confidence: "medium",
              note: "脏图片映射导入测试图纸。",
            },
          },
        ],
      },
      patternImages: {
        pattern_malformed_image_map: { path: "patterns/malformed-pattern-image-map.jpg" },
      },
    }, null, 2),
    stableBackupZipFileOptions,
  );
  malformedPatternImageMapBackupZip.file("patterns/malformed-pattern-image-map.jpg", readFileSync(GENERATED_GRID_PATTERN_PATH, "base64"), {
    ...stableBackupZipFileOptions,
    base64: true,
  });
  const malformedPatternImageMapBackupBase64 = await malformedPatternImageMapBackupZip.generateAsync({ type: "base64" });
  writeFileSync(WEB_MALFORMED_PATTERN_IMAGE_MAP_BACKUP_PATH, Buffer.from(malformedPatternImageMapBackupBase64, "base64"));
  const corruptManifestZip = new JSZip();
  corruptManifestZip.file("bead-count-backup.json", "{not valid json", stableBackupZipFileOptions);
  const corruptManifestBase64 = await corruptManifestZip.generateAsync({ type: "base64" });
  writeFileSync(WEB_CORRUPT_MANIFEST_BACKUP_PATH, Buffer.from(corruptManifestBase64, "base64"));
  const missingManifestZip = new JSZip();
  missingManifestZip.file("readme.txt", "missing backup manifest", stableBackupZipFileOptions);
  const missingManifestBase64 = await missingManifestZip.generateAsync({ type: "base64" });
  writeFileSync(WEB_MISSING_MANIFEST_BACKUP_PATH, Buffer.from(missingManifestBase64, "base64"));
  const incompatibleBackupZip = new JSZip();
  incompatibleBackupZip.file(
    "bead-count-backup.json",
    JSON.stringify({ schema: "bead-count-backup", version: 99, account: {}, data: { inventory: [], patterns: [] } }),
    stableBackupZipFileOptions,
  );
  const incompatibleBackupBase64 = await incompatibleBackupZip.generateAsync({ type: "base64" });
  writeFileSync(WEB_INCOMPATIBLE_BACKUP_PATH, Buffer.from(incompatibleBackupBase64, "base64"));
  const incompleteBackupZip = new JSZip();
  incompleteBackupZip.file(
    "bead-count-backup.json",
    JSON.stringify({ schema: "bead-count-backup", version: 1, account: { id: "broken", name: "坏备份" }, data: {} }),
    stableBackupZipFileOptions,
  );
  const incompleteBackupBase64 = await incompleteBackupZip.generateAsync({ type: "base64" });
  writeFileSync(WEB_INCOMPLETE_BACKUP_PATH, Buffer.from(incompleteBackupBase64, "base64"));
});

test("inventory, query, patterns, data, and accounts render without layout regressions", async ({ page, consoleDiagnostics }, testInfo) => {
  await seedPageState(page, seededState);
  const { consoleErrors, consoleWarnings } = consoleDiagnostics;

  await page.goto("/");
  await expect(page.getByText("拼豆库存", { exact: true })).toBeVisible();
  const headerOverview = page.getByLabel("当前账号总览");
  await expect(headerOverview).toContainText("主账号");
  await expect(headerOverview).toContainText("3 色 · 195 个 · 低库存 0 色");
  await expect(headerOverview).toContainText("图纸 1 张 / 20 个");
  await expect(headerOverview).toContainText("可开工 0 张 / 需补货 1 张");
  await expect(headerOverview).toContainText("已扣减 0 张");
  await expect(page.getByRole("button", { name: /切换到库存页.*3 色库存，195 个拼豆/ })).toContainText("3 色");
  await expect(page.getByRole("button", { name: /切换到图纸页.*1 张图纸，可开工 0 张，需补货 1 张/ })).toContainText("可 0/1 · 缺 1");
  await expect(page.getByRole("button", { name: /切换到数据页.*主账号 数据范围，3 色库存，195 个拼豆，1 张图纸，20 个图纸用量/ })).toContainText("3色 · 1图");
  await expect(page.getByRole("button", { name: /切换到账号页.*当前账号 主账号，共 2 个账号/ })).toContainText("主账号 · 2个");
  await expect(page.getByText("F2", { exact: true })).toBeVisible();
  await expect(page.getByText("100", { exact: true }).first()).toBeVisible();

  await page.getByPlaceholder("mard").nth(1).fill("F2");
  await expect(page.getByText("F2 / C02")).toBeVisible();
  await expect(page.getByText("100", { exact: true }).first()).toBeVisible();
  await expect(page.getByLabel("查询颜色结果")).toContainText("制作判断：当前库存 100 个，未扣减图纸合计需要 12 个，库存充足，直接制作无需补该色。");
  await expect(page.getByLabel("查询颜色图纸需求")).toContainText("1 张未扣减图纸共需 12 个");
  await expect(page.getByLabel("查询颜色图纸需求")).toContainText("按全部制作库存充足");
  await expect(page.getByLabel("查询颜色图纸需求")).toContainText("优先级测试图纸 需 12 个 · 单张充足");

  await page.screenshot({
    path: path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-inventory.png`),
    fullPage: true,
  });

  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("图纸导入到主账号")).toBeVisible();
  const patternImportFlowHint = page.getByLabel("图纸导入流程说明");
  await expect(patternImportFlowHint).toContainText("选择图片后会先加入图纸列表并显示识别中");
  await expect(patternImportFlowHint).toContainText("会优先读取色号用量栏");
  await expect(patternImportFlowHint).toContainText("无法可信读取时按格取色统计");
  await expect(patternImportFlowHint).toContainText("完成或失败都会提示");
  await expect(page.getByText("优先级测试图纸", { exact: true })).toBeVisible();
  await expect(page.getByText("识别成功 · 色号栏 · 2 色 · 未扣减")).toBeVisible();
  await page.getByText("明细", { exact: true }).click();
  await expect(page.getByLabel("图纸明细对话框")).toBeVisible();
  await expect(operationNotice(page)).toContainText("图纸明细已打开");
  await expect(operationNotice(page)).toContainText("优先级测试图纸 已进入明细查看，识别可信度：色号栏 · 高可信，共 2 色 / 20 个，当前缺 1 色 / 8 个；没有修改图纸、库存、账号数据或页面草稿。");
  await expect(page.getByText("已优先读取图纸色号用量栏；未使用豆子颜色估算。")).toBeVisible();
  await expect(page.getByText("M F2 / C C02")).toBeVisible();
  await page.getByLabel("优先级测试图纸 打开全屏").click();
  const zoomModal = page.getByLabel("全屏图纸对话框", { exact: true });
  await expect(zoomModal).toBeVisible();
  await expect(operationNotice(page)).toContainText("全屏图纸已打开");
  await expect(operationNotice(page)).toContainText("优先级测试图纸 已进入全屏查看，识别可信度：色号栏 · 高可信；可双指缩放或拖动查看细节；没有修改图纸、库存、账号数据或页面草稿。");
  await expect(zoomModal.getByText("优先级测试图纸")).toBeVisible();
  await expect(zoomModal.getByText("识别成功 · 色号栏 · 高可信 · 2 色 / 20 个 · 未扣减")).toBeVisible();
  await expect(page.getByLabel("关闭全屏图纸")).toContainText("关闭");
  await page.getByLabel("关闭全屏图纸").click();
  await expect(page.getByLabel("全屏图纸对话框", { exact: true })).toHaveCount(0);
  await expect(operationNotice(page)).toContainText("全屏图纸已关闭");
  await expect(operationNotice(page)).toContainText("优先级测试图纸 仅关闭全屏查看，没有修改图纸、库存、账号数据或页面草稿。");
  await expect(page.getByLabel("图纸明细对话框")).toBeVisible();
  await page.getByLabel("关闭图纸明细").click();
  await expect(page.getByLabel("图纸明细对话框")).toHaveCount(0);
  await expect(page.getByText("优先级测试图纸", { exact: true })).toBeVisible();

  await page.getByText("数据", { exact: true }).click();
  await expect(page.getByText("导出主账号库存 Excel")).toBeVisible();
  await expect(page.getByText("导出主账号完整备份")).toBeVisible();
  await expect(page.getByText("导入备份到主账号")).toBeVisible();
  const dataSummary = page.getByLabel("导入导出账号概览");
  await expect(dataSummary).toContainText("当前账号");
  await expect(dataSummary).toContainText("主账号");
  await expect(dataSummary).toContainText("库存规模");
  await expect(dataSummary).toContainText("3 色 / 195 个");
  await expect(dataSummary).toContainText("图纸用量");
  await expect(dataSummary).toContainText("1 张 / 20 个");
  await expect(dataSummary).toContainText("图纸状态");
  await expect(dataSummary).toContainText("可开工 0 张 / 需补货 1 张");
  await expect(dataSummary).toContainText("低库存");
  await expect(dataSummary).toContainText("0 色 / 需补 0 个");
  const disabledDataLowStockFillButton = page.getByRole("button", { name: "从数据概览填入低库存补货到批量输入，无需补货" });
  await expect(disabledDataLowStockFillButton).toHaveAttribute("aria-disabled", "true");
  await expect(disabledDataLowStockFillButton).toContainText("无需补货");
  const transferHint = page.getByLabel("完整备份导入目标提示");
  await expect(transferHint).toContainText("导入目标：主账号");
  await expect(transferHint).toContainText("备份会合并到当前账号 主账号，其他账号不会被覆盖");
  await expect(transferHint).toContainText("同色库存按数量累加，图纸会新增到列表顶部");
  const exportUsageHint = page.getByLabel("导出文件用途说明");
  await expect(exportUsageHint).toContainText("库存 Excel 只导出 主账号 的库存，适合补货核对");
  await expect(exportUsageHint).toContainText("完整备份包含该账号库存、图纸记录和图片，用于换机或迁移");
  const backupImportFileHint = page.getByLabel("完整备份导入文件说明");
  await expect(backupImportFileHint).toContainText("导入前建议先导出当前账号完整备份，方便回退");
  await expect(backupImportFileHint).toContainText("请选择本应用导出的备份 ZIP");
  await expect(backupImportFileHint).toContainText("库存 Excel 增删记录请从库存页导入");
  const backupImportSafetyHint = page.getByLabel("完整备份导入前核对");
  await expect(backupImportSafetyHint).toContainText("导入前核对");
  await expect(backupImportSafetyHint).toContainText("当前账号已有 3 色 / 195 个 库存和 1 张 / 20 个 图纸用量");
  await expect(backupImportSafetyHint).toContainText("导入前先导出完整备份");
  await expect(backupImportSafetyHint).toContainText("之后可用备份文件回退");
  await expect(page.getByText("导入完成或失败都会提示；成功时会显示本次导入和合并后的色数、拼豆、图纸、图纸用量，方便和备份前导出的文件核对。")).toBeVisible();
  const inventoryExportButton = page.getByRole("button", { name: "导出主账号库存 Excel" });
  const backupExportButton = page.getByRole("button", { name: "导出主账号完整数据备份" });
  await page.getByText("库存", { exact: true }).click();
  const mainAccountExcelImportButton = page.getByRole("button", { name: "导入 Excel 库存增删记录到主账号" });
  await expect(mainAccountExcelImportButton).toContainText("Excel 导入到主账号");
  await page.getByText("数据", { exact: true }).click();
  const beforeInventoryExportFailure = await snapshotActiveAccountData(page);
  await failNextBrowserDownload(page, "模拟库存导出下载失败");
  await inventoryExportButton.click();
  await expect(operationNotice(page)).toContainText("准备库存文件");
  await expect(operationNotice(page)).toContainText("模拟库存导出下载失败");
  await expect(operationNotice(page)).toContainText("库存导出已停止，只生成文件的操作未完成");
  await expect(operationNotice(page)).toContainText("库存、图纸、账号数据和页面草稿均未改变，可重新导出");
  await expect(page.getByLabel("正在处理：准备库存文件")).toHaveCount(0);
  await expect(inventoryExportButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeInventoryExportFailure);
  await restoreBrowserDownload(page);
  const inventoryDownloadPromise = page.waitForEvent("download");
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-file-stage-delay-ms", "450"));
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "1200"));
  await inventoryExportButton.click();
  await expect(operationNotice(page)).toContainText("库存导出已开始");
  await expect(operationNotice(page)).toContainText("主账号 的库存 Excel 已开始生成，包含 3 色、195 个拼豆");
  await expect(operationNotice(page)).toContainText("导出只生成文件，不会修改库存、图纸或账号数据，完成或失败都会提示。");
  await expect(page.getByLabel("正在处理：生成库存表")).toBeVisible();
  await expect(page.getByLabel("正在处理：生成库存表")).toHaveAttribute("role", "progressbar");
  await expect(page.getByText("主账号 · 其他操作已锁定，完成或失败都会提示；请留在当前页面。")).toBeVisible();
  await expect(inventoryExportButton).toHaveAttribute("aria-disabled", "true");
  await expect(inventoryExportButton).toHaveAttribute("aria-label", "导出主账号库存 Excel，导出中");
  await expect(inventoryExportButton).toContainText("导出中");
  await expect(backupExportButton).toHaveAttribute("aria-disabled", "true");
  await expect(backupExportButton).toHaveAttribute("aria-label", "导出主账号完整数据备份，处理中");
  await expect(backupExportButton).toContainText("导出主账号完整备份");
  await expect(page.getByRole("button", { name: /导入完整数据备份到主账号/ })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("正在处理：准备库存文件")).toBeVisible();
  const inventoryDownload = await inventoryDownloadPromise;
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-file-stage-delay-ms"));
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));
  expect(inventoryDownload.suggestedFilename()).toMatch(/^bead_inventory_主账号_\d+\.xlsx$/);
  const inventoryDownloadPath = await inventoryDownload.path();
  expect(inventoryDownloadPath).toBeTruthy();
  const inventoryWorkbook = XLSX.read(readFileSync(inventoryDownloadPath ?? ""), { type: "buffer" });
  const inventoryRows = XLSX.utils
    .sheet_to_json<Record<string, unknown>>(inventoryWorkbook.Sheets["库存"], { defval: "" })
    .sort((left, right) => String(left.mard).localeCompare(String(right.mard)));
  expect(inventoryRows).toEqual([
    { mard: "B2", coco: "F08", 数量: 80 },
    { mard: "C5", coco: "H07", 数量: 15 },
    { mard: "F2", coco: "C02", 数量: 100 },
  ]);
  await expect(operationNotice(page)).toContainText("导出库存 Excel 完成");
  await expect(operationNotice(page)).toContainText("已导出 3 色、195 个拼豆；只生成库存 Excel 文件，没有修改库存、图纸、账号数据或页面草稿。");
  const backupDownloadPromise = page.waitForEvent("download");
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-file-stage-delay-ms", "450"));
  await backupExportButton.click();
  await expect(operationNotice(page)).toContainText("完整备份导出已开始");
  await expect(operationNotice(page)).toContainText("主账号 的完整备份已开始生成，包含库存、图纸记录和图片");
  await expect(operationNotice(page)).toContainText("导出只生成文件，不会修改库存、图纸或账号数据，完成或失败都会提示。");
  await expect(page.getByLabel("正在处理：打包备份")).toBeVisible();
  await expect(page.getByLabel("正在处理：打包备份")).toHaveAttribute("role", "progressbar");
  await expect(page.getByLabel("正在处理：打包图纸 0/1")).toBeVisible();
  await expect(page.getByLabel("正在处理：打包图纸 1/1")).toBeVisible();
  await expect(page.getByText("主账号 · 其他操作已锁定，完成或失败都会提示；请留在当前页面。")).toBeVisible();
  await expect(backupExportButton).toHaveAttribute("aria-disabled", "true");
  await expect(backupExportButton).toHaveAttribute("aria-label", "导出主账号完整数据备份，导出中");
  await expect(backupExportButton).toContainText("导出中");
  await expect(inventoryExportButton).toHaveAttribute("aria-disabled", "true");
  await expect(inventoryExportButton).toHaveAttribute("aria-label", "导出主账号库存 Excel，处理中");
  await expect(inventoryExportButton).toContainText("导出主账号库存 Excel");
  await expect(page.getByRole("button", { name: /导入完整数据备份到主账号/ })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("正在处理：准备备份文件")).toBeVisible();
  const backupDownload = await backupDownloadPromise;
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-file-stage-delay-ms"));
  expect(backupDownload.suggestedFilename()).toMatch(/^bead_count_backup_主账号_\d+\.zip$/);
  const backupDownloadPath = await backupDownload.path();
  expect(backupDownloadPath).toBeTruthy();
  const backupZip = await JSZip.loadAsync(readFileSync(backupDownloadPath ?? ""));
  const backupManifestRaw = await backupZip.file("bead-count-backup.json")?.async("string");
  expect(backupManifestRaw).toBeTruthy();
  const backupManifest = JSON.parse(backupManifestRaw ?? "{}");
  expect(backupManifest.schema).toBe("bead-count-backup");
  expect(backupManifest.account.name).toBe("主账号");
  expect(backupManifest.data.inventory).toHaveLength(3);
  expect(backupManifest.data.patterns).toHaveLength(1);
  expect(Object.values(backupManifest.patternImages)).toEqual(["patterns/pattern_legend.jpg"]);
  expect(backupZip.file("patterns/pattern_legend.jpg")).toBeTruthy();
  await expect(operationNotice(page)).toContainText("导出完整数据备份完成");
  await expect(operationNotice(page)).toContainText("已导出 3 色、195 个拼豆、1 张图纸、20 个图纸用量；只生成备份文件，没有修改库存、图纸、账号列表、当前账号或页面草稿。");
  const beforeBackupExportFailure = await snapshotActiveAccountData(page);
  await failNextBrowserDownload(page, "模拟备份导出下载失败");
  await backupExportButton.click();
  await expect(operationNotice(page)).toContainText("准备备份文件");
  await expect(operationNotice(page)).toContainText("模拟备份导出下载失败");
  await expect(page.getByLabel("正在处理：准备备份文件")).toHaveCount(0);
  await expect(backupExportButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeBackupExportFailure);
  await restoreBrowserDownload(page);
  const retryBackupDownloadPromise = page.waitForEvent("download");
  await backupExportButton.click();
  const retryBackupDownload = await retryBackupDownloadPromise;
  expect(retryBackupDownload.suggestedFilename()).toMatch(/^bead_count_backup_主账号_\d+\.zip$/);
  const retryBackupDownloadPath = await retryBackupDownload.path();
  expect(retryBackupDownloadPath).toBeTruthy();
  const retryBackupZip = await JSZip.loadAsync(readFileSync(retryBackupDownloadPath ?? ""));
  const retryBackupManifestRaw = await retryBackupZip.file("bead-count-backup.json")?.async("string");
  expect(retryBackupManifestRaw).toBeTruthy();
  const retryBackupManifest = JSON.parse(retryBackupManifestRaw ?? "{}");
  expect(retryBackupManifest.schema).toBe("bead-count-backup");
  expect(retryBackupManifest.account.name).toBe("主账号");
  expect(retryBackupManifest.data.inventory).toHaveLength(3);
  expect(retryBackupManifest.data.patterns).toHaveLength(1);
  expect(Object.values(retryBackupManifest.patternImages)).toEqual(["patterns/pattern_legend.jpg"]);
  expect(retryBackupZip.file("patterns/pattern_legend.jpg")).toBeTruthy();
  await expect(operationNotice(page)).toContainText("导出完整数据备份完成");
  await expect(operationNotice(page)).toContainText("已导出 3 色、195 个拼豆、1 张图纸、20 个图纸用量；只生成备份文件，没有修改库存、图纸、账号列表、当前账号或页面草稿。");

  await page.getByText("账号", { exact: true }).click();
  await expect(page.getByText("主账号", { exact: true })).toBeVisible();
  await expect(page.getByText("备用账号", { exact: true })).toBeVisible();
  await expect(page.getByText("3 色 · 195 个 · 1 张图纸 · 图纸用量 20 个", { exact: true })).toBeVisible();
  await expect(page.getByText("可开工 0 张 · 需补货 1 张 · 已扣减 0 张", { exact: true })).toBeVisible();
  await expect(page.getByLabel("主账号 当前账号，重新选择")).toHaveAttribute(
    "aria-label",
    /3 色，195 个库存，1 张图纸，图纸用量 20 个，可开工 0 张，需补货 1 张，已扣减 0 张/,
  );
  await expect(page.getByText("1 色 · 7 个 · 0 张图纸", { exact: true })).toBeVisible();
  await page.getByText("库存", { exact: true }).click();
  await page.getByRole("button", { name: "显示缺货颜色" }).click();
  await expect(page.getByLabel("库存空结果提示")).toContainText("当前账号 主账号 在“缺货”筛选下没有库存。");
  await page.getByText("账号", { exact: true }).click();
  await page.getByText("备用账号", { exact: true }).click();
  await expect(operationNotice(page)).toContainText("账号已切换");
  await expect(operationNotice(page)).toContainText("备用账号 · 1 色、7 个拼豆、0 张图纸、0 个图纸用量；已切换当前工作账号并清空页面草稿，没有合并或修改任何账号库存、图纸数据。");
  await expect(page.getByText("备用账号 · 1 色 · 7 个")).toBeVisible();
  await page.getByText("库存", { exact: true }).click();
  await expect(page.getByText("H7", { exact: true })).toBeVisible();

  await page.screenshot({
    path: path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-accounts.png`),
    fullPage: true,
  });

  const viewport = page.viewportSize();
  const reportPath = path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-report.json`);
  writeFileSync(
    reportPath,
    `${JSON.stringify({
      project: testInfo.project.name,
      viewport,
      checked: [
        "inventory summary and swatches",
        "header overview shows current account inventory and pattern readiness",
        "header overview shows low-stock replenishment status",
        "header overview shows deducted pattern count",
        "bottom tabs show inventory, pattern, data, and active-account summaries before switching",
        "query by MARD",
        "query by MARD shows the exact stock count for the selected color",
        "query scope hint explains MARD or COCO lookup and read-only behavior",
        "query result shows related pattern demand",
        "query result shows selected color pattern demand and sufficiency",
        "pattern list and detail modal",
        "pattern detail open notice confirms stock status and unchanged inventory",
        "pattern import flow hint explains background recognition and completion feedback",
        "pattern full-screen zoom modal",
        "pattern zoom open notice confirms pattern and inventory are unchanged while viewing",
        "pattern full-screen zoom header keeps recognition method and usage context visible",
        "full-screen pattern header shows recognition method and confidence",
        "pattern detail and full-screen modals expose stable labels",
        "pattern modal close controls return to the previous context",
        "recognition method note",
        "data import/export controls",
        "data import/export controls expose explicit account-scoped action labels",
        "data screen shows current export and import target account summary",
        "data screen shows current account pattern readiness summary",
        "data screen shows current account low-stock summary",
        "data screen disables low-stock batch fill when no replenishment is needed",
        "data screen explains backup import target and merge behavior",
        "data screen explains inventory Excel versus full backup export use cases",
        "data screen explains full backup ZIP versus inventory Excel import files",
        "data screen shows import-before-backup readiness guidance",
        "data screen explains backup import completion totals for verification",
        "inventory workbook download through UI",
        "inventory workbook downloaded content matches active account",
        "inventory export start notice explains account scope and unchanged data",
        "inventory export shows busy progress and disables duplicate data actions while preparing workbook",
        "inventory export completion summarizes exported colors and bead totals",
        "inventory export completion confirms only an Excel file is generated and inventory, patterns, accounts, and page drafts stay unchanged",
        "inventory export download failure shows error notice and clears busy state",
        "inventory export download failure preserves active account data snapshot",
        "inventory export button recovers after download failure",
        "inventory export succeeds after download failure retry",
        "full backup download through UI",
        "full backup downloaded content contains account, inventory, pattern, and image",
        "full backup export start notice explains account scope and unchanged data",
        "full backup export shows busy progress and disables duplicate data actions while preparing ZIP",
        "full backup export shows packed pattern count progress while preparing ZIP",
        "full backup export completion summarizes inventory and pattern totals",
        "full backup export completion confirms only a backup file is generated and inventory, patterns, accounts, current account, and page drafts stay unchanged",
        "full backup export download failure shows error notice and clears busy state",
        "full backup export download failure preserves active account data snapshot",
        "full backup export button recovers after download failure",
        "full backup export succeeds after download failure retry",
        "account list shows inventory totals before switching",
        "account list shows pattern bead totals before switching",
        "account list shows pattern readiness totals before switching",
        "account list shows deducted pattern totals before switching",
        "account switch controls expose inventory and pattern summaries to assistive technology",
        "account switching",
        "account switch resets inventory filter to all",
      ],
      consoleErrors,
      consoleWarnings,
      downloadContent: {
        inventoryWorkbook: {
          fileName: stableTimestampedDownloadName(inventoryDownload.suggestedFilename()),
          rows: inventoryRows,
        },
        backupZip: {
          fileName: stableTimestampedDownloadName(backupDownload.suggestedFilename()),
          schema: backupManifest.schema,
          accountName: backupManifest.account.name,
          inventoryCount: backupManifest.data.inventory.length,
          patternCount: backupManifest.data.patterns.length,
          patternImages: backupManifest.patternImages,
        },
        retryBackupZip: {
          fileName: stableTimestampedDownloadName(retryBackupDownload.suggestedFilename()),
          schema: retryBackupManifest.schema,
          accountName: retryBackupManifest.account.name,
          inventoryCount: retryBackupManifest.data.inventory.length,
          patternCount: retryBackupManifest.data.patterns.length,
          patternImages: retryBackupManifest.patternImages,
        },
      },
    }, null, 2)}\n`,
  );
  expect(consoleErrors).toEqual([]);
  expect(consoleWarnings).toEqual([]);
});

test("long inventory and pattern lists render in expandable windows", async ({ page }, testInfo) => {
  await seedPageState(page, windowedListState);

  await page.goto("/");

  const inventoryFilterSummary = page.getByLabel("当前库存筛选摘要");
  const currentInventoryList = page.getByLabel("当前库存列表");
  const inventoryDisplayControls = page.getByLabel("当前库存列表显示控制");
  const hiddenInventoryColor = MARD_COCO_221_COLORS[50];
  await expect(inventoryFilterSummary).toContainText("当前筛选：全部 · 60 色 · 60 个");
  await expect(inventoryDisplayControls).toContainText("已显示 48 / 60 色");
  await expect(inventoryDisplayControls).toContainText("还有 12 色未挂载");
  await expect(page.getByRole("button", { name: "显示更多库存，剩余 12 色" })).toContainText("显示更多 12 色");
  await expect(currentInventoryList.getByText(hiddenInventoryColor.mard, { exact: true })).toHaveCount(0);

  const showMoreInventoryButton = page.getByRole("button", { name: "显示更多库存，剩余 12 色" });
  const excelChooserForInventoryShowMorePromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "导入 Excel 库存增删记录到长列表账号" }).click();
  await expect(page.getByLabel("正在处理：选择 Excel")).toBeVisible();
  await expect(showMoreInventoryButton).toHaveAttribute("aria-disabled", "true");
  await expect(showMoreInventoryButton).toHaveAttribute("aria-label", "显示更多库存，剩余 12 色，处理中");
  await expect(showMoreInventoryButton).toContainText("显示更多 12 色");
  await (await excelChooserForInventoryShowMorePromise).setFiles([]);
  await expect(page.getByLabel("正在处理：选择 Excel")).toHaveCount(0);
  await expect(showMoreInventoryButton).toHaveAttribute("aria-label", "显示更多库存，剩余 12 色");

  await showMoreInventoryButton.click();
  await expect(inventoryDisplayControls).toContainText("已显示 60 / 60 色");
  await expect(operationNotice(page)).toContainText("库存列表已展开");
  await expect(operationNotice(page)).toContainText("已从 48 / 60 色调整为显示 60 / 60 色，只调整库存列表显示范围，库存数量、单色编辑、批量输入和查询草稿均未改变。");
  await expect(currentInventoryList.getByText(hiddenInventoryColor.mard, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "收起库存列表，当前显示 60 色，收起到 48 色" })).toContainText("收起到 48 色");
  const collapseInventoryButton = page.getByRole("button", { name: "收起库存列表，当前显示 60 色，收起到 48 色" });
  const excelChooserForInventoryCollapsePromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "导入 Excel 库存增删记录到长列表账号" }).click();
  await expect(page.getByLabel("正在处理：选择 Excel")).toBeVisible();
  await expect(collapseInventoryButton).toHaveAttribute("aria-disabled", "true");
  await expect(collapseInventoryButton).toHaveAttribute("aria-label", "收起库存列表，当前显示 60 色，收起到 48 色，处理中");
  await expect(collapseInventoryButton).toContainText("收起到 48 色");
  await (await excelChooserForInventoryCollapsePromise).setFiles([]);
  await expect(page.getByLabel("正在处理：选择 Excel")).toHaveCount(0);
  await expect(collapseInventoryButton).toHaveAttribute("aria-label", "收起库存列表，当前显示 60 色，收起到 48 色");
  await collapseInventoryButton.click();
  await expect(inventoryDisplayControls).toContainText("已显示 48 / 60 色");
  await expect(operationNotice(page)).toContainText("库存列表已收起");
  await expect(operationNotice(page)).toContainText("已从 60 / 60 色调整为显示 48 / 60 色，只调整库存列表显示范围，库存数量、单色编辑、批量输入和查询草稿均未改变。");
  await expect(currentInventoryList.getByText(hiddenInventoryColor.mard, { exact: true })).toHaveCount(0);

  await page.getByText("图纸", { exact: true }).click();
  const patternFilterSummary = page.getByLabel("当前图纸筛选摘要");
  const currentPatternList = page.getByLabel("当前图纸列表");
  const patternDisplayControls = page.getByLabel("当前图纸列表显示控制");
  await expect(patternFilterSummary).toContainText("当前筛选：全部 · 13 张 · 总用量 42 个");
  await expect(patternDisplayControls).toContainText("已显示 10 / 13 张");
  await expect(patternDisplayControls).toContainText("还有 3 张未挂载");
  await expect(page.getByRole("button", { name: "显示更多图纸，剩余 3 张" })).toContainText("显示更多 3 张");
  await expect(currentPatternList.getByText("窗口图纸11", { exact: true })).toHaveCount(0);

  const showMorePatternsButton = page.getByRole("button", { name: "显示更多图纸，剩余 3 张" });
  const patternChooserForShowMorePromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "选择图纸图片并识别到长列表账号" }).click();
  await expect(page.getByLabel("正在处理：选择图纸")).toBeVisible();
  await expect(showMorePatternsButton).toHaveAttribute("aria-disabled", "true");
  await expect(showMorePatternsButton).toHaveAttribute("aria-label", "显示更多图纸，剩余 3 张，处理中");
  await expect(showMorePatternsButton).toContainText("显示更多 3 张");
  await (await patternChooserForShowMorePromise).setFiles([]);
  await expect(page.getByLabel("正在处理：选择图纸")).toHaveCount(0);
  await expect(showMorePatternsButton).toHaveAttribute("aria-label", "显示更多图纸，剩余 3 张");

  await showMorePatternsButton.click();
  await expect(patternDisplayControls).toContainText("已显示 13 / 13 张");
  await expect(operationNotice(page)).toContainText("图纸列表已展开");
  await expect(operationNotice(page)).toContainText("已从 10 / 13 张调整为显示 13 / 13 张，只调整图纸列表显示范围，图纸、库存、待导入图纸名称和当前选中图纸均未改变。");
  await expect(currentPatternList.getByText("窗口图纸11", { exact: true })).toBeVisible();
  await page.getByLabel("长明细图纸 明细").click();
  const patternDetailContent = page.getByLabel("图纸明细内容");
  const patternDetailControls = page.getByLabel("图纸明细显示控制");
  const hiddenPatternDetailColor = MARD_COCO_221_COLORS[26];
  const hiddenPatternDetailLabel = `M ${hiddenPatternDetailColor.mard} / C ${hiddenPatternDetailColor.coco}`;
  await expect(page.getByLabel("图纸明细对话框")).toBeVisible();
  await expect(patternDetailControls).toContainText("已显示 24 / 30 色");
  await expect(patternDetailControls).toContainText("还有 6 色未挂载");
  await expect(patternDetailContent.getByText(hiddenPatternDetailLabel, { exact: true })).toHaveCount(0);
  const showMorePatternDetailButton = page.getByRole("button", { name: "显示更多图纸明细，剩余 6 色" });
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-save-delay-ms", "600"));
  await page.getByLabel("长明细图纸 扣减").dispatchEvent("click");
  await expect(page.getByLabel("图纸扣减对话框")).toBeVisible();
  await page.getByRole("button", { name: "确认扣减图纸库存" }).click();
  await expect(page.getByLabel("正在处理：保存图纸")).toBeVisible();
  await expect(showMorePatternDetailButton).toHaveAttribute("aria-disabled", "true");
  await expect(showMorePatternDetailButton).toHaveAttribute("aria-label", "显示更多图纸明细，剩余 6 色，处理中");
  await expect(showMorePatternDetailButton).toContainText("显示更多 6 色");
  await expect(operationNotice(page)).toContainText("已扣减");
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-save-delay-ms"));
  await expect(page.getByLabel("图纸明细对话框")).toHaveCount(0);
  await page.getByLabel("长明细图纸 回退").click();
  await expect(page.getByLabel("回退图纸确认对话框")).toBeVisible();
  await page.getByRole("button", { name: "确认回退图纸库存" }).click();
  await expect(operationNotice(page)).toContainText("已回退图纸");
  await page.getByLabel("长明细图纸 明细").click();
  await expect(page.getByLabel("图纸明细对话框")).toBeVisible();
  await expect(patternDetailControls).toContainText("已显示 24 / 30 色");
  await expect(patternDetailControls).toContainText("还有 6 色未挂载");
  await expect(patternDetailContent.getByText(hiddenPatternDetailLabel, { exact: true })).toHaveCount(0);
  await expect(showMorePatternDetailButton).toHaveAttribute("aria-label", "显示更多图纸明细，剩余 6 色");

  await showMorePatternDetailButton.click();
  await expect(patternDetailControls).toContainText("已显示 30 / 30 色");
  await expect(operationNotice(page)).toContainText("图纸明细已展开");
  await expect(operationNotice(page)).toContainText("已从 24 / 30 色调整为显示 30 / 30 色，只调整图纸明细显示范围，图纸数据和库存均未改变。");
  await expect(patternDetailContent.getByText(hiddenPatternDetailLabel, { exact: true })).toBeVisible();
  const collapsePatternDetailButton = page.getByRole("button", { name: "收起图纸明细，当前显示 30 色，收起到 24 色" });
  await expect(collapsePatternDetailButton).toContainText("收起到 24 色");
  await collapsePatternDetailButton.click();
  await expect(patternDetailControls).toContainText("已显示 24 / 30 色");
  await expect(operationNotice(page)).toContainText("图纸明细已收起");
  await expect(operationNotice(page)).toContainText("已从 30 / 30 色调整为显示 24 / 30 色，只调整图纸明细显示范围，图纸数据和库存均未改变。");
  await expect(patternDetailContent.getByText(hiddenPatternDetailLabel, { exact: true })).toHaveCount(0);
  await showMorePatternDetailButton.click();
  await expect(patternDetailControls).toContainText("已显示 30 / 30 色");
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-save-delay-ms", "600"));
  await page.getByLabel("长明细图纸 扣减").dispatchEvent("click");
  await expect(page.getByLabel("图纸扣减对话框")).toBeVisible();
  await page.getByRole("button", { name: "确认扣减图纸库存" }).click();
  await expect(page.getByLabel("正在处理：保存图纸")).toBeVisible();
  await expect(collapsePatternDetailButton).toHaveAttribute("aria-disabled", "true");
  await expect(collapsePatternDetailButton).toHaveAttribute("aria-label", "收起图纸明细，当前显示 30 色，收起到 24 色，处理中");
  await expect(collapsePatternDetailButton).toContainText("收起到 24 色");
  await expect(operationNotice(page)).toContainText("已扣减");
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-save-delay-ms"));
  await expect(page.getByLabel("图纸明细对话框")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "收起图纸列表，当前显示 13 张，收起到 10 张" })).toContainText("收起到 10 张");
  const collapsePatternsButton = page.getByRole("button", { name: "收起图纸列表，当前显示 13 张，收起到 10 张" });
  const patternChooserForCollapsePromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "选择图纸图片并识别到长列表账号" }).click();
  await expect(page.getByLabel("正在处理：选择图纸")).toBeVisible();
  await expect(collapsePatternsButton).toHaveAttribute("aria-disabled", "true");
  await expect(collapsePatternsButton).toHaveAttribute("aria-label", "收起图纸列表，当前显示 13 张，收起到 10 张，处理中");
  await expect(collapsePatternsButton).toContainText("收起到 10 张");
  await (await patternChooserForCollapsePromise).setFiles([]);
  await expect(page.getByLabel("正在处理：选择图纸")).toHaveCount(0);
  await expect(collapsePatternsButton).toHaveAttribute("aria-label", "收起图纸列表，当前显示 13 张，收起到 10 张");
  await collapsePatternsButton.click();
  await expect(patternDisplayControls).toContainText("已显示 10 / 13 张");
  await expect(operationNotice(page)).toContainText("图纸列表已收起");
  await expect(operationNotice(page)).toContainText("已从 13 / 13 张调整为显示 10 / 13 张，只调整图纸列表显示范围，图纸、库存、待导入图纸名称和当前选中图纸均未改变。");
  await expect(currentPatternList.getByText("窗口图纸11", { exact: true })).toHaveCount(0);

  await page.getByText("账号", { exact: true }).click();
  const accountSearchSummary = page.getByLabel("当前账号搜索摘要");
  const currentAccountList = page.getByLabel("当前账号列表");
  const accountDisplayControls = page.getByLabel("当前账号列表显示控制");
  await expect(accountSearchSummary).toContainText("共 14 个账号");
  await expect(accountDisplayControls).toContainText("已显示 12 / 14 个账号");
  await expect(accountDisplayControls).toContainText("还有 2 个账号未挂载");
  await expect(page.getByRole("button", { name: "显示更多账号，剩余 2 个" })).toContainText("显示更多 2 个");
  await expect(currentAccountList.getByText("窗口账号14", { exact: true })).toHaveCount(0);

  await page.evaluate(() => window.localStorage.setItem("bead-count/test-save-delay-ms", "600"));
  await page.getByRole("textbox", { name: "新账号名称" }).fill("窗口保存中账号");
  await page.getByRole("button", { name: "创建账号并切换" }).click();
  await expect(page.getByLabel("正在处理：保存账号")).toBeVisible();
  const showMoreAccountsButton = page.getByRole("button", { name: "显示更多账号，剩余 3 个" });
  await expect(showMoreAccountsButton).toHaveAttribute("aria-disabled", "true");
  await expect(showMoreAccountsButton).toHaveAttribute("aria-label", "显示更多账号，剩余 3 个，处理中");
  await expect(showMoreAccountsButton).toContainText("显示更多 3 个");
  await expect(operationNotice(page)).toContainText("账号已创建");
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-save-delay-ms"));
  await page.getByText("账号", { exact: true }).click();
  await expect(accountDisplayControls).toContainText("已显示 12 / 15 个账号");
  await expect(accountDisplayControls).toContainText("还有 3 个账号未挂载");
  await expect(showMoreAccountsButton).toHaveAttribute("aria-label", "显示更多账号，剩余 3 个");
  await expect(showMoreAccountsButton).toContainText("显示更多 3 个");

  await showMoreAccountsButton.click();
  await expect(accountDisplayControls).toContainText("已显示 15 / 15 个账号");
  await expect(operationNotice(page)).toContainText("账号列表已展开");
  await expect(operationNotice(page)).toContainText("已从 12 / 15 个账号调整为显示 15 / 15 个账号，只调整账号列表显示范围，当前账号未切换，账号列表、库存和图纸数据均未改变。");
  await expect(currentAccountList.getByText("窗口账号14", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "收起账号列表，当前显示 15 个，收起到 12 个" })).toContainText("收起到 12 个");
  await page.getByLabel("窗口保存中账号 重命名").click();
  await page.getByRole("textbox", { name: "重命名账号名称" }).fill("窗口收起保存中账号");
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-save-delay-ms", "600"));
  await page.getByRole("button", { name: "保存重命名账号" }).click();
  await expect(page.getByLabel("正在处理：保存账号")).toBeVisible();
  const collapseAccountsButton = page.getByRole("button", { name: "收起账号列表，当前显示 15 个，收起到 12 个" });
  await expect(collapseAccountsButton).toHaveAttribute("aria-disabled", "true");
  await expect(collapseAccountsButton).toHaveAttribute("aria-label", "收起账号列表，当前显示 15 个，收起到 12 个，处理中");
  await expect(collapseAccountsButton).toContainText("收起到 12 个");
  await expect(operationNotice(page)).toContainText("账号已重命名");
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-save-delay-ms"));
  await expect(accountDisplayControls).toContainText("已显示 15 / 15 个账号");
  await expect(collapseAccountsButton).toHaveAttribute("aria-label", "收起账号列表，当前显示 15 个，收起到 12 个");
  await expect(collapseAccountsButton).toContainText("收起到 12 个");
  await collapseAccountsButton.click();
  await expect(accountDisplayControls).toContainText("已显示 12 / 15 个账号");
  await expect(operationNotice(page)).toContainText("账号列表已收起");
  await expect(operationNotice(page)).toContainText("已从 15 / 15 个账号调整为显示 12 / 15 个账号，只调整账号列表显示范围，当前账号未切换，账号列表、库存和图纸数据均未改变。");
  await expect(currentAccountList.getByText("窗口账号14", { exact: true })).toHaveCount(0);

  writeFileSync(
    path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-windowed-lists-report.json`),
    `${JSON.stringify({
      project: testInfo.project.name,
      viewport: page.viewportSize(),
      checked: [...WINDOWED_LIST_CHECKED_ITEMS],
    }, null, 2)}\n`,
  );
});

test("single and batch inventory edits plus account creation work from UI controls", async ({ page }, testInfo) => {
  await seedPageState(page, emptyState);
  const dialogMessages: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogMessages.push(`${dialog.message()}`);
    await dialog.accept();
  });

  await page.goto("/");
  await expect(page.getByText("拼豆库存", { exact: true })).toBeVisible();
  const singleMardInput = page.getByPlaceholder("mard").first();
  const singleCocoInput = page.getByPlaceholder("coco").first();
  const singleDeltaInput = page.getByPlaceholder("数量，负数为删");
  const singleClearButton = getSingleClearButton(page);
  const batchResetButton = getBatchResetButton(page);
  const batchFormatHint = page.getByLabel("批量增删格式说明");
  await expect(batchFormatHint).toContainText("每行填写 MARD、COCO 和非 0 整数数量");
  await expect(batchFormatHint).toContainText("共享数量留空时使用每行数量");
  await expect(batchFormatHint).toContainText("填写后会套用到每行并忽略行内数量");
  await expect(singleClearButton).toHaveAttribute("aria-disabled", "true");
  await expect(singleClearButton).toHaveAttribute("aria-label", "单色编辑暂无内容可清空");
  await expect(page.getByLabel("应用单色库存")).toContainText("待输入");
  await expect(singleClearButton).toContainText("无内容");
  await expect(batchResetButton).toHaveAttribute("aria-disabled", "true");
  await expect(batchResetButton).toHaveAttribute("aria-label", "批量输入暂无内容可重置");
  await expect(page.getByLabel("应用批量库存")).toContainText("待输入");
  await expect(batchResetButton).toContainText("无内容");

  await singleMardInput.fill("F");
  await expect(page.getByText("mard 色号")).toBeVisible();
  const f2Suggestion = page.getByRole("button", { name: "mard 色号 F2，COCO C02", exact: true });
  await expect(f2Suggestion).toBeVisible();
  await f2Suggestion.click();
  await expect(singleMardInput).toHaveValue("F2");
  await expect(singleCocoInput).toHaveValue("C02");
  await replaceInputValue(singleMardInput, "ZZZ");
  await expect(singleCocoInput).toHaveValue("");
  await replaceInputValue(singleCocoInput, "BAD");
  await expect(singleMardInput).toHaveValue("");

  await replaceInputValue(singleMardInput, "");
  await replaceInputValue(singleCocoInput, "");
  await replaceInputValue(singleDeltaInput, "");
  await singleDeltaInput.click();
  await singleMardInput.click();
  await singleMardInput.fill("F");
  await expect(page.getByText("mard 色号")).toBeVisible();
  await replaceInputValue(singleMardInput, "F2");
  await replaceInputValue(singleDeltaInput, "25");
  await expect(page.getByLabel("单色预览")).toContainText("M F2 / C C02 · 当前 0 · 变化 +25 → 25");
  await expect(page.getByLabel("单色预览")).toContainText("库存总数 0 → 25");
  await expect(page.getByLabel("单色预览")).toContainText("图纸影响：未扣减图纸没有使用该色。");
  await expect(page.getByLabel("应用单色库存")).toContainText("应用");
  await expect(singleClearButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(singleClearButton).toHaveAttribute("aria-label", "清空单色编辑");
  await expect(singleClearButton).toContainText("清空");
  await page.getByPlaceholder("mard").nth(1).fill("C5");
  await batchCodesInput(page).fill("B2 F08 3");
  await batchDeltaInput(page).fill("");
  await singleClearButton.click();
  await expect(operationNotice(page)).toContainText("单色编辑已清空");
  await expect(operationNotice(page)).toContainText("已清空单色颜色和数量草稿，已丢弃 M F2 / C C02 的有效草稿变化 +25 → 25，原本会使库存总数 0 → 25；只清空单色编辑输入，库存、图纸、查询输入和批量输入均未改变。");
  await expect(singleMardInput).toHaveValue("");
  await expect(singleCocoInput).toHaveValue("");
  await expect(singleDeltaInput).toHaveValue("");
  await expect(page.getByRole("textbox", { name: "查询 MARD 色号", exact: true })).toHaveValue("C5");
  await expect(page.getByRole("textbox", { name: "查询 COCO 色号", exact: true })).toHaveValue("H07");
  await expect(batchCodesInput(page)).toHaveValue("B2 F08 3");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await expect(page.getByLabel("批量预览")).toContainText("图纸影响：当前批量草稿未涉及未扣减图纸用色。");
  await expect(page.getByLabel("单色预览")).toHaveCount(0);
  await expect(page.getByText("mard 色号")).toHaveCount(0);
  await expect(singleClearButton).toHaveAttribute("aria-disabled", "true");
  await expect(singleClearButton).toHaveAttribute("aria-label", "单色编辑暂无内容可清空");
  await expect(page.getByLabel("应用单色库存")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("应用单色库存")).toContainText("待输入");
  await expect(singleClearButton).toContainText("无内容");
  await page.getByLabel("关闭操作通知").click();
  await expect(operationNotice(page)).toHaveCount(0);
  await replaceInputValue(singleMardInput, "F2");
  await expect(page.getByRole("button", { name: "应用单色库存，填数量" })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "应用单色库存，填数量" })).toContainText("填数量");
  await replaceInputValue(singleDeltaInput, "25");
  await expect(page.getByLabel("应用单色库存")).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("单色预览")).toContainText("M F2 / C C02 · 当前 0 · 变化 +25 → 25");
  await expect(page.getByLabel("单色预览")).toContainText("库存总数 0 → 25");
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-save-delay-ms", "600"));
  await page.getByLabel("应用单色库存").click();
  await expect(page.getByLabel("正在处理：保存库存")).toBeVisible();
  await expect(page.getByLabel(/^应用单色库存/)).toHaveAttribute("aria-label", "应用单色库存，保存中");
  await expect(page.getByLabel(/^应用单色库存/)).toContainText("保存中");
  await expect(operationNotice(page)).toContainText("单色库存保存已开始");
  await expect(operationNotice(page)).toContainText("将应用 M F2 / C C02 的库存变化 +25");
  await expect(operationNotice(page)).toContainText("正在保存当前账号库存，保存完成前不要重复操作，完成或失败都会提示。");
  await expect(page.getByText("默认账号 · 1 色 · 25 个")).toBeVisible();
  await expect(operationNotice(page)).toContainText("库存已更新");
  await expect(operationNotice(page)).toContainText("已处理 1 种拼豆，库存总数 0 → 25（+25）。只更新当前账号库存；不会修改图纸、账号列表或切换当前账号。");
  await expect(page.getByLabel("正在处理：保存库存")).toHaveCount(0);
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-save-delay-ms"));

  await replaceInputValue(singleMardInput, "");
  await replaceInputValue(singleCocoInput, "F08");
  await replaceInputValue(singleDeltaInput, "5");
  const beforeSingleInventorySaveFailure = await snapshotActiveAccountData(page);
  await page.evaluate((storageKey: string) => {
    const originalSetItem = Storage.prototype.setItem;
    let failNextStateSave = true;
    (window as typeof window & { __restoreBeadCountSetItem?: () => void }).__restoreBeadCountSetItem = () => {
      Storage.prototype.setItem = originalSetItem;
    };
    Storage.prototype.setItem = function setItemWithOneFailure(key: string, value: string) {
      if (failNextStateSave && key === storageKey) {
        failNextStateSave = false;
        throw new Error("模拟保存失败");
      }
      return originalSetItem.call(this, key, value);
    };
  }, STORAGE_KEY);
  await page.getByLabel("应用单色库存").click();
  await expect(operationNotice(page)).toContainText("保存库存");
  await expect(operationNotice(page)).toContainText("模拟保存失败");
  await expect(operationNotice(page)).toContainText("已停止本次库存更新，当前页面草稿已保留");
  await expect(operationNotice(page)).toContainText("保存失败会回滚本次库存变化，库存、图纸、账号列表和当前账号保持原状，可修正后重试");
  await expect(page.getByLabel("正在处理：保存库存")).toHaveCount(0);
  await expect(singleDeltaInput).toHaveValue("5");
  await expect(singleDeltaInput).toBeEditable();
  await expect(page.getByLabel("应用单色库存")).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("默认账号 · 1 色 · 25 个")).toBeVisible();
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeSingleInventorySaveFailure);
  await page.evaluate(() => {
    (window as typeof window & { __restoreBeadCountSetItem?: () => void }).__restoreBeadCountSetItem?.();
    delete (window as typeof window & { __restoreBeadCountSetItem?: () => void }).__restoreBeadCountSetItem;
  });
  await page.getByLabel("应用单色库存").click();
  await expect(page.getByText("默认账号 · 2 色 · 30 个")).toBeVisible();

  await replaceInputValue(singleCocoInput, "F08");
  await replaceInputValue(singleDeltaInput, "-50");
  await expect(page.getByLabel("单色预览")).toContainText("M B2 / C F08 · 当前 5 · 变化 -50 · 实际 -5 → 0 · 扣到 0");
  await expect(page.getByLabel("单色预览")).toContainText("库存总数 30 → 25");
  await page.getByLabel("应用单色库存").click();
  await expect(operationNotice(page)).toContainText("其中 1 色会扣到 0。");
  await expect(page.getByText("默认账号 · 2 色 · 25 个")).toBeVisible();
  await page.getByPlaceholder("coco").nth(1).fill("F08");
  await expect(page.getByText("B2 / F08")).toBeVisible();
  await expect(page.getByText("0", { exact: true }).first()).toBeVisible();

  await batchCodesInput(page).fill("B2 F08\nC5 H07");
  await batchDeltaInput(page).fill("10");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 2 种，合计 +20");
  await expect(page.getByLabel("批量预览")).toContainText("解析方式：共享数量 10 会应用到每一行；行内数量会被忽略。");
  await expect(page.getByLabel("批量预览")).toContainText("库存总数 25 → 45");
  const beforeBatchInventorySaveFailure = await snapshotActiveAccountData(page);
  await page.evaluate((storageKey: string) => {
    const originalSetItem = Storage.prototype.setItem;
    let failNextStateSave = true;
    (window as typeof window & { __restoreBeadCountSetItem?: () => void }).__restoreBeadCountSetItem = () => {
      Storage.prototype.setItem = originalSetItem;
    };
    Storage.prototype.setItem = function setItemWithOneFailure(key: string, value: string) {
      if (failNextStateSave && key === storageKey) {
        failNextStateSave = false;
        throw new Error("模拟批量保存失败");
      }
      return originalSetItem.call(this, key, value);
    };
  }, STORAGE_KEY);
  await page.getByLabel("应用批量库存").click();
  await expect(operationNotice(page)).toContainText("应用批量库存");
  await expect(operationNotice(page)).toContainText("模拟批量保存失败");
  await expect(operationNotice(page)).toContainText("已停止本次库存更新，当前页面草稿已保留");
  await expect(operationNotice(page)).toContainText("保存失败会回滚本次库存变化，库存、图纸、账号列表和当前账号保持原状，可修正后重试");
  await expect(page.getByLabel("正在处理：应用批量库存")).toHaveCount(0);
  await expect(batchCodesInput(page)).toHaveValue("B2 F08\nC5 H07");
  await expect(batchDeltaInput(page)).toHaveValue("10");
  await expect(batchCodesInput(page)).toBeEditable();
  await expect(page.getByLabel("应用批量库存")).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("默认账号 · 2 色 · 25 个")).toBeVisible();
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeBatchInventorySaveFailure);
  await page.evaluate(() => {
    (window as typeof window & { __restoreBeadCountSetItem?: () => void }).__restoreBeadCountSetItem?.();
    delete (window as typeof window & { __restoreBeadCountSetItem?: () => void }).__restoreBeadCountSetItem;
  });
  await page.evaluate(() => {
    window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "1200");
    window.localStorage.setItem("bead-count/test-save-delay-ms", "600");
  });
  const batchParsingNoticePromise = Promise.all([
    expect(operationNotice(page)).toContainText("正在完整解析批量输入"),
    expect(operationNotice(page)).toContainText("解析完成后会保存当前账号库存"),
  ]);
  await page.getByLabel("应用批量库存").click();
  await expect(page.getByLabel("正在处理：解析批量输入")).toBeVisible();
  await expect(page.getByLabel(/^应用批量库存/)).toHaveAttribute("aria-label", "应用批量库存，解析中");
  await expect(page.getByLabel(/^应用批量库存/)).toContainText("解析中");
  await expect(operationNotice(page)).toContainText("批量库存保存已开始");
  await batchParsingNoticePromise;
  await expect(page.getByLabel("正在处理：应用批量库存")).toBeVisible();
  await expect(page.getByLabel(/^应用批量库存/)).toHaveAttribute("aria-label", "应用批量库存，应用中");
  await expect(page.getByLabel(/^应用批量库存/)).toContainText("应用中");
  await expect(operationNotice(page)).toContainText("已完成完整解析，将应用 2 种拼豆 的批量库存变化");
  await expect(operationNotice(page)).toContainText("正在保存当前账号库存，保存完成前不要重复操作，完成或失败都会提示。");
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();
  await expect(operationNotice(page)).toContainText("批量库存已更新");
  await expect(operationNotice(page)).toContainText("只更新当前账号库存；不会修改图纸、账号列表或切换当前账号。");
  await expect(page.getByLabel("正在处理：应用批量库存")).toHaveCount(0);
  await page.evaluate(() => {
    window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms");
    window.localStorage.removeItem("bead-count/test-save-delay-ms");
  });
  await expect(batchCodesInput(page)).toHaveValue("");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await expect(page.getByLabel("应用批量库存")).toHaveAttribute("aria-disabled", "true");
  const lowStockPanel = page.getByLabel("低库存预警");
  await expect(lowStockPanel).toContainText("2 色 ≤ 10 个");
  await expect(lowStockPanel).toContainText("预警阈值内颜色均已达到补货目标，无需补货。");
  await expect(lowStockPanel).toContainText("M B2 / C F08");
  await expect(lowStockPanel).toContainText("当前 10 · 阈值内 · 无需补");
  await expect(lowStockPanel).toContainText("M C5 / C H07");
  const fillLowStockToBatchButton = page.getByRole("button", { name: "填入低库存补货到批量输入" });
  await expect(fillLowStockToBatchButton).toContainText("无需补货");
  await expect(fillLowStockToBatchButton).toHaveAttribute("aria-disabled", "true");
  await expect(fillLowStockToBatchButton).toHaveAttribute("aria-label", "填入低库存补货到批量输入，无需补货");
  await singleMardInput.fill("F2");
  await singleCocoInput.fill("C02");
  await replaceInputValue(singleDeltaInput, "5");
  await batchCodesInput(page).fill("C5 H07 3");
  await batchDeltaInput(page).fill("");

  await getQueryClearButton(page).click();
  await expect(operationNotice(page)).toContainText("查询颜色已清空");
  await expect(operationNotice(page)).toContainText("已清空查询 MARD/COCO 草稿，已丢弃“M B2 / C F08”；清空前库存 10 个；已达到补货目标，无需补货；未扣减图纸无需补该颜色。只清空查询输入；库存、图纸、单色编辑和批量输入均未改变。");
  await expect(singleMardInput).toHaveValue("F2");
  await expect(singleCocoInput).toHaveValue("C02");
  await expect(singleDeltaInput).toHaveValue("5");
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 3");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await expect(page.getByText("请选择或输入 MARD/COCO 色号")).toBeVisible();
  const queryResult = page.getByLabel("查询颜色结果");
  await expect(queryResult).toContainText("请选择或输入 MARD/COCO 色号");
  await expect(page.getByText("可输入 MARD 或 COCO 查询当前库存和未扣减图纸需求，配对色号会自动补齐；查询本身不会修改库存数量、单色编辑或批量输入。")).toBeVisible();
  await expect(page.getByLabel("查询颜色操作提示")).toContainText("输入 MARD 或 COCO 后，可查看库存、补货和图纸缺口。");
  await page.getByPlaceholder("coco").nth(1).fill("F08");
  await expect(queryResult).toContainText("B2 / F08");
  await expect(queryResult).toContainText("10");
  await expect(queryResult).toContainText("制作判断：当前库存 10 个，未扣减图纸没有使用该色；只需按补货目标决定是否补库存。");
  await expect(page.getByLabel("查询颜色图纸需求")).toContainText("当前未被未扣减图纸使用");
  const inventoryFilterSummary = page.getByLabel("当前库存筛选摘要");
  await expect(inventoryFilterSummary).toContainText("当前筛选：全部 · 3 色 · 45 个");
  await expect(page.getByRole("button", { name: "显示全部库存" })).toContainText("全部 3");
  await expect(page.getByRole("button", { name: "显示缺货颜色" })).toContainText("缺货 0");
  await expect(page.getByRole("button", { name: "显示低库存颜色" })).toContainText("低库存 2");
  await expect(page.getByRole("button", { name: "显示库存充足颜色" })).toContainText("充足 1");
  await page.getByText("库存", { exact: true }).click();
  await expect(operationNotice(page)).toContainText("页面已保持");
  await expect(operationNotice(page)).toContainText("已保持“库存”页，3 色库存，45 个拼豆，预警 2 色 / 无需补货；只确认当前工作区，库存、图纸、账号数据和页面草稿均未改变。");
  const inventorySearchInput = textInputByLabel(page, "搜索库存色号");
  const clearInventorySearchButton = getInventorySearchClearButton(page);
  const resetInventoryListViewButton = getInventoryResetButton(page);
  const currentInventoryList = page.getByLabel("当前库存列表");
  await expect(clearInventorySearchButton).toHaveAttribute("aria-disabled", "true");
  await expect(clearInventorySearchButton).toHaveAttribute("aria-label", "库存搜索暂无内容可清空");
  await expect(clearInventorySearchButton).toContainText("无内容");
  await expect(resetInventoryListViewButton).toHaveAttribute("aria-disabled", "true");
  await expect(resetInventoryListViewButton).toHaveAttribute("aria-label", "库存已显示全部筛选和搜索");
  await expect(resetInventoryListViewButton).toContainText("已全部");
  await expect(page.getByText("可按 MARD 或 COCO 色号搜索当前库存，并可和缺货、低库存、充足筛选叠加；只筛选列表，不会修改库存数量、单色编辑、批量输入或查询草稿。")).toBeVisible();
  await inventorySearchInput.fill("f8");
  await expect(inventoryFilterSummary).toContainText("当前筛选：全部 · 搜索：F08 · 1 色 · 10 个");
  await expect(currentInventoryList.getByText("B2", { exact: true })).toBeVisible();
  await expect(currentInventoryList.getByText("匹配：COCO F08", { exact: true })).toBeVisible();
  await expect(currentInventoryList.getByText("F2", { exact: true })).toHaveCount(0);
  await expect(currentInventoryList.getByText("C5", { exact: true })).toHaveCount(0);
  await expect(clearInventorySearchButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(clearInventorySearchButton).toHaveAttribute("aria-label", "清空库存搜索");
  await expect(clearInventorySearchButton).toContainText("清空");
  await expect(resetInventoryListViewButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(resetInventoryListViewButton).toHaveAttribute("aria-label", "恢复全部库存筛选和搜索");
  await expect(resetInventoryListViewButton).toContainText("恢复全部");
  await singleDeltaInput.click();
  await singleMardInput.click();
  await singleMardInput.fill("F");
  await expect(page.getByText("mard 色号")).toBeVisible();
  await page.getByRole("button", { name: "显示低库存颜色" }).click();
  await expect(operationNotice(page)).toContainText("库存筛选已切换");
  await expect(operationNotice(page)).toContainText("已切到“低库存”，当前搜索 F08 下显示 1 色 / 10 个；只切换库存列表视图，库存数量、单色编辑、批量输入和查询草稿均未改变。");
  await expect(inventoryFilterSummary).toContainText("当前筛选：低库存 · 搜索：F08 · 1 色 · 10 个");
  await page.getByRole("button", { name: "显示低库存颜色" }).click();
  await expect(operationNotice(page)).toContainText("库存筛选已保持");
  await expect(operationNotice(page)).toContainText("已保持“低库存”，当前搜索 F08 下显示 1 色 / 10 个；只确认库存列表视图，库存数量、单色编辑、批量输入和查询草稿均未改变。");
  await expect(inventoryFilterSummary).toContainText("当前筛选：低库存 · 搜索：F08 · 1 色 · 10 个");
  await expect(page.getByText("mard 色号")).toHaveCount(0);
  await expect(currentInventoryList.getByText("B2", { exact: true })).toBeVisible();
  await clearInventorySearchButton.click();
  await expect(operationNotice(page)).toContainText("库存搜索已清空");
  await expect(operationNotice(page)).toContainText("已清空“F08”搜索，原先匹配 1 色 / 10 个；已恢复当前“低库存”筛选，显示 2 色 / 20 个；只清空库存搜索，库存数量、单色编辑、批量输入和查询草稿均未改变。");
  await expect(inventorySearchInput).toHaveValue("");
  await expect(page.getByPlaceholder("coco").nth(1)).toHaveValue("F08");
  await expect(queryResult).toContainText("B2 / F08");
  await expect(singleMardInput).toHaveValue("F");
  await expect(singleCocoInput).toHaveValue("");
  await expect(singleDeltaInput).toHaveValue("5");
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 3");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await expect(inventoryFilterSummary).toContainText("当前筛选：低库存 · 2 色 · 20 个");
  await expect(clearInventorySearchButton).toHaveAttribute("aria-label", "库存搜索暂无内容可清空");
  await expect(clearInventorySearchButton).toContainText("无内容");
  await expect(currentInventoryList.getByText("B2", { exact: true })).toBeVisible();
  await expect(currentInventoryList.getByText("C5", { exact: true })).toBeVisible();
  await inventorySearchInput.fill("c02");
  await expect(inventoryFilterSummary).toContainText("当前筛选：低库存 · 搜索：C02 · 0 色 · 0 个");
  await expect(currentInventoryList.getByText("B2", { exact: true })).toHaveCount(0);
  await expect(currentInventoryList.getByText("C5", { exact: true })).toHaveCount(0);
  await inventorySearchInput.fill("ZZ");
  await expect(inventoryFilterSummary).toContainText("当前筛选：低库存 · 搜索：ZZ · 0 色 · 0 个");
  await page.getByPlaceholder("coco").nth(1).fill("F08");
  await expect(queryResult).toContainText("B2 / F08");
  await singleMardInput.fill("F2");
  await singleCocoInput.fill("C02");
  await replaceInputValue(singleDeltaInput, "7");
  await batchCodesInput(page).fill("C5 H07 4");
  await batchDeltaInput(page).fill("2");
  const inventoryEmptyHint = page.getByLabel("库存空结果提示");
  await expect(inventoryEmptyHint).toContainText("当前账号 默认账号 在“低库存”筛选和“ZZ”搜索下没有库存。");
  await expect(inventoryEmptyHint).toContainText("可清空搜索或恢复全部库存筛选；不会修改库存数量、单色编辑、批量输入或查询草稿。");
  const inventoryEmptyRestoreButton = inventoryEmptyHint.getByRole("button", { name: "恢复全部库存筛选和搜索" });
  await expect(inventoryEmptyRestoreButton).toBeVisible();
  await expect(inventoryEmptyRestoreButton).toContainText("恢复全部");
  await inventoryEmptyRestoreButton.click();
  await expect(operationNotice(page)).toContainText("库存筛选已恢复");
  await expect(operationNotice(page)).toContainText("从“低库存”筛选和“ZZ”搜索恢复到全部，已显示全部 3 色 / 45 个库存并清空搜索；只恢复库存列表视图，库存数量、单色编辑、批量输入和查询草稿均未改变。");
  await expect(inventorySearchInput).toHaveValue("");
  await expect(page.getByPlaceholder("coco").nth(1)).toHaveValue("F08");
  await expect(queryResult).toContainText("B2 / F08");
  await expect(singleMardInput).toHaveValue("F2");
  await expect(singleCocoInput).toHaveValue("C02");
  await expect(singleDeltaInput).toHaveValue("7");
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 4");
  await expect(batchDeltaInput(page)).toHaveValue("2");
  await expect(inventoryFilterSummary).toContainText("当前筛选：全部 · 3 色 · 45 个");
  await expect(resetInventoryListViewButton).toHaveAttribute("aria-label", "库存已显示全部筛选和搜索");
  await expect(resetInventoryListViewButton).toContainText("已全部");
  await page.getByRole("button", { name: "显示低库存颜色" }).click();
  await expect(inventoryFilterSummary).toContainText("当前筛选：低库存 · 2 色 · 20 个");
  await expect(page.getByText("F2", { exact: true })).toHaveCount(0);
  await expect(page.getByText("B2", { exact: true })).toBeVisible();
  await expect(page.getByText("C5", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "显示缺货颜色" }).click();
  await expect(operationNotice(page)).toContainText("库存筛选已切换");
  await expect(operationNotice(page)).toContainText("已切到“缺货”，当前显示 0 色 / 0 个；只切换库存列表视图，库存数量、单色编辑、批量输入和查询草稿均未改变。");
  await expect(inventoryFilterSummary).toContainText("当前筛选：缺货 · 0 色 · 0 个");
  await expect(page.getByLabel("库存空结果提示")).toContainText("当前账号 默认账号 在“缺货”筛选下没有库存。");
  await expect(page.getByLabel("库存空结果提示")).toContainText("可点“恢复全部”切回全部库存，或用单色/批量增删、Excel 导入补充对应色号；不会修改现有库存数量或页面草稿。");
  await page.getByRole("button", { name: "显示库存充足颜色" }).click();
  await expect(inventoryFilterSummary).toContainText("当前筛选：充足 · 1 色 · 25 个");
  await expect(page.getByText("F2", { exact: true })).toBeVisible();
  await expect(page.getByText("B2", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "显示全部库存" }).click();
  await expect(inventoryFilterSummary).toContainText("当前筛选：全部 · 3 色 · 45 个");
  await expect(page.getByText("B2", { exact: true })).toBeVisible();

  await replaceInputValue(singleCocoInput, "");
  await replaceInputValue(singleMardInput, "C5");
  await replaceInputValue(singleDeltaInput, "-15");
  await expect(page.getByLabel("单色预览")).toContainText("M C5 / C H07 · 当前 10 · 变化 -15 · 实际 -10 → 0");
  await expect(page.getByLabel("单色预览")).toContainText("图纸影响：未扣减图纸没有使用该色。");

  await batchCodesInput(page).fill("F2 2\nC02 -1\nC5 H07 -3");
  await batchDeltaInput(page).fill("");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 2 种，合计 -2");
  await expect(page.getByLabel("批量预览")).toContainText("库存总数 45 → 43");
  await expect(page.getByLabel("批量库存影响明细")).toContainText("M C5 / C H07 当前 10 · -3 → 7");
  await expect(page.getByLabel("批量库存影响明细")).toContainText("M F2 / C C02 当前 25 · +1 → 26");
  await page.getByLabel("应用批量库存").click();
  await expect(page.getByText("默认账号 · 3 色 · 43 个")).toBeVisible();
  await expect(batchCodesInput(page)).toHaveValue("");
  await expect(batchDeltaInput(page)).toHaveValue("");

  await batchCodesInput(page).fill("F2\nC02");
  await batchDeltaInput(page).fill("1");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 1 种，合计 +2");
  await expect(page.getByLabel("批量预览")).toContainText("库存总数 43 → 45");
  await expect(page.getByLabel("批量库存影响明细")).toContainText("M F2 / C C02 当前 26 · +2 → 28");
  await page.getByLabel("应用批量库存").click();
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();
  await expect(batchCodesInput(page)).toHaveValue("");
  await expect(batchDeltaInput(page)).toHaveValue("");

  await page.getByPlaceholder("coco").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("F2");
  await expect(queryResult).toContainText("F2 / C02");
  await expect(queryResult).toContainText("28");
  await expect(page.getByLabel("查询颜色图纸需求")).toContainText("当前未被未扣减图纸使用");
  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("C5");
  await expect(queryResult).toContainText("C5 / H07");
  await expect(queryResult).toContainText("7");
  await expect(page.getByLabel("查询颜色图纸需求")).toContainText("当前未被未扣减图纸使用");
  await expect(lowStockPanel).toContainText("补到 10 个还需 3 个，补齐后当前账号库存 48 个。");
  await expect(lowStockPanel).toContainText("当前 7 · 需补 3");

  const lowStockTargetInput = page.getByRole("textbox", { name: "低库存补货目标" });
  const lowStockTargetResetButton = getLowStockTargetResetButton(page);
  await expect(lowStockTargetResetButton).toHaveAttribute("aria-disabled", "true");
  await expect(lowStockTargetResetButton).toHaveAttribute("aria-label", "补货目标已是默认值");
  await expect(lowStockTargetResetButton).toContainText("已默认");
  await lowStockTargetInput.fill("");
  await expect(lowStockPanel).toContainText("未填写补货目标，当前按默认 10 个统计；输入正整数后会立即更新预警和补货建议。");
  await expect(lowStockPanel).toContainText("2 色 ≤ 10 个");
  await expect(lowStockPanel).toContainText("补到 10 个还需 3 个，补齐后当前账号库存 48 个。");
  await expect(lowStockTargetResetButton).toHaveAttribute("aria-disabled", "true");
  await expect(lowStockTargetResetButton).toHaveAttribute("aria-label", "补货目标已是默认值");
  await expect(lowStockTargetResetButton).toContainText("已默认");
  await lowStockTargetInput.fill("12");
  await expect(lowStockPanel).toContainText("2 色 ≤ 12 个");
  await expect(lowStockPanel).toContainText("补到 12 个还需 7 个，补齐后当前账号库存 52 个。");
  await expect(lowStockPanel).toContainText("当前 10 · 需补 2");
  await expect(lowStockPanel).toContainText("当前 7 · 需补 5");
  await expect(lowStockTargetResetButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(lowStockTargetResetButton).toHaveAttribute("aria-label", "重置补货目标");
  await expect(lowStockTargetResetButton).toContainText("重置");
  await lowStockTargetResetButton.click();
  await expect(operationNotice(page)).toContainText("补货目标已重置");
  await expect(operationNotice(page)).toContainText("已恢复默认 10 个，只调整补货目标；低库存统计从 2 色 / 需补 7 个调整为 2 色 / 需补 3 个；库存数量、单色编辑、查询输入和批量输入均未改变。");
  await expect(lowStockTargetInput).toHaveValue("10");
  await expect(lowStockTargetResetButton).toHaveAttribute("aria-disabled", "true");
  await expect(lowStockTargetResetButton).toHaveAttribute("aria-label", "补货目标已是默认值");
  await expect(lowStockTargetResetButton).toContainText("已默认");
  await expect(lowStockPanel).toContainText("2 色 ≤ 10 个");
  await expect(lowStockPanel).toContainText("补到 10 个还需 3 个，补齐后当前账号库存 48 个。");
  await lowStockTargetInput.fill("12");
  await expect(lowStockTargetResetButton).toContainText("重置");
  await expect(lowStockPanel).toContainText("2 色 ≤ 12 个");
  await lowStockTargetInput.fill("abc");
  await expect(lowStockPanel).toContainText("补货目标需填写正整数，已按默认 10 个统计；填正整数后才会更新预警和补货建议。");
  await expect(lowStockPanel).toContainText("2 色 ≤ 10 个");
  await expect(lowStockPanel).toContainText("补到 10 个还需 3 个，补齐后当前账号库存 48 个。");
  await expect(lowStockTargetResetButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(lowStockTargetResetButton).toHaveAttribute("aria-label", "重置无效补货目标");
  await lowStockTargetInput.fill("0.5");
  await expect(lowStockPanel).toContainText("补货目标需填写正整数，已按默认 10 个统计；填正整数后才会更新预警和补货建议。");
  await expect(lowStockPanel).toContainText("2 色 ≤ 10 个");
  await expect(lowStockTargetResetButton).toHaveAttribute("aria-label", "重置无效补货目标");
  await lowStockTargetInput.fill("11.5");
  await expect(lowStockPanel).toContainText("补货目标需填写正整数，已按默认 10 个统计；填正整数后才会更新预警和补货建议。");
  await expect(lowStockPanel).toContainText("2 色 ≤ 10 个");
  await expect(lowStockTargetResetButton).toHaveAttribute("aria-label", "重置无效补货目标");
  await lowStockTargetResetButton.click();
  await expect(operationNotice(page)).toContainText("补货目标已重置");
  await expect(operationNotice(page)).toContainText("已清除无效补货目标“11.5”，恢复默认 10 个，只调整补货目标；无效输入期间已按默认 10 个统计，清除后低库存统计保持 2 色 / 需补 3 个；库存数量、单色编辑、查询输入和批量输入均未改变。");
  await expect(lowStockTargetInput).toHaveValue("10");
  await expect(lowStockTargetResetButton).toHaveAttribute("aria-disabled", "true");
  await expect(lowStockTargetResetButton).toHaveAttribute("aria-label", "补货目标已是默认值");
  await lowStockTargetInput.fill("12");
  await expect(lowStockPanel).toContainText("2 色 ≤ 12 个");
  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("coco").nth(1).fill("");
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  await page.waitForTimeout(150);
  const queryMardForLowStockFill = page.getByRole("textbox", { name: "查询 MARD 色号", exact: true });
  await queryMardForLowStockFill.click();
  await queryMardForLowStockFill.fill("C");
  await expect(page.getByText("mard 色号")).toBeVisible();
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "450"));
  await fillLowStockToBatchButton.click();
  await expect(page.getByLabel("正在处理：生成补库存")).toBeVisible();
  await expect(fillLowStockToBatchButton).toHaveAttribute("aria-label", "填入低库存补货到批量输入，生成中");
  await expect(fillLowStockToBatchButton).toContainText("生成中");
  await expect(page.getByLabel("正在处理：整理补货")).toBeVisible();
  await expect(fillLowStockToBatchButton).toHaveAttribute("aria-label", "填入低库存补货到批量输入，整理中");
  await expect(fillLowStockToBatchButton).toContainText("整理中");
  await expect(operationNotice(page)).toContainText("低库存补货生成已开始");
  await expect(operationNotice(page)).toContainText("2 种低库存颜色正在按补货目标 12 个整理到批量输入");
  await expect(operationNotice(page)).toContainText("只会生成批量输入草稿，不会修改库存、图纸或账号数据，完成或失败都会提示。");
  await expect(operationNotice(page)).toContainText("已生成补库存记录");
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));
  await expect(operationNotice(page)).toContainText("已填入 2 种低库存颜色，补到 12 个共需 7 个。");
  await expect(operationNotice(page)).toContainText("仅更新批量输入，库存数量未改变；批量应用后才会补齐库存。");
  await expect(operationNotice(page)).toContainText("批量应用后当前账号库存 52 个。");
  await expect(page.getByText("mard 色号")).toHaveCount(0);
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 5\nB2 F08 2");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 2 种，合计 +7");
  await expect(page.getByLabel("批量预览")).toContainText("库存总数 45 → 52");
  await expect(page.getByLabel("批量库存影响明细")).toContainText("M B2 / C F08 当前 10 · +2 → 12");
  await expect(page.getByLabel("批量库存影响明细")).toContainText("M C5 / C H07 当前 7 · +5 → 12");

  await singleDeltaInput.click();
  await singleMardInput.click();
  await singleMardInput.fill("F");
  await expect(page.getByText("mard 色号")).toBeVisible();
  await page.getByRole("button", { name: /切换到图纸页/ }).click();
  await expect(page.getByText("导入图纸", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /切换到库存页/ }).click();
  await expect(page.getByText("拼豆库存", { exact: true })).toBeVisible();
  await expect(page.getByText("mard 色号")).toHaveCount(0);

  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("coco").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("C5");
  await expect(queryResult).toContainText("低库存 · 建议补到 12 个 · 需补 5");
  await expect(page.getByLabel("查询颜色图纸需求")).toContainText("当前未被未扣减图纸使用");
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  await page.waitForTimeout(150);
  const queryCocoForReplenishFill = page.getByRole("textbox", { name: "查询 COCO 色号", exact: true });
  await queryCocoForReplenishFill.click();
  await expect(page.getByText("coco 色号", { exact: true })).toBeVisible();
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "450"));
  await page.getByLabel("补齐查询颜色").click();
  await expect(page.getByLabel("正在处理：生成查询补货")).toBeVisible();
  const generatingQueryReplenishButton = page.getByLabel(/^补齐查询颜色/);
  await expect(generatingQueryReplenishButton).toHaveAttribute("aria-label", "补齐查询颜色，生成中");
  await expect(generatingQueryReplenishButton).toContainText("生成中");
  await expect(page.getByLabel("正在处理：整理查询补货")).toBeVisible();
  const organizingQueryReplenishButton = page.getByLabel(/^补齐查询颜色/);
  await expect(organizingQueryReplenishButton).toHaveAttribute("aria-label", "补齐查询颜色，整理中");
  await expect(organizingQueryReplenishButton).toContainText("整理中");
  await expect(operationNotice(page)).toContainText("查询颜色补货生成已开始");
  await expect(operationNotice(page)).toContainText("M C5 / C H07 的补货数量正在整理到批量输入");
  await expect(operationNotice(page)).toContainText("只会生成批量输入草稿，不会修改库存、图纸或账号数据，完成或失败都会提示。");
  await expect(operationNotice(page)).toContainText("M C5 / C H07 需补 5 个。");
  await expect(operationNotice(page)).toContainText("仅更新批量输入，库存数量未改变；批量应用后才会补齐库存。");
  await expect(operationNotice(page)).toContainText("批量应用后当前账号库存 50 个。");
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));
  await expect(page.getByText("coco 色号", { exact: true })).toHaveCount(0);
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 5");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 1 种，合计 +5");
  await expect(page.getByLabel("批量库存影响明细")).toContainText("M C5 / C H07 当前 7 · +5 → 12");

  await lowStockTargetInput.fill("10");
  await expect(lowStockPanel).toContainText("补到 10 个还需 3 个，补齐后当前账号库存 48 个。");
  await expect(lowStockPanel).toContainText("当前 7 · 需补 3");
  await page.getByText("数据", { exact: true }).click();
  const directActionDataSummary = page.getByLabel("导入导出账号概览");
  await expect(directActionDataSummary).toContainText("低库存");
  await expect(directActionDataSummary).toContainText("2 色 / 需补 3 个");
  await page.getByRole("button", { name: "从数据概览填入低库存补货到批量输入" }).click();
  await expect(page.getByText("拼豆库存", { exact: true })).toBeVisible();
  await expect(operationNotice(page)).toContainText("已生成补库存记录");
  await expect(operationNotice(page)).toContainText("已填入 1 种低库存颜色，补到 10 个共需 3 个。");
  await expect(operationNotice(page)).toContainText("仅更新批量输入，库存数量未改变；批量应用后才会补齐库存。");
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 3");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 1 种，合计 +3");

  await fillLowStockToBatchButton.click();
  await expect(operationNotice(page)).toContainText("已生成补库存记录");
  await expect(operationNotice(page)).toContainText("已填入 1 种低库存颜色，补到 10 个共需 3 个。");
  await expect(operationNotice(page)).toContainText("仅更新批量输入，库存数量未改变；批量应用后才会补齐库存。");
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 3");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 1 种，合计 +3");

  await batchCodesInput(page).fill("F2 C02 0\n无效行");
  await expect(page.getByLabel("批量预览")).toContainText("没有可处理的有效颜色或数量");
  await expect(page.getByLabel("批量预览")).toContainText("解析方式：使用每行数量；未填写、非整数或 0 数量的行会被忽略。");
  await expect(page.getByLabel("批量预览")).toContainText("已忽略 2 行（色号需匹配色卡，数量需为非 0 整数） · F2 C02 0");
  await expect(page.getByLabel("批量库存影响明细")).toHaveCount(0);
  const noValidRowsApplyButton = page.getByRole("button", { name: "应用批量库存，无有效记录" });
  await expect(noValidRowsApplyButton).toHaveAttribute("aria-disabled", "true");
  await expect(noValidRowsApplyButton).toContainText("无有效记录");
  await expect(batchResetButton).not.toHaveAttribute("aria-disabled", "true");
  await batchResetButton.click();
  await expect(operationNotice(page)).toContainText("批量输入已重置");
  await expect(operationNotice(page)).toContainText("原草稿没有可应用的有效颜色或数量");
  await expect(batchCodesInput(page)).toHaveValue("");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();
  await page.getByLabel("关闭操作通知").click();

  await batchCodesInput(page).fill("F2 C02");
  await expect(page.getByLabel("批量预览")).toContainText("没有可处理的有效颜色或数量");
  await expect(page.getByLabel("批量预览")).toContainText("已忽略 1 行（色号需匹配色卡，数量需为非 0 整数） · F2 C02");

  const validRowAfterPreviewWindow = [
    ...Array.from({ length: 300 }, () => "F2 C02 0"),
    "F2 C02 2",
  ].join("\n");
  await batchCodesInput(page).fill(validRowAfterPreviewWindow);
  await batchDeltaInput(page).fill("");
  await expect(page.getByLabel("批量预览")).toContainText("当前预览窗口没有有效记录");
  await expect(page.getByLabel("批量预览")).toContainText("已忽略 300 行（色号需匹配色卡，数量需为非 0 整数） · F2 C02 0");
  await expect(page.getByLabel("批量预览")).toContainText("预览仅统计前 300 行，后续行会在应用时完整解析。");
  await expect(page.getByLabel("应用批量库存")).toContainText("完整解析并应用");
  await page.getByLabel("应用批量库存").click();
  await expect(operationNotice(page)).toContainText("批量库存已更新");
  await expect(operationNotice(page)).toContainText("已处理 1 种拼豆，库存总数 45 → 47（+2）。已忽略 300 行（色号需匹配色卡，数量需为非 0 整数），首行：F2 C02 0。");
  await expect(page.getByText("默认账号 · 3 色 · 47 个")).toBeVisible();
  await expect(batchCodesInput(page)).toHaveValue("");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await batchCodesInput(page).fill("F2 C02 -2");
  await page.getByLabel("应用批量库存").click();
  await expect(operationNotice(page)).toContainText("已处理 1 种拼豆，库存总数 47 → 45（-2）。");
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();
  await expect(batchCodesInput(page)).toHaveValue("");
  await expect(batchDeltaInput(page)).toHaveValue("");

  await batchDeltaInput(page).fill("99");
  await singleDeltaInput.click();
  await singleMardInput.click();
  await singleMardInput.fill("F");
  await expect(page.getByText("mard 色号")).toBeVisible();
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "450"));
  await page.getByLabel("填入MARD/COCO 221色到批量输入").click();
  await expect(page.getByLabel("正在处理：生成色卡")).toBeVisible();
  const generatingPaletteFillButton = page.getByLabel(/^填入MARD\/COCO 221色到批量输入/);
  await expect(generatingPaletteFillButton).toHaveAttribute("aria-disabled", "true");
  await expect(generatingPaletteFillButton).toHaveAttribute("aria-label", "填入MARD/COCO 221色到批量输入，生成中");
  await expect(generatingPaletteFillButton).toContainText("生成中");
  await expect(page.getByLabel("正在处理：整理色卡")).toBeVisible();
  const organizingPaletteFillButton = page.getByLabel(/^填入MARD\/COCO 221色到批量输入/);
  await expect(organizingPaletteFillButton).toHaveAttribute("aria-disabled", "true");
  await expect(organizingPaletteFillButton).toHaveAttribute("aria-label", "填入MARD/COCO 221色到批量输入，整理中");
  await expect(organizingPaletteFillButton).toContainText("整理中");
  await expect(operationNotice(page)).toContainText("色卡填入已开始");
  await expect(operationNotice(page)).toContainText("MARD/COCO 221色 的 221 种颜色正在生成批量输入草稿");
  await expect(operationNotice(page)).toContainText("只会生成批量输入草稿，不会修改库存、图纸或账号数据，完成或失败都会提示。");
  await expect(operationNotice(page)).toContainText("已填入色卡");
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));
  await expect(operationNotice(page)).toContainText("MARD/COCO 221色 · 221 种颜色已加入批量输入，共享数量已清空。仅更新批量输入，库存数量未改变；批量应用后才会补齐库存。");
  await expect(operationNotice(page)).toContainText("已替换原有共享数量草稿，原草稿没有可应用的有效颜色或数量。");
  await expect(page.getByText("mard 色号")).toHaveCount(0);
  await expect(batchCodesInput(page)).toContainText("F2 C02");
  await expect(batchCodesInput(page)).toContainText("H7 B09");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await batchDeltaInput(page).fill("3");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 221 种，合计 +663");
  await expect(page.getByLabel("批量预览")).toContainText("库存总数 45 → 708");
  await expect(page.getByLabel("批量库存影响明细")).toContainText("M A1 / C E02 当前 0 · +3 → 3");
  await expect(page.getByLabel("批量库存影响明细")).toContainText("还有 218 种将在应用后更新，合计 +654");
  await expect(page.getByLabel("批量库存影响明细")).not.toContainText("还有 218 种将在应用后更新，合计 +654 · 实际");
  await batchDeltaInput(page).fill("-3");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 221 种，合计 -663 · 实际 -9");
  await expect(page.getByLabel("批量预览")).toContainText("其中 218 色会扣到 0。");
  await expect(page.getByLabel("批量预览")).toContainText("库存总数 45 → 36");
  await expect(page.getByLabel("批量库存影响明细")).toContainText("M A1 / C E02 当前 0 · -3 · 实际 +0 → 0 · 扣到 0");
  await expect(page.getByLabel("批量库存影响明细")).toContainText("还有 218 种将在应用后更新，合计 -654 · 实际 -9 · 215 色扣到 0");
  await expect(page.getByLabel("应用批量库存")).toContainText("批量应用");
  await expect(batchResetButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(batchResetButton).toContainText("重置");
  await singleDeltaInput.click();
  await singleMardInput.click();
  await singleMardInput.fill("F");
  await expect(page.getByText("mard 色号")).toBeVisible();
  await replaceInputValue(singleMardInput, "F2");
  await replaceInputValue(singleDeltaInput, "8");
  const queryMardBeforeBatchReset = page.getByRole("textbox", { name: "查询 MARD 色号", exact: true });
  await queryMardBeforeBatchReset.click();
  await queryMardBeforeBatchReset.fill("B");
  await expect(page.getByText("mard 色号")).toBeVisible();
  await replaceInputValue(queryMardBeforeBatchReset, "B2");
  await batchResetButton.click();
  await expect(operationNotice(page)).toContainText("批量输入已重置");
  await expect(operationNotice(page)).toContainText("已清空批量颜色和共享数量草稿，已丢弃 221 种有效草稿，原本会使库存总数 45 → 36（-9）；只清空批量输入，库存、图纸、单色编辑和查询输入均未改变。");
  await expect(batchCodesInput(page)).toHaveValue("");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await expect(singleMardInput).toHaveValue("F2");
  await expect(singleCocoInput).toHaveValue("C02");
  await expect(singleDeltaInput).toHaveValue("8");
  await expect(queryMardBeforeBatchReset).toHaveValue("B2");
  await expect(page.getByRole("textbox", { name: "查询 COCO 色号", exact: true })).toHaveValue("F08");
  await expect(page.getByText("mard 色号")).toHaveCount(0);
  await expect(batchResetButton).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("应用批量库存")).toContainText("待输入");
  await expect(batchResetButton).toContainText("无内容");

  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("coco").nth(1).fill("");
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  await page.waitForTimeout(150);
  const queryMardForSwatchSelect = page.getByRole("textbox", { name: "查询 MARD 色号", exact: true });
  await replaceInputValue(singleDeltaInput, "-4");
  await queryMardForSwatchSelect.click();
  await queryMardForSwatchSelect.fill("C");
  await expect(page.getByText("mard 色号")).toBeVisible();
  await page.getByLabel(/^M C5 \/ C H07 当前库存 \d+，选择编辑$/).click();
  await expect(operationNotice(page)).toContainText("已选择颜色");
  await expect(operationNotice(page)).toContainText("M C5 / C H07 · 当前库存 7 个。");
  await expect(operationNotice(page)).toContainText("仅填入单色编辑，库存数量未改变；点应用后才会更新库存。");
  await expect(operationNotice(page)).toContainText("将沿用当前数量 -4。");
  await expect(singleMardInput).toHaveValue("C5");
  await expect(singleCocoInput).toHaveValue("H07");
  await expect(page.getByText("mard 色号")).toHaveCount(0);
  await page.getByLabel("关闭操作通知").click();
  await expect(operationNotice(page)).toHaveCount(0);

  await replaceInputValue(singleDeltaInput, "");
  const missingSingleAmountApplyButton = page.getByRole("button", { name: "应用单色库存，填数量" });
  await expect(missingSingleAmountApplyButton).toHaveAttribute("aria-disabled", "true");
  await expect(missingSingleAmountApplyButton).toContainText("填数量");
  await expect(singleClearButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(singleClearButton).toHaveAttribute("aria-label", "清空单色编辑");
  await expect(operationNotice(page)).toHaveCount(0);
  await expect(singleMardInput).toHaveValue("C5");
  await expect(singleCocoInput).toHaveValue("H07");
  await expect(singleDeltaInput).toHaveValue("");
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();
  await replaceInputValue(singleDeltaInput, "1");
  await expect(operationNotice(page)).toHaveCount(0);
  await replaceInputValue(singleDeltaInput, "");

  await replaceInputValue(singleMardInput, "F2");
  await replaceInputValue(singleDeltaInput, "0.5");
  const fractionalSingleAmountApplyButton = page.getByRole("button", { name: "应用单色库存，修正数量" });
  await expect(fractionalSingleAmountApplyButton).toHaveAttribute("aria-disabled", "true");
  await expect(fractionalSingleAmountApplyButton).toContainText("修正数量");
  await expect(singleClearButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(operationNotice(page)).toHaveCount(0);
  await expect(singleMardInput).toHaveValue("F2");
  await expect(singleCocoInput).toHaveValue("C02");
  await expect(singleDeltaInput).toHaveValue("0.5");
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();

  await replaceInputValue(singleCocoInput, "");
  await replaceInputValue(singleMardInput, "ZZZ");
  await replaceInputValue(singleDeltaInput, "1");
  const invalidSingleColorApplyButton = page.getByRole("button", { name: "应用单色库存，修正色号" });
  await expect(invalidSingleColorApplyButton).toHaveAttribute("aria-disabled", "true");
  await expect(invalidSingleColorApplyButton).toContainText("修正色号");
  await expect(singleClearButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(operationNotice(page)).toHaveCount(0);
  await expect(singleMardInput).toHaveValue("ZZZ");
  await expect(singleCocoInput).toHaveValue("");
  await expect(singleDeltaInput).toHaveValue("1");
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();

  await replaceInputValue(singleMardInput, "");
  await replaceInputValue(singleCocoInput, "");
  await replaceInputValue(singleDeltaInput, "abc");
  const missingSingleColorApplyButton = page.getByRole("button", { name: "应用单色库存，选色号" });
  await expect(missingSingleColorApplyButton).toHaveAttribute("aria-disabled", "true");
  await expect(missingSingleColorApplyButton).toContainText("选色号");
  await expect(singleClearButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(operationNotice(page)).toHaveCount(0);
  await expect(page.getByLabel("正在处理：保存库存")).toHaveCount(0);
  await expect(singleMardInput).toHaveValue("");
  await expect(singleCocoInput).toHaveValue("");
  await expect(singleDeltaInput).toHaveValue("abc");
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();

  await batchCodesInput(page).fill("bad line");
  await batchDeltaInput(page).fill("abc");
  const invalidSharedAmountApplyButton = page.getByRole("button", { name: "应用批量库存，共享数量无效" });
  await expect(invalidSharedAmountApplyButton).toHaveAttribute("aria-disabled", "true");
  await expect(invalidSharedAmountApplyButton).toContainText("修正数量");
  await expect(batchResetButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(batchResetButton).toHaveAttribute("aria-label", "重置批量输入");
  await expect(page.getByLabel("批量预览")).toContainText("共享数量需填写非 0 整数");
  await expect(page.getByLabel("批量预览")).toContainText("已忽略 1 行（共享数量无效，预览行暂不应用） · bad line");
  await expect(page.getByLabel("正在处理：保存库存")).toHaveCount(0);
  await expect(batchCodesInput(page)).toHaveValue("bad line");
  await expect(batchDeltaInput(page)).toHaveValue("abc");
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();
  await batchResetButton.click();
  await expect(operationNotice(page)).toContainText("批量输入已重置");
  await expect(operationNotice(page)).toContainText("原草稿没有可应用的有效颜色或数量");
  await expect(batchCodesInput(page)).toHaveValue("");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await page.getByLabel("关闭操作通知").click();

  await batchCodesInput(page).fill("F2\nC02");
  await batchDeltaInput(page).fill("0.5");
  await expect(page.getByLabel("批量预览")).toContainText("共享数量需填写非 0 整数");
  await expect(page.getByRole("button", { name: "应用批量库存，共享数量无效" })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "应用批量库存，共享数量无效" })).toContainText("修正数量");
  await expect(batchResetButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("正在处理：保存库存")).toHaveCount(0);
  await expect(batchCodesInput(page)).toHaveValue("F2\nC02");
  await expect(batchDeltaInput(page)).toHaveValue("0.5");
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();
  await batchDeltaInput(page).fill("0");
  await expect(page.getByLabel("批量预览")).toContainText("共享数量需填写非 0 整数");
  await expect(page.getByRole("button", { name: "应用批量库存，共享数量无效" })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "应用批量库存，共享数量无效" })).toContainText("修正数量");
  await expect(page.getByLabel("正在处理：保存库存")).toHaveCount(0);
  await expect(batchCodesInput(page)).toHaveValue("F2\nC02");
  await expect(batchDeltaInput(page)).toHaveValue("0");
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();

  await batchCodesInput(page).fill("C5 H07 -30");
  await batchDeltaInput(page).fill("");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 1 种，合计 -30 · 实际 -7");
  await expect(page.getByLabel("批量预览")).toContainText("其中 1 色会扣到 0。");
  await expect(page.getByLabel("批量库存影响明细")).toContainText("M C5 / C H07 当前 7 · -30 · 实际 -7 → 0 · 扣到 0");

  await batchCodesInput(page).fill("F2 C02 0.5\nB2 F08 0");
  await batchDeltaInput(page).fill("");
  await expect(page.getByLabel("批量预览")).toContainText("没有可处理的有效颜色或数量");
  await expect(page.getByLabel("批量预览")).toContainText("已忽略 2 行（色号需匹配色卡，数量需为非 0 整数） · F2 C02 0.5");
  await expect(page.getByRole("button", { name: "应用批量库存，无有效记录" })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "应用批量库存，无有效记录" })).toContainText("无有效记录");
  await expect(batchResetButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();
  await batchCodesInput(page).fill("C5 H07 3");

  await page.getByPlaceholder("coco").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("Z999");
  await expect(queryResult).toContainText("未找到该色号");
  await expect(queryResult).toContainText("输入：MARD Z999");
  await expect(queryResult).toContainText("无法判断库存状态");
  await expect(queryResult).toContainText("-");
  await expect(page.getByLabel("查询颜色操作提示")).toContainText("未匹配到色号，编辑和补货需先选择有效 MARD/COCO；本次查询不会修改库存、图纸、账号、单色编辑或批量输入。");
  await expect(page.getByLabel("编辑查询颜色")).toContainText("待查询");
  await expect(page.getByLabel("补齐查询颜色")).toContainText("待查询");
  await expect(page.getByLabel("填入查询颜色图纸缺口到批量输入")).toContainText("待查询");
  await expect(getQueryClearButton(page)).toContainText("清空");
  await expect(page.getByLabel("查询颜色图纸需求")).toHaveCount(0);

  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("coco").nth(1).fill("F08");
  await expect(queryResult).toContainText("B2 / F08");
  await expect(page.getByRole("textbox", { name: "查询 MARD 色号", exact: true })).toHaveValue("B2");
  await expect(queryResult).toContainText("10");
  await expect(queryResult).toContainText("已达到补货目标 · 当前 10 个");
  await expect(page.getByLabel("查询颜色图纸需求")).toContainText("当前未被未扣减图纸使用");
  await expect(page.getByLabel("查询颜色操作提示")).toContainText("库存已达到补货目标，无需补货，库存数量未改变。 当前未扣减图纸无需补该颜色，库存和图纸未改变。");
  const queryReplenishButton = page.getByLabel("补齐查询颜色");
  const queryPatternDemandFillButton = page.getByLabel("填入查询颜色图纸缺口到批量输入");
  await expect(page.getByLabel("编辑查询颜色")).toContainText("编辑");
  await expect(queryReplenishButton).toHaveAttribute("aria-disabled", "true");
  await expect(queryReplenishButton).toContainText("无需补货");
  await expect(queryPatternDemandFillButton).toHaveAttribute("aria-disabled", "true");
  await expect(queryPatternDemandFillButton).toContainText("无需补图纸");
  await page.getByLabel("编辑查询颜色").click();
  await expect(operationNotice(page)).toContainText("已选择颜色");
  await expect(operationNotice(page)).toContainText("仅填入单色编辑，库存数量未改变；点应用后才会更新库存。");
  await expect(singleMardInput).toHaveValue("B2");
  await expect(singleCocoInput).toHaveValue("F08");

  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("coco").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("C5");
  await expect(queryResult).toContainText("C5 / H07");
  await expect(queryResult).toContainText("低库存 · 建议补到 10 个 · 需补 3");
  await expect(page.getByLabel("查询颜色图纸需求")).toContainText("当前未被未扣减图纸使用");
  await expect(queryResult).toContainText("补货选择：当前未扣减图纸无需该色，只需按补货目标补 3 个可点“补齐”。");
  await expect(page.getByLabel("查询颜色操作提示")).toContainText("当前未扣减图纸无需补该颜色，库存和图纸未改变。");
  await page.getByLabel("补齐查询颜色").click();
  await expect(operationNotice(page)).toContainText("已填入查询颜色");
  await expect(operationNotice(page)).toContainText("M C5 / C H07 需补 3 个。");
  await expect(operationNotice(page)).toContainText("仅更新批量输入，库存数量未改变；批量应用后才会补齐库存。");
  await expect(operationNotice(page)).toContainText("批量应用后当前账号库存 48 个。");
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 3");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 1 种，合计 +3");
  await batchCodesInput(page).fill("F2 C02 2\nBAD ROW");
  await expect(page.getByLabel("批量预览")).toContainText("库存总数 45 → 47");
  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("coco").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("C5");
  await page.getByLabel("补齐查询颜色").click();
  await expect(operationNotice(page)).toContainText("已填入查询颜色");
  await expect(operationNotice(page)).toContainText("已替换原有批量颜色草稿：1 种有效草稿，原本会使库存总数 45 → 47（+2）。");
  await expect(operationNotice(page)).toContainText("同时丢弃 1 行无效草稿（色号需匹配色卡，数量需为非 0 整数），首行：BAD ROW。");
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 3");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("coco").nth(1).fill("");
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  await page.waitForTimeout(150);
  const queryMardInput = page.getByRole("textbox", { name: "查询 MARD 色号", exact: true });
  await singleMardInput.fill("B2");
  await singleCocoInput.fill("F08");
  await replaceInputValue(singleDeltaInput, "4");
  await queryMardInput.click();
  await queryMardInput.fill("C");
  await expect(queryMardInput).toHaveValue("C");
  await getQueryClearButton(page).click();
  await expect(operationNotice(page)).toContainText("查询颜色已清空");
  await expect(operationNotice(page)).toContainText("已清空查询 MARD 草稿，已丢弃“MARD C”；原草稿未匹配色卡，只清空查询输入；库存、图纸、单色编辑和批量输入均未改变。");
  await expect(queryResult).toContainText("请选择或输入 MARD/COCO 色号");
  await expect(page.getByLabel("查询颜色操作提示")).toContainText("输入 MARD 或 COCO 后，可查看库存、补货和图纸缺口。");
  await expect(page.getByText("无法判断库存状态")).toHaveCount(0);
  await expect(page.getByText("mard 色号")).toHaveCount(0);
  await expect(singleMardInput).toHaveValue("B2");
  await expect(singleCocoInput).toHaveValue("F08");
  await expect(singleDeltaInput).toHaveValue("4");
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 3");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await expect(page.getByLabel("编辑查询颜色")).toContainText("待查询");
  await expect(page.getByLabel("补齐查询颜色")).toContainText("待查询");
  await expect(page.getByLabel("填入查询颜色图纸缺口到批量输入")).toContainText("待查询");
  await expect(getQueryClearButton(page)).toContainText("无内容");
  await expect(getQueryClearButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(getQueryClearButton(page)).toHaveAttribute("aria-label", "查询颜色暂无内容可清空");

  await page.getByLabel(/^M F2 \/ C C02 当前库存 \d+，选择编辑$/).click();
  await expect(operationNotice(page)).toContainText("已选择颜色");
  await expect(operationNotice(page)).toContainText("M F2 / C C02 · 当前库存 28 个");
  await expect(operationNotice(page)).toContainText("已替换原单色编辑 M B2 / C F08。");
  await replaceInputValue(singleDeltaInput, "4");
  await batchCodesInput(page).fill("B2 F08 1");
  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("coco").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("C5");
  await expect(queryResult).toContainText("C5 / H07");
  await page.getByText("账号", { exact: true }).click();
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "450"));
  await page.getByLabel("默认账号 当前账号，重新选择").click();
  await expect(page.getByLabel("正在处理：整理账号")).toBeVisible();
  await expect(page.getByLabel("正在处理：整理账号")).toHaveAttribute("role", "progressbar");
  await expect(page.getByLabel("默认账号 当前账号，重新选择")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("默认账号 当前账号，重新选择")).toHaveAttribute("aria-label", /默认账号 当前账号，重新选择，整理中/);
  await expect(page.getByLabel("默认账号 当前账号，重新选择")).toContainText("整理中");
  await expect(page.getByRole("textbox", { name: "新账号名称" })).toHaveAttribute("readonly", "");
  await expect(page.getByRole("button", { name: /创建账号并切换/ })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: /创建账号并切换，保存中/ })).toContainText("保存中");
  await expect(page.getByRole("button", { name: /切换到库存页/ })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: /切换到库存页.*处理中/ })).toHaveAttribute("aria-label", /处理中$/);
  await expect(page.getByRole("button", { name: /切换到库存页/ })).toContainText("3 色");
  await expect(operationNotice(page)).toContainText("已在当前账号");
  await expect(operationNotice(page)).toContainText("默认账号 · 3 色、45 个拼豆、0 张图纸、0 个图纸用量");
  await expect(operationNotice(page)).toContainText("没有切换账号或修改库存、图纸、账号搜索结果和页面草稿。");
  await expect(page.getByLabel("正在处理：整理账号")).toHaveCount(0);
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();
  await page.getByText("库存", { exact: true }).click();
  await expect(singleMardInput).toHaveValue("F2");
  await expect(singleCocoInput).toHaveValue("C02");
  await expect(singleDeltaInput).toHaveValue("4");
  await expect(batchCodesInput(page)).toHaveValue("B2 F08 1");
  await expect(page.getByPlaceholder("coco").nth(1)).toHaveValue("H07");
  await inventorySearchInput.fill("C5");
  await expect(inventoryFilterSummary).toContainText("当前筛选：全部 · 搜索：C5 · 1 色 · 7 个");
  await expect(currentInventoryList.getByText("匹配：MARD C5", { exact: true })).toBeVisible();

  await page.getByText("账号", { exact: true }).click();
  const newAccountNameInput = page.getByPlaceholder("新账号名称");
  const newAccountNameClearButton = getAccountCreateNameClearButton(page);
  const createAndSwitchAccountButton = getAccountCreateButton(page);
  await expect(newAccountNameClearButton).toHaveAttribute("aria-disabled", "true");
  await expect(newAccountNameClearButton).toHaveAttribute("aria-label", "新账号名称暂无内容可清空");
  await expect(newAccountNameClearButton).toContainText("无内容");
  await expect(createAndSwitchAccountButton).toHaveAttribute("aria-disabled", "true");
  await newAccountNameInput.fill("失败账号");
  await expect(newAccountNameClearButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(newAccountNameClearButton).toHaveAttribute("aria-label", "清空新账号名称");
  await expect(newAccountNameClearButton).toContainText("清空");
  await expect(createAndSwitchAccountButton).not.toHaveAttribute("aria-disabled", "true");
  const beforeAccountCreateFailure = await snapshotActiveAccountData(page);
  await failNextStateSave(page, "模拟账号创建保存失败");
  await createAndSwitchAccountButton.click();
  await expect(operationNotice(page)).toContainText("保存账号");
  await expect(operationNotice(page)).toContainText("模拟账号创建保存失败");
  await expect(operationNotice(page)).toContainText("已停止本次账号操作");
  await expect(operationNotice(page)).toContainText("保存失败会回滚本次账号变化，账号列表、当前账号、库存和图纸保持原状");
  await expect(page.getByLabel("正在处理：保存账号")).toHaveCount(0);
  await expect(newAccountNameInput).toHaveValue("失败账号");
  await expect(newAccountNameInput).toBeEditable();
  await expect(createAndSwitchAccountButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();
  await expect(page.getByLabel("失败账号 切换账号")).toHaveCount(0);
  await expect(page.evaluate((storageKey: string) => {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
      activeAccountId?: string;
      accounts?: Array<{ name?: string }>;
    };
    return {
      activeAccountId: saved.activeAccountId,
      accountNames: saved.accounts?.map((account) => account.name) ?? [],
    };
  }, STORAGE_KEY)).resolves.toEqual({ activeAccountId: "acct_default", accountNames: ["默认账号"] });
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeAccountCreateFailure);
  await restoreStateSave(page);
  await newAccountNameClearButton.click();
  await expect(operationNotice(page)).toContainText("新账号名称已清空");
  await expect(operationNotice(page)).toContainText("已清空待创建账号名称，已丢弃“失败账号”草稿；只清空新账号名称，账号列表、账号搜索结果、当前账号库存和库存输入草稿均未改变。");
  await expect(newAccountNameInput).toHaveValue("");
  await expect(newAccountNameClearButton).toHaveAttribute("aria-disabled", "true");
  await expect(newAccountNameClearButton).toContainText("无内容");
  await expect(createAndSwitchAccountButton).toHaveAttribute("aria-disabled", "true");
  await newAccountNameInput.fill("新账号");
  await expect(createAndSwitchAccountButton).not.toHaveAttribute("aria-disabled", "true");
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "450"));
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-save-delay-ms", "600"));
  await createAndSwitchAccountButton.click();
  await expect(page.getByLabel("正在处理：检查账号")).toBeVisible();
  const checkingCreateAndSwitchAccountButton = page.getByLabel(/^创建账号并切换/);
  await expect(checkingCreateAndSwitchAccountButton).toHaveAttribute("aria-disabled", "true");
  await expect(checkingCreateAndSwitchAccountButton).toHaveAttribute("aria-label", "创建账号并切换，检查中");
  await expect(checkingCreateAndSwitchAccountButton).toContainText("检查中");
  await expect(page.getByLabel("正在处理：保存账号")).toBeVisible();
  await expect(operationNotice(page)).toContainText("账号创建已开始");
  await expect(operationNotice(page)).toContainText("新账号 将创建为空账号并切换为当前工作账号，会清空当前页面草稿但不会复制、合并或修改其他账号库存、图纸数据");
  await expect(operationNotice(page)).toContainText("正在保存账号数据，保存完成前不要重复操作，完成或失败都会提示。");
  await expect(newAccountNameInput).not.toBeEditable();
  await expect(newAccountNameClearButton).toHaveAttribute("aria-disabled", "true");
  await expect(newAccountNameClearButton).toHaveAttribute("aria-label", "清空新账号名称，处理中");
  await expect(newAccountNameClearButton).toContainText("清空");
  const busyCreateAndSwitchAccountButton = page.getByLabel(/^创建账号并切换/);
  await expect(busyCreateAndSwitchAccountButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyCreateAndSwitchAccountButton).toHaveAttribute("aria-label", "创建账号并切换，保存中");
  await expect(busyCreateAndSwitchAccountButton).toContainText("保存中");
  await expect(operationNotice(page)).toContainText("账号已创建");
  await expect(operationNotice(page)).toContainText("新账号 · 0 色、0 个拼豆、0 张图纸、0 个图纸用量；已切换为当前工作账号并清空页面草稿，没有复制、合并或修改其他账号库存、图纸数据。");
  await expect(page.getByLabel("正在处理：保存账号")).toHaveCount(0);
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-save-delay-ms"));
  await expect(page.getByText("新账号 · 0 色 · 0 个")).toBeVisible();
  await expect(singleMardInput).toHaveValue("");
  await expect(singleCocoInput).toHaveValue("");
  await expect(singleDeltaInput).toHaveValue("");

  await page.getByText("库存", { exact: true }).click();
  await replaceInputValue(singleMardInput, "C5");
  await replaceInputValue(singleDeltaInput, "6");
  await batchCodesInput(page).fill("F2 C02 2");
  await page.getByPlaceholder("coco").nth(1).fill("F08");
  await expect(page.getByText("低库存 · 建议补到 10 个 · 需补 10")).toBeVisible();
  await expect(page.getByLabel("查询颜色图纸需求")).toContainText("当前未被未扣减图纸使用");
  await page.getByText("账号", { exact: true }).click();
  const beforeAccountSwitchFailure = await snapshotActiveAccountData(page);
  await failNextStateSave(page, "模拟账号切换保存失败");
  await page.getByLabel("默认账号 切换账号").click();
  await expect(operationNotice(page)).toContainText("保存账号");
  await expect(operationNotice(page)).toContainText("模拟账号切换保存失败");
  await expect(operationNotice(page)).toContainText("已停止本次账号操作");
  await expect(operationNotice(page)).toContainText("保存失败会回滚本次账号变化，账号列表、当前账号、库存和图纸保持原状");
  await expect(page.getByLabel("正在处理：保存账号")).toHaveCount(0);
  await expect(page.getByText("新账号 · 0 色 · 0 个")).toBeVisible();
  await expect(page.getByLabel("新账号 当前账号，重新选择")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByLabel("默认账号 切换账号")).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.evaluate((storageKey: string) => {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
      activeAccountId?: string;
      accounts?: Array<{ id?: string; name?: string }>;
    };
    const activeName = saved.accounts?.find((account) => account.id === saved.activeAccountId)?.name;
    return { activeAccountId: saved.activeAccountId, activeName };
  }, STORAGE_KEY)).resolves.toEqual(expect.objectContaining({ activeName: "新账号" }));
  await page.getByText("库存", { exact: true }).click();
  await expect(singleMardInput).toHaveValue("C5");
  await expect(singleDeltaInput).toHaveValue("6");
  await expect(batchCodesInput(page)).toHaveValue("F2 C02 2");
  await expect(page.getByPlaceholder("coco").nth(1)).toHaveValue("F08");
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeAccountSwitchFailure);
  await restoreStateSave(page);
  await singleMardInput.fill("F");
  await expect(page.getByText("mard 色号")).toBeVisible();
  await page.getByText("账号", { exact: true }).click();
  await newAccountNameInput.fill("切换残留新账号");
  await page.getByLabel("新账号 重命名").click();
  await page.getByRole("textbox", { name: "重命名账号名称", exact: true }).fill("切换残留名称");
  await page.getByLabel("默认账号 切换账号").click();
  await expect(operationNotice(page)).toContainText("账号已切换");
  await expect(operationNotice(page)).toContainText("默认账号 · 3 色、45 个拼豆、0 张图纸、0 个图纸用量；已切换当前工作账号并清空页面草稿，没有合并或修改任何账号库存、图纸数据。");
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();
  await expect(page.getByLabel("默认账号 当前账号，重新选择")).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("textbox", { name: "重命名账号名称", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("新账号 重命名")).toBeVisible();
  await expect(newAccountNameInput).toHaveValue("");
  await page.getByText("库存", { exact: true }).click();
  await expect(singleMardInput).toHaveValue("");
  await expect(singleDeltaInput).toHaveValue("");
  await expect(page.getByText("mard 色号")).toHaveCount(0);
  await expect(batchCodesInput(page)).toHaveValue("");
  const resetInventorySearchInput = textInputByLabel(page, "搜索库存色号");
  await expect(resetInventorySearchInput).toHaveValue("");
  await expect(inventoryFilterSummary).toContainText("当前筛选：全部 · 3 色 · 45 个");
  await page.getByText("图纸", { exact: true }).click();
  await page.getByPlaceholder("图纸名称").fill("筛选重置图纸");
  const filterResetPatternChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "选择图纸图片并识别到默认账号" }).click();
  await (await filterResetPatternChooserPromise).setFiles(GENERATED_GRID_PATTERN_PATH);
  await expect(page.getByText("筛选重置图纸")).toBeVisible();
  await expect(page.getByText("识别成功 · 按格取色 · 3 色 · 未扣减")).toBeVisible();
  await page.getByRole("button", { name: "显示识别异常图纸" }).click();
  await expect(page.getByLabel("图纸空结果提示")).toContainText("当前账号 默认账号 在“识别异常”筛选下没有图纸。");
  await expect(page.getByLabel("图纸空结果提示")).toContainText("可点“恢复全部”切回全部图纸，或先选择图片导入新的图纸；不会修改图纸、库存、账号数据或页面草稿。");
  await textInputByLabel(page, "搜索图纸或色号").fill("筛选重置图纸");
  await expect(page.getByLabel("当前图纸筛选摘要")).toContainText("当前筛选：识别异常 · 搜索：筛选重置图纸 · 0 张 · 总用量 0 个");
  await page.getByText("账号", { exact: true }).click();
  await page.getByLabel("新账号 切换账号").click();
  await expect(page.getByText("新账号 · 0 色 · 0 个")).toBeVisible();
  await page.getByText("账号", { exact: true }).click();
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-save-delay-ms", "600"));
  await page.getByLabel("默认账号 切换账号").click();
  await expect(page.getByLabel("正在处理：保存账号")).toBeVisible();
  await expect(operationNotice(page)).toContainText("账号切换已开始");
  await expect(operationNotice(page)).toContainText("将切换到 默认账号，切换会清空当前页面草稿但不会合并或修改任何账号库存、图纸数据");
  await expect(operationNotice(page)).toContainText("正在保存账号数据，保存完成前不要重复操作，完成或失败都会提示。");
  await expect(page.getByLabel("默认账号 当前账号，重新选择")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("默认账号 当前账号，重新选择")).toHaveAttribute("aria-label", /默认账号 当前账号，重新选择，保存中/);
  await expect(page.getByLabel("默认账号 当前账号，重新选择")).toContainText("保存中");
  await expect(page.getByLabel("新账号 切换账号")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("新账号 切换账号")).toHaveAttribute("aria-label", /新账号 切换账号，保存中/);
  await expect(page.getByLabel("新账号 切换账号")).toContainText("保存中");
  await expect(operationNotice(page)).toContainText("账号已切换");
  await expect(operationNotice(page)).toContainText("默认账号 · 3 色、45 个拼豆、1 张图纸、85 个图纸用量；已切换当前工作账号并清空页面草稿，没有合并或修改任何账号库存、图纸数据。");
  await expect(page.getByLabel("正在处理：保存账号")).toHaveCount(0);
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-save-delay-ms"));
  await page.getByText("图纸", { exact: true }).click();
  await expect(textInputByLabel(page, "搜索图纸或色号")).toHaveValue("");
  await expect(page.getByLabel("当前图纸筛选摘要")).toContainText("当前筛选：全部 · 1 张 · 总用量 85 个");
  await expect(page.getByText("筛选重置图纸")).toBeVisible();
  await page.getByText("库存", { exact: true }).click();
  await page.getByLabel("填入MARD/COCO 221色到批量输入").click();
  await batchDeltaInput(page).fill("3");
  await page.getByLabel("应用批量库存").click();
  await expect(lowStockPanel).toContainText("219 色 ≤ 10 个");
  await expect(lowStockPanel).toContainText("还有 213 色低库存未展开，补货按钮会一并填入。");
  await expect(page.getByRole("button", { name: "填入低库存补货到批量输入" })).toBeVisible();

  await page.evaluate(({ storageKey, state }) => {
    window.localStorage.setItem(storageKey, JSON.stringify(state));
  }, { storageKey: STORAGE_KEY, state: longQueryDemandState });
  await page.goto("/");
  await page.getByPlaceholder("mard").nth(1).fill("C5");
  await expect(queryResult).toContainText("C5 / H07");
  const longQueryPatternDemand = page.getByLabel("查询颜色图纸需求");
  await expect(longQueryPatternDemand).toContainText("4 张未扣减图纸共需 36 个");
  await expect(longQueryPatternDemand).toContainText("按全部制作还缺 34 个 · 4 张单独制作会缺");
  await expect(longQueryPatternDemand).toContainText("查询需求图纸1 需 12 个 · 单张缺 10");
  await expect(longQueryPatternDemand).toContainText("查询需求图纸2 需 10 个 · 单张缺 8");
  await expect(longQueryPatternDemand).toContainText("还有 2 张相关图纸未展开，补图纸会按全部需求填入。");
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });
  await page.waitForTimeout(150);
  const queryCocoForPatternShortageFill = page.getByRole("textbox", { name: "查询 COCO 色号", exact: true });
  await queryCocoForPatternShortageFill.click();
  await expect(page.getByText("coco 色号", { exact: true })).toBeVisible();
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "450"));
  await page.getByLabel("填入查询颜色图纸缺口到批量输入").click();
  await expect(page.getByLabel("正在处理：生成查询缺口")).toBeVisible();
  const generatingQueryPatternDemandButton = page.getByLabel(/^填入查询颜色图纸缺口到批量输入/);
  await expect(generatingQueryPatternDemandButton).toHaveAttribute("aria-label", "填入查询颜色图纸缺口到批量输入，生成中");
  await expect(generatingQueryPatternDemandButton).toContainText("生成中");
  await expect(page.getByLabel("正在处理：整理查询缺口")).toBeVisible();
  const organizingQueryPatternDemandButton = page.getByLabel(/^填入查询颜色图纸缺口到批量输入/);
  await expect(organizingQueryPatternDemandButton).toHaveAttribute("aria-label", "填入查询颜色图纸缺口到批量输入，整理中");
  await expect(organizingQueryPatternDemandButton).toContainText("整理中");
  await expect(operationNotice(page)).toContainText("查询颜色图纸缺口生成已开始");
  await expect(operationNotice(page)).toContainText("M C5 / C H07 的未扣减图纸缺口正在整理到批量输入");
  await expect(operationNotice(page)).toContainText("只会生成批量输入草稿，不会修改库存、图纸或账号数据，完成或失败都会提示。");
  await expect(operationNotice(page)).toContainText("已填入图纸缺口");
  await expect(operationNotice(page)).toContainText("M C5 / C H07 按当前未扣减图纸还缺 34 个。");
  await expect(operationNotice(page)).toContainText("仅更新批量输入，库存数量未改变；批量应用后才会补齐库存。");
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));
  await expect(page.getByText("coco 色号", { exact: true })).toHaveCount(0);
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 34");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 1 种，合计 +34");

  const longBatchRows = Array.from({ length: 301 }, () => "F2 C02 1").join("\n");
  await batchCodesInput(page).fill(longBatchRows);
  await batchDeltaInput(page).fill("");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 1 种，合计 +300");
  await expect(page.getByLabel("批量预览")).toContainText("预览仅统计前 300 行，后续行会在应用时完整解析。");
  await expect(page.getByLabel("批量预览")).toContainText("库存总数 2 → 302");
  await expect(page.getByLabel("批量库存影响明细")).toContainText("M F2 / C C02 当前 0 · +300 → 300");
  await page.getByLabel("应用批量库存").click();
  await expect(operationNotice(page)).toContainText("批量库存已更新");
  await expect(operationNotice(page)).toContainText("已处理 1 种拼豆（301 条记录），库存总数 2 → 303（+301）。");
  await expect(page.getByText("长需求账号 · 2 色 · 303 个")).toBeVisible();
  await expect(batchCodesInput(page)).toHaveValue("");
  await expect(batchDeltaInput(page)).toHaveValue("");

  await batchCodesInput(page).fill(longBatchRows);
  await expect(page.getByLabel("批量预览")).toContainText("将处理 1 种，合计 +300");
  await page.getByLabel("填入查询颜色图纸缺口到批量输入").click();
  await expect(operationNotice(page)).toContainText("已替换原有批量颜色草稿：预览窗口内 1 种有效草稿，预览内会使库存总数 303 → 603（+300）。后续行未预览但已一并替换。");
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 34");

  await page.screenshot({
    path: path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-direct-actions.png`),
    fullPage: true,
  });

  writeFileSync(
    path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-direct-actions-report.json`),
    `${JSON.stringify({
      project: testInfo.project.name,
      checked: [
        "single inventory add through UI",
        "MARD input filters suggestions and fills the paired COCO code",
        "single inventory preview shows current and next count",
        "single inventory preview shows actual clamped impact when a deduction exceeds stock",
        "single inventory preview shows account inventory total before and after applying",
        "single inventory preview shows related undeducted pattern impact",
        "single inventory preview names related undeducted patterns",
        "single inventory preview groups related patterns by post-apply readiness",
        "single inventory edit inputs can be cleared",
        "blank single inventory edit keeps apply action disabled",
        "single inventory clear notice confirms cleared fields and unchanged inventory",
        "single inventory clear notice keeps query and batch drafts unchanged",
        "single inventory clear closes pending color suggestions",
        "operation notice can be dismissed after feedback is read",
        "visible completion notice after inventory edit",
        "single inventory save start notice explains pending inventory persistence before completion",
        "single inventory save failure keeps typed amount and restores inventory",
        "single inventory save failure preserves active account data snapshot",
        "single inventory apply button recovers after save failure",
        "single inventory apply succeeds after save failure retry",
        "single inventory unmatched MARD clears stale COCO code",
        "single inventory unmatched COCO clears stale MARD code",
        "COCO-only single inventory add through UI",
        "negative inventory edit clamps through UI",
        "negative inventory edit applies a zero-floor count through UI",
        "batch inventory add through UI",
        "batch inventory format hint explains per-row and shared quantities",
        "batch inventory save failure keeps rows and restores inventory",
        "batch inventory save failure preserves active account data snapshot",
        "batch inventory apply button recovers after save failure",
        "batch inventory apply succeeds after save failure retry",
        "batch inventory save start notice explains pending inventory persistence before completion",
        "successful batch inventory apply clears rows and shared amount",
        "batch preview summarizes valid rows before applying",
        "batch preview explains active quantity parsing mode",
        "batch preview shows ignored invalid rows before applying",
        "batch apply notice reports ignored invalid rows",
        "batch inventory supports per-row quantities",
        "batch inventory applies per-row quantities to saved totals",
        "batch inventory accepts single-code per-row quantities",
        "batch inventory accepts single-code rows with a shared quantity",
        "batch inventory merges duplicate single-code rows with a shared quantity",
        "fractional single inventory amount is rejected without changing inventory",
        "single inventory unmatched color is rejected without changing inventory",
        "fractional and zero batch row amounts are ignored without changing inventory",
        "batch preview rejects rows without shared or row quantities",
        "invalid shared batch quantity shows a specific preview and notice",
        "fractional and zero shared batch quantities preserve inventory",
        "low stock warning highlights colors at or below threshold",
        "low stock warning shows total replenishment amount",
        "low stock warning shows inventory total after replenishment",
        "low stock warning shows per-color replenishment amount",
        "low stock warning caps long lists and summarizes hidden low-stock colors",
        "low stock warning keeps replenishment action visible and disabled when every threshold color is already at target",
        "low stock replenishment target can be adjusted",
        "empty low stock replenishment target explains default-value fallback",
        "low stock replenishment target can be reset to default",
        "low stock reset notice confirms default target without changing inventory",
        "fractional low stock replenishment target shows default-value hint",
        "low stock warning can generate replenishment batch rows",
        "low stock replenishment start notice explains batch draft generation and unchanged data",
        "low stock replenishment notice summarizes target and total amount",
        "low stock replenishment notice shows inventory total after replenishment",
        "low stock replenishment action exposes an explicit batch-fill label",
        "low stock replenishment action closes pending color suggestions",
        "data overview low-stock fill returns to inventory batch input",
        "bottom tab switch closes pending color suggestions",
        "inventory filters expose natural labels for all, empty, low-stock, enough, and empty states",
        "inventory filter switch closes pending color suggestions",
        "inventory filter summary shows filtered color and bead totals",
        "inventory search scope hint explains searchable color fields and filter stacking",
        "inventory list search narrows swatches by COCO code",
        "inventory list search combines with stock filters",
        "inventory search result swatches show the matched MARD or COCO source",
        "inventory list search empty state distinguishes search from filter-only empty states",
        "inventory empty states suggest clear or restore next actions",
        "inventory list search can be cleared",
        "inventory search clear notice confirms only search is cleared and drafts are preserved",
        "inventory filter and search restore notice confirms only list view is restored",
        "inventory filter and search restore keeps inventory input drafts unchanged",
        "batch palette shortcut fills all MARD/COCO rows",
        "batch palette shortcut start notice explains batch draft generation and unchanged data",
        "batch palette shortcut clears stale shared amount",
        "batch palette shortcut closes pending color suggestions",
        "batch palette shortcut notice summarizes inserted rows without changing inventory",
        "batch palette shortcut notice explains existing batch input replacement",
        "batch replacement notice reports ignored invalid draft rows",
        "batch reset clears palette rows and amount",
        "batch reset notice confirms cleared rows, amount, and unchanged inventory",
        "batch reset notice keeps single edit and query drafts unchanged",
        "batch reset closes pending color suggestions",
        "batch reset is disabled until batch rows or amount are entered",
        "blank batch inventory edit keeps apply action disabled",
        "batch preview shows merged per-color current delta and next counts",
        "batch preview shows actual clamped impact when a deduction exceeds stock",
        "batch preview summary shows actual clamped total when deductions exceed stock",
        "batch preview shows account inventory total before and after applying",
        "batch preview shows related undeducted pattern impact",
        "batch preview caps long impact lists and summarizes hidden impact totals",
        "batch preview hidden impact summary shows actual clamped total when deductions exceed stock",
        "batch preview hides impact rows when there are no valid deltas",
        "batch preview truncates very long input with visible full-apply notice",
        "batch apply fully parses rows beyond the preview window",
        "inventory swatch fills single-edit inputs",
        "inventory swatch selection closes pending color suggestions",
        "inventory swatch selection notice includes current stock",
        "inventory swatch selection notice explains reused single-edit amount",
        "inventory swatch labels include current counts",
        "missing single inventory amount shows failure notice and preserves inventory",
        "invalid single inventory edit notice keeps draft for retry and unchanged inventory",
        "correcting single inventory input clears the stale validation notice",
        "invalid single inventory edit shows failure notice and preserves inventory",
        "single inventory unmatched color is rejected without changing inventory",
        "invalid single inventory edit preserves editable input without entering save busy state",
        "invalid batch inventory edit shows actionable failure notice and preserves inventory",
        "invalid batch inventory edit notice keeps draft for retry and unchanged inventory",
        "correcting batch inventory input clears the stale validation notice",
        "invalid batch inventory edit preserves editable input without entering save busy state",
        "new account name input can be cleared after save failure",
        "new account name clear notice confirms only the pending name is cleared",
        "COCO query through UI",
        "COCO query fills the paired MARD code for edit and replenishment actions",
        "query scope hint explains MARD or COCO lookup and read-only behavior",
        "query result shows target-reached status without zero replenishment copy",
        "query result shows low-stock status",
        "query result updates in a named live region",
        "query result shows when no active pattern needs the color",
        "query result explains disabled edit, replenishment, and pattern-shortage actions",
        "query result shows exact replenishment amount",
        "query result can fill replenishment batch row",
        "query replenishment notice shows inventory total after replenishment",
        "query replenishment action closes pending color suggestions",
        "query result caps long pattern demand lists and summarizes hidden related patterns",
        "query result fills single-edit inputs",
        "query inputs can be cleared from the result card",
        "query clear notice confirms cleared query fields and unchanged inventory",
        "query clear notice summarizes cleared stock and demand context",
        "query clear notice keeps edit drafts unchanged for matched query drafts",
        "query clear notice explains unmatched cleared query drafts",
        "query clear notice keeps edit drafts unchanged for unmatched query drafts",
        "query clear notice keeps batch draft unchanged for unmatched query drafts",
        "query clear closes pending color suggestions",
        "unknown color query shows an explicit empty state",
        "unknown color query echoes the unmatched user input",
        "unknown color query shows no stock status",
        "reselecting the active account preserves transient inventory inputs",
        "reselecting the active account shows busy progress while account totals are summarized",
        "reselecting the active account disables account controls and tabs while summarizing",
        "account creation save failure keeps typed name and active account",
        "account creation save failure preserves active account data snapshot",
        "account creation button recovers after save failure",
        "account creation succeeds after save failure retry",
        "account creation start notice explains empty-account switch and pending save",
        "account creation and switch through UI",
        "account creation exposes an explicit create-and-switch label",
        "account creation completion summarizes empty account totals",
        "account creation controls explain save busy state",
        "account creation button is disabled while local persistence is pending",
        "new account name input is disabled during account creation save",
        "new account name clear button is disabled while account creation save is pending",
        "new account name clear button explains save busy state",
        "blank account creation keeps create action disabled with a reason label",
        "account switch save failure keeps active account and transient inputs",
        "account switch save failure preserves active account data snapshot",
        "account switch button recovers after save failure",
        "account switch succeeds after save failure retry",
        "account switch start notice explains draft reset and unchanged account data before save completes",
        "account switch controls expose current-account selected state",
        "account switch controls explain save busy state",
        "account switch completion summarizes inventory and pattern totals",
        "account switch clears pending account rename editor",
        "account switch clears pending new-account name",
        "account switch closes pending color suggestions",
        "transient inventory inputs reset after account switch",
        "account switch resets inventory search",
        "account switch resets inventory filter to all",
        "account switch resets pattern search",
        "account switch resets pattern filter to all",
      ],
      dialogMessages,
    }, null, 2)}\n`,
  );
});

test("account rename and safe delete work from UI controls", async ({ page }, testInfo) => {
  await seedPageState(page, accountManagementState);
  const dialogMessages: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogMessages.push(`${dialog.message()}`);
    await dialog.accept();
  });

  await page.goto("/");
  await page.getByText("账号", { exact: true }).click();
  const accountSearchInput = textInputByLabel(page, "搜索账号、库存或图纸用色");
  const clearAccountSearchButton = getAccountSearchClearButton(page);
  const restoreAccountSearchButton = getAccountSearchRestoreButton(page);
  const currentAccountList = page.getByLabel("当前账号列表");
  await expect(page.getByLabel("当前账号搜索摘要")).toContainText("共 4 个账号");
  await expect(clearAccountSearchButton).toHaveAttribute("aria-disabled", "true");
  await expect(clearAccountSearchButton).toHaveAttribute("aria-label", "账号搜索暂无内容可清空");
  await expect(clearAccountSearchButton).toContainText("无内容");
  await expect(restoreAccountSearchButton).toHaveAttribute("aria-disabled", "true");
  await expect(restoreAccountSearchButton).toHaveAttribute("aria-label", "账号已显示全部搜索结果");
  await expect(restoreAccountSearchButton).toContainText("已全部");
  await expect(page.getByText("可按账号名称、库存 MARD/COCO 色号、图纸名称或图纸用色搜索，只筛选列表，不会切换当前账号或修改账号列表、库存、图纸、页面草稿。")).toBeVisible();
  await expect(page.getByText("主账号", { exact: true })).toBeVisible();
  await expect(page.getByText("备用账号", { exact: true })).toBeVisible();
  await expect(page.getByText("临时账号", { exact: true })).toBeVisible();
  await expect(page.getByText("达标账号", { exact: true })).toBeVisible();
  await expect(page.getByText("2 色 · 180 个 · 1 张图纸 · 图纸用量 20 个", { exact: true })).toBeVisible();
  await expect(page.getByText("可开工 1 张 · 需补货 0 张 · 已扣减 0 张", { exact: true })).toBeVisible();
  await expect(page.getByLabel("主账号 当前账号，重新选择")).toHaveAttribute(
    "aria-label",
    /2 色，180 个库存，1 张图纸，图纸用量 20 个，可开工 1 张，需补货 0 张，已扣减 0 张/,
  );
  await expect(page.getByText("2 色 · 11 个 · 0 张图纸", { exact: true })).toBeVisible();
  await expect(page.getByText("1 色 · 10 个 · 0 张图纸", { exact: true })).toBeVisible();
  await expect(page.getByText("低库存 1 色 · 补到 10 个还需 3 个", { exact: true })).toBeVisible();
  await expect(page.getByText("低库存 2 色 · 补到 10 个还需 9 个", { exact: true })).toBeVisible();
  await expect(page.getByText("预警 1 色 · 无需补货", { exact: true })).toBeVisible();
  await expect(page.getByLabel("主账号 从账号卡片填入低库存补货到批量输入")).toHaveCount(0);
  await expect(page.getByLabel("备用账号 从账号卡片填入低库存补货到批量输入")).toHaveCount(0);
  await page.getByLabel("达标账号 切换账号").click();
  await expect(operationNotice(page)).toContainText("账号已切换");
  await expect(page.getByText("达标账号 · 1 色 · 10 个")).toBeVisible();
  await expect(page.getByLabel("达标账号 当前账号，重新选择")).toHaveAttribute(
    "aria-label",
    /1 色，10 个库存，0 张图纸，预警 1 色，无需补货/,
  );
  const targetAccountLowStockFillButton = page.getByLabel("达标账号 从账号卡片填入低库存补货到批量输入");
  await expect(targetAccountLowStockFillButton).toHaveAttribute("aria-disabled", "true");
  await expect(targetAccountLowStockFillButton).toContainText("无需补货");
  await expect(targetAccountLowStockFillButton).toHaveAttribute("aria-label", "达标账号 从账号卡片填入低库存补货到批量输入，无需补货");
  await page.getByLabel("临时账号 切换账号").click();
  await expect(operationNotice(page)).toContainText("账号已切换");
  await expect(page.getByText("临时账号 · 2 色 · 11 个")).toBeVisible();
  const activeAccountCard = page.getByLabel("临时账号 当前账号，重新选择");
  const activeAccountLowStockFillButton = page.getByLabel("临时账号 从账号卡片填入低库存补货到批量输入");
  await expect(activeAccountCard).toContainText("当前");
  await expect(activeAccountLowStockFillButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(activeAccountLowStockFillButton).toContainText("补货");
  await accountSearchInput.fill("账号");
  await expect(clearAccountSearchButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(clearAccountSearchButton).toContainText("清空");
  await expect(restoreAccountSearchButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(restoreAccountSearchButton).toContainText("恢复全部");
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-save-delay-ms", "600"));
  await page.getByLabel("备用账号 重命名").click();
  const saveRenameAccountButton = getRenameAccountSaveButton(page);
  await page.getByRole("textbox", { name: "重命名账号名称", exact: true }).fill("忙碌备用");
  await saveRenameAccountButton.click();
  await expect(page.getByLabel("正在处理：保存账号")).toBeVisible();
  await expect(accountSearchInput).not.toBeEditable();
  await expect(clearAccountSearchButton).toHaveAttribute("aria-disabled", "true");
  await expect(clearAccountSearchButton).toHaveAttribute("aria-label", "清空账号搜索，处理中");
  await expect(clearAccountSearchButton).toContainText("清空");
  await expect(restoreAccountSearchButton).toHaveAttribute("aria-disabled", "true");
  await expect(restoreAccountSearchButton).toHaveAttribute("aria-label", "恢复全部账号搜索，处理中");
  await expect(restoreAccountSearchButton).toContainText("恢复全部");
  await expect(activeAccountCard).toHaveAttribute("aria-disabled", "true");
  await expect(activeAccountCard).toHaveAttribute("aria-label", /临时账号 当前账号，重新选择，保存中/);
  await expect(activeAccountCard).toContainText("保存中");
  await expect(activeAccountLowStockFillButton).toHaveAttribute("aria-disabled", "true");
  await expect(activeAccountLowStockFillButton).toHaveAttribute("aria-label", "临时账号 从账号卡片填入低库存补货到批量输入，处理中");
  await expect(activeAccountLowStockFillButton).toContainText("处理中");
  await expect(operationNotice(page)).toContainText("账号已重命名");
  await expect(operationNotice(page)).toContainText("备用账号 → 忙碌备用");
  await expect(page.getByLabel("正在处理：保存账号")).toHaveCount(0);
  await clearAccountSearchButton.click();
  await expect(accountSearchInput).toHaveValue("");
  await page.getByLabel("忙碌备用 重命名").click();
  await page.getByRole("textbox", { name: "重命名账号名称", exact: true }).fill("备用账号");
  await saveRenameAccountButton.click();
  await expect(operationNotice(page)).toContainText("账号已重命名");
  await expect(operationNotice(page)).toContainText("忙碌备用 → 备用账号");
  await expect(activeAccountLowStockFillButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(activeAccountLowStockFillButton).toContainText("补货");
  await page.getByLabel("临时账号 从账号卡片填入低库存补货到批量输入").click();
  await expect(page.getByText("拼豆库存", { exact: true })).toBeVisible();
  await expect(operationNotice(page)).toContainText("已生成补库存记录");
  await expect(operationNotice(page)).toContainText("已填入 2 种低库存颜色，补到 10 个共需 9 个。");
  await expect(operationNotice(page)).toContainText("仅更新批量输入，库存数量未改变；批量应用后才会补齐库存。");
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 5\nF3 C03 4");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 2 种，合计 +9");
  await page.getByText("账号", { exact: true }).click();
  await page.getByLabel("主账号 切换账号").click();
  await expect(operationNotice(page)).toContainText("账号已切换");
  await expect(page.getByText("主账号 · 2 色 · 180 个")).toBeVisible();
  await accountSearchInput.fill("备用");
  await expect(page.getByLabel("当前账号搜索摘要")).toContainText("当前搜索：备用 · 1 / 4 个账号");
  await expect(currentAccountList.getByText("备用账号", { exact: true })).toBeVisible();
  await expect(currentAccountList.getByText("匹配：账号名 备用账号", { exact: true })).toBeVisible();
  await expect(currentAccountList.getByText("主账号", { exact: true })).toHaveCount(0);
  await expect(clearAccountSearchButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(clearAccountSearchButton).toContainText("清空");
  await accountSearchInput.fill("B2");
  await expect(page.getByLabel("当前账号搜索摘要")).toContainText("当前搜索：B2 · 2 / 4 个账号");
  await expect(currentAccountList.getByText("主账号", { exact: true })).toBeVisible();
  await expect(currentAccountList.getByText("达标账号", { exact: true })).toBeVisible();
  await expect(currentAccountList.getByText("匹配：库存 M B2 / C F08 · 图纸用色 M B2 / C F08 · 账号图纸", { exact: true })).toBeVisible();
  await expect(currentAccountList.getByText("匹配：库存 M B2 / C F08", { exact: true })).toBeVisible();
  await expect(currentAccountList.getByText("备用账号", { exact: true })).toHaveCount(0);
  await accountSearchInput.fill("C02");
  await expect(page.getByLabel("当前账号搜索摘要")).toContainText("当前搜索：C02 · 1 / 4 个账号");
  await expect(currentAccountList.getByText("主账号", { exact: true })).toBeVisible();
  await expect(currentAccountList.getByText("匹配：库存 M F2 / C C02 · 图纸用色 M F2 / C C02 · 账号图纸", { exact: true })).toBeVisible();
  await expect(currentAccountList.getByText("达标账号", { exact: true })).toHaveCount(0);
  await expect(currentAccountList.getByText("临时账号", { exact: true })).toHaveCount(0);
  await accountSearchInput.fill("账号图纸");
  await expect(page.getByLabel("当前账号搜索摘要")).toContainText("当前搜索：账号图纸 · 1 / 4 个账号");
  await expect(currentAccountList.getByText("主账号", { exact: true })).toBeVisible();
  await expect(currentAccountList.getByText("匹配：图纸 账号图纸", { exact: true })).toBeVisible();
  await expect(currentAccountList.getByText("临时账号", { exact: true })).toHaveCount(0);
  await accountSearchInput.fill("不存在账号");
  await expect(page.getByLabel("当前账号搜索摘要")).toContainText("当前搜索：不存在账号 · 0 / 4 个账号");
  await expect(page.getByText("当前搜索“不存在账号”下没有账号。")).toBeVisible();
  const accountEmptyHint = page.getByLabel("账号空结果提示");
  await expect(accountEmptyHint).toContainText("可点“恢复全部”清空账号搜索，或换一个账号名称、库存色号、图纸名称或图纸用色关键词；不会切换当前账号或修改账号列表、库存、图纸、页面草稿。");
  const accountEmptyRestoreButton = accountEmptyHint.getByRole("button", { name: "恢复全部账号搜索" });
  await expect(accountEmptyRestoreButton).toBeVisible();
  await expect(accountEmptyRestoreButton).toContainText("恢复全部");
  await page.getByPlaceholder("新账号名称").fill("搜索恢复保留新账号");
  const beforeAccountSearchRestore = await snapshotActiveAccountData(page);
  await accountEmptyRestoreButton.click();
  await expect(operationNotice(page)).toContainText("账号搜索已恢复");
  await expect(operationNotice(page)).toContainText("从“不存在账号”搜索恢复到全部，已显示全部 4 个账号；只恢复账号搜索视图，账号列表数据、当前账号库存和新账号名称草稿均未改变。");
  await expect(accountSearchInput).toHaveValue("");
  await expect(page.getByPlaceholder("新账号名称")).toHaveValue("搜索恢复保留新账号");
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeAccountSearchRestore);
  await expect(page.getByLabel("当前账号搜索摘要")).toContainText("共 4 个账号");
  await expect(restoreAccountSearchButton).toContainText("已全部");
  await page.getByPlaceholder("新账号名称").fill("搜索保留新账号");
  await accountSearchInput.fill("备用");
  const beforeAccountSearchClear = await snapshotActiveAccountData(page);
  await clearAccountSearchButton.click();
  await expect(operationNotice(page)).toContainText("账号搜索已清空");
  await expect(operationNotice(page)).toContainText("已清空“备用”搜索，原先匹配 1 / 4 个账号；已恢复全部 4 个账号；只清空账号搜索，账号列表数据、当前账号库存和新账号名称草稿均未改变。");
  await expect(accountSearchInput).toHaveValue("");
  await expect(page.getByPlaceholder("新账号名称")).toHaveValue("搜索保留新账号");
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeAccountSearchClear);
  await expect(page.getByLabel("当前账号搜索摘要")).toContainText("共 4 个账号");
  await expect(clearAccountSearchButton).toContainText("无内容");
  await page.getByLabel("关闭操作通知").click();
  await expect(operationNotice(page)).toHaveCount(0);
  await page.getByPlaceholder("新账号名称").fill("");
  const createAndSwitchAccountButton = getAccountCreateButton(page);
  await expect(createAndSwitchAccountButton).toHaveAttribute("aria-disabled", "true");
  await expect(createAndSwitchAccountButton).toHaveAttribute("aria-label", "创建账号并切换，待名称");
  await expect(createAndSwitchAccountButton).toContainText("待名称");
  await page.getByPlaceholder("新账号名称").fill("   ");
  await expect(createAndSwitchAccountButton).toHaveAttribute("aria-disabled", "true");
  await expect(createAndSwitchAccountButton).toHaveAttribute("aria-label", "创建账号并切换，待名称");
  await expect(createAndSwitchAccountButton).toContainText("待名称");
  await expect(page.getByText("主账号 · 2 色 · 180 个")).toBeVisible();
  await expect(page.getByLabel("默认账号 当前账号，重新选择")).toHaveCount(0);
  await page.getByPlaceholder("新账号名称").fill("备用账号");
  await expect(createAndSwitchAccountButton).toHaveAttribute("aria-disabled", "true");
  await expect(createAndSwitchAccountButton).toHaveAttribute("aria-label", "创建账号并切换，名称重复");
  await expect(createAndSwitchAccountButton).toContainText("名称重复");
  await expect(page.getByPlaceholder("新账号名称")).toHaveValue("备用账号");
  await expect(operationNotice(page)).toHaveCount(0);
  await expect(page.getByText("主账号 · 2 色 · 180 个")).toBeVisible();
  await expect(page.getByLabel("备用账号 切换账号")).toHaveCount(1);
  await page.getByText("库存", { exact: true }).click();
  await batchCodesInput(page).fill("C5 H07 5\nF3 C03 4");
  await batchDeltaInput(page).fill("");
  await page.getByText("账号", { exact: true }).click();
  await accountSearchInput.fill("备用");
  await page.getByPlaceholder("新账号名称").fill("备用账号新");
  await expect(operationNotice(page)).toContainText("页面已切换");
  await expect(operationNotice(page)).toContainText("已切到“账号”页，当前账号 主账号，共 4 个账号；只切换工作区，库存、图纸、账号数据和页面草稿均未改变。");
  const createAccountNameClearButton = getAccountCreateNameClearButton(page);
  await expect(createAccountNameClearButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(createAccountNameClearButton).toContainText("清空");
  await createAccountNameClearButton.click();
  await expect(operationNotice(page)).toContainText("新账号名称已清空");
  await expect(operationNotice(page)).toContainText("已清空待创建账号名称，已丢弃“备用账号新”草稿；只清空新账号名称，账号列表、账号搜索结果、当前账号库存和库存输入草稿均未改变。");
  await expect(page.getByPlaceholder("新账号名称")).toHaveValue("");
  await expect(createAccountNameClearButton).toHaveAttribute("aria-disabled", "true");
  await expect(createAccountNameClearButton).toContainText("无内容");
  await expect(accountSearchInput).toHaveValue("备用");
  await expect(page.getByLabel("当前账号搜索摘要")).toContainText("当前搜索：备用 · 1 / 4 个账号");
  await expect(page.getByLabel("备用账号 切换账号")).toBeVisible();
  await expect(page.getByText("主账号 · 2 色 · 180 个")).toBeVisible();
  await page.getByText("库存", { exact: true }).click();
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 5\nF3 C03 4");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await page.getByText("账号", { exact: true }).click();
  await accountSearchInput.fill("");

  await page.getByLabel("临时账号 重命名").click();
  await expect(operationNotice(page)).toContainText("账号重命名待保存");
  await expect(operationNotice(page)).toContainText("临时账号 已进入重命名编辑；保存前不会修改账号名称、库存、图纸、当前账号或账号搜索结果。");
  await page.getByLabel("关闭操作通知").click();
  await expect(operationNotice(page)).toHaveCount(0);
  await page.getByRole("textbox", { name: "重命名账号名称", exact: true }).fill("主账号");
  await expect(saveRenameAccountButton).toHaveAttribute("aria-disabled", "true");
  await expect(saveRenameAccountButton).toHaveAttribute("aria-label", "保存重命名账号，名称重复");
  await expect(saveRenameAccountButton).toContainText("名称重复");
  await expect(operationNotice(page)).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "重命名账号名称", exact: true })).toHaveValue("主账号");
  await page.getByRole("textbox", { name: "重命名账号名称", exact: true }).fill("临时备用");
  await page.getByRole("button", { name: "取消重命名账号" }).click();
  await expect(operationNotice(page)).toContainText("账号重命名已取消");
  await expect(operationNotice(page)).toContainText("临时账号 已保留，已丢弃“临时备用”重命名草稿；只放弃本次重命名草稿，账号名称、库存、图纸、当前账号和账号搜索结果均未改变。");
  await expect(page.getByRole("textbox", { name: "重命名账号名称", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("临时账号 切换账号")).toBeVisible();
  await expect(page.getByLabel("主账号 切换账号")).toHaveCount(0);
  await expect(page.evaluate((storageKey: string) => {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
      accounts?: Array<{ name?: string }>;
    };
    return saved.accounts?.map((account) => account.name) ?? [];
  }, STORAGE_KEY)).resolves.toEqual(["主账号", "备用账号", "临时账号", "达标账号"]);

  await page.getByLabel("临时账号 重命名").click();
  await page.getByLabel("关闭操作通知").click();
  await expect(operationNotice(page)).toHaveCount(0);
  await page.getByRole("textbox", { name: "重命名账号名称", exact: true }).fill(" 临时账号 ");
  await expect(saveRenameAccountButton).toHaveAttribute("aria-disabled", "true");
  await expect(saveRenameAccountButton).toHaveAttribute("aria-label", "保存重命名账号，未改名");
  await expect(saveRenameAccountButton).toContainText("未改名");
  await expect(operationNotice(page)).toHaveCount(0);
  await expect(page.getByLabel("正在处理：保存账号")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "重命名账号名称", exact: true })).toHaveValue(" 临时账号 ");
  await page.getByRole("button", { name: "取消重命名账号" }).click();
  await expect(operationNotice(page)).toContainText("账号重命名已取消");
  await expect(page.getByRole("textbox", { name: "重命名账号名称", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("临时账号 切换账号")).toBeVisible();
  await expect(page.evaluate((storageKey: string) => {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
      accounts?: Array<{ name?: string }>;
    };
    return saved.accounts?.map((account) => account.name) ?? [];
  }, STORAGE_KEY)).resolves.toEqual(["主账号", "备用账号", "临时账号", "达标账号"]);

  await accountSearchInput.fill("备用");
  await page.getByLabel("备用账号 重命名").click();
  await page.getByRole("textbox", { name: "重命名账号名称", exact: true }).fill("旅行备用");
  const beforeAccountRenameFailure = await snapshotActiveAccountData(page);
  await page.evaluate((storageKey: string) => {
    const originalSetItem = Storage.prototype.setItem;
    let failNextStateSave = true;
    (window as typeof window & { __restoreBeadCountSetItem?: () => void }).__restoreBeadCountSetItem = () => {
      Storage.prototype.setItem = originalSetItem;
    };
    Storage.prototype.setItem = function setItemWithOneFailure(key: string, value: string) {
      if (failNextStateSave && key === storageKey) {
        failNextStateSave = false;
        throw new Error("模拟账号保存失败");
      }
      return originalSetItem.call(this, key, value);
    };
  }, STORAGE_KEY);
  await saveRenameAccountButton.click();
  await expect(operationNotice(page)).toContainText("保存账号");
  await expect(operationNotice(page)).toContainText("模拟账号保存失败");
  await expect(page.getByLabel("正在处理：保存账号")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "重命名账号名称", exact: true })).toHaveValue("旅行备用");
  await expect(page.getByRole("textbox", { name: "重命名账号名称", exact: true })).toBeEditable();
  const renameAccountClearButton = getRenameAccountNameClearButton(page);
  await expect(renameAccountClearButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(renameAccountClearButton).toContainText("清空");
  await expect(saveRenameAccountButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("旅行备用 切换账号")).toHaveCount(0);
  await expect(page.evaluate((storageKey: string) => {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
      accounts?: Array<{ name?: string }>;
    };
    return saved.accounts?.map((account) => account.name) ?? [];
  }, STORAGE_KEY)).resolves.toEqual(["主账号", "备用账号", "临时账号", "达标账号"]);
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeAccountRenameFailure);
  await page.evaluate(() => {
    (window as typeof window & { __restoreBeadCountSetItem?: () => void }).__restoreBeadCountSetItem?.();
    delete (window as typeof window & { __restoreBeadCountSetItem?: () => void }).__restoreBeadCountSetItem;
  });
  await renameAccountClearButton.click();
  await expect(operationNotice(page)).toContainText("重命名账号名称已清空");
  await expect(operationNotice(page)).toContainText("已清空待重命名账号名称，已丢弃“旅行备用”草稿；只清空重命名输入，账号列表、账号搜索结果、当前账号库存和库存输入草稿均未改变。");
  await expect(page.getByRole("textbox", { name: "重命名账号名称", exact: true })).toHaveValue("");
  await expect(renameAccountClearButton).toHaveAttribute("aria-disabled", "true");
  await expect(renameAccountClearButton).toContainText("无内容");
  await expect(saveRenameAccountButton).toHaveAttribute("aria-disabled", "true");
  await expect(saveRenameAccountButton).toHaveAttribute("aria-label", "保存重命名账号，待名称");
  await expect(saveRenameAccountButton).toContainText("待名称");
  await expect(accountSearchInput).toHaveValue("备用");
  await expect(page.getByLabel("当前账号搜索摘要")).toContainText("当前搜索：备用 · 1 / 4 个账号");
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeAccountRenameFailure);
  await page.getByText("库存", { exact: true }).click();
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 5\nF3 C03 4");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await page.getByText("账号", { exact: true }).click();
  await accountSearchInput.fill("");
  await page.getByRole("textbox", { name: "重命名账号名称", exact: true }).fill("旅行备用");
  await expect(renameAccountClearButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(renameAccountClearButton).toContainText("清空");
  await expect(saveRenameAccountButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(saveRenameAccountButton).toHaveAttribute("aria-label", "保存重命名账号");
  await expect(saveRenameAccountButton).toContainText("保存");
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "450"));
  await saveRenameAccountButton.click();
  await expect(page.getByLabel("正在处理：检查账号")).toBeVisible();
  const checkingSaveRenameAccountButton = page.getByLabel(/^保存重命名账号/);
  await expect(checkingSaveRenameAccountButton).toHaveAttribute("aria-disabled", "true");
  await expect(checkingSaveRenameAccountButton).toHaveAttribute("aria-label", "保存重命名账号，检查中");
  await expect(checkingSaveRenameAccountButton).toContainText("检查中");
  await expect(operationNotice(page)).toContainText("账号重命名已开始");
  await expect(operationNotice(page)).toContainText("备用账号 将保存为 旅行备用，只会修改账号名称；不会切换当前账号、修改库存、图纸或账号搜索结果");
  await expect(operationNotice(page)).toContainText("正在保存账号数据，保存完成前不要重复操作，完成或失败都会提示。");
  await expect(page.getByLabel("正在处理：保存账号")).toBeVisible();
  const busySaveRenameAccountButton = page.getByLabel(/^保存重命名账号/);
  await expect(busySaveRenameAccountButton).toHaveAttribute("aria-disabled", "true");
  await expect(busySaveRenameAccountButton).toHaveAttribute("aria-label", "保存重命名账号，保存中");
  await expect(busySaveRenameAccountButton).toContainText("保存中");
  await expect(page.getByLabel("临时账号 重命名，保存中")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("临时账号 重命名，保存中")).toContainText("保存中");
  await expect(page.getByLabel("临时账号 删除，保存中")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("临时账号 删除，保存中")).toContainText("保存中");
  const busyRenameCancelButton = page.getByLabel(/^取消重命名账号/);
  await expect(busyRenameCancelButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyRenameCancelButton).toHaveAttribute("aria-label", "取消重命名账号，处理中");
  await expect(busyRenameCancelButton).toContainText("取消");
  await expect(renameAccountClearButton).toHaveAttribute("aria-disabled", "true");
  await expect(renameAccountClearButton).toHaveAttribute("aria-label", "清空重命名账号名称，处理中");
  await expect(renameAccountClearButton).toContainText("清空");
  await expect(page.getByRole("textbox", { name: "重命名账号名称", exact: true })).not.toBeEditable();
  await expect(operationNotice(page)).toContainText("账号已重命名");
  await expect(operationNotice(page)).toContainText("备用账号 → 旅行备用；仅账号名称已更新，库存、图纸、当前账号和账号搜索结果均未改变。");
  await expect(page.getByLabel("正在处理：保存账号")).toHaveCount(0);
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));
  await expect(page.getByLabel("旅行备用 切换账号")).toBeVisible();
  await expect(page.getByText("备用账号", { exact: true })).toHaveCount(0);

  await page.getByLabel("旅行备用 删除").click();
  await expect(operationNotice(page)).toContainText("账号删除待确认");
  await expect(operationNotice(page)).toContainText("旅行备用 已进入删除确认，将删除 1 色库存、7 个拼豆、0 张图纸和 0 个图纸用量。确认前不会删除账号、切换账号或修改库存、图纸、账号数据。");
  await expect(page.getByLabel("删除账号确认对话框")).toBeVisible();
  await expect(page.getByText("确认删除「旅行备用」？该账号的库存和图纸记录会一并删除。")).toBeVisible();
  await expect(page.getByText("将删除 1 色库存、7 个拼豆、0 张图纸和 0 个图纸用量。 当前账号仍为 主账号。")).toBeVisible();
  await page.getByLabel("取消删除账号").click();
  await expect(page.getByLabel("删除账号确认对话框")).toHaveCount(0);
  await expect(operationNotice(page)).toContainText("账号删除已取消");
  await expect(operationNotice(page)).toContainText("旅行备用 已保留，已关闭删除确认；没有删除账号、切换账号或修改库存、图纸、账号数据。");
  await expect(page.getByLabel("旅行备用 切换账号")).toBeVisible();
  await page.getByLabel("旅行备用 删除").click();
  await expect(page.getByLabel("删除账号确认对话框")).toBeVisible();
  const beforeAccountDeleteFailure = await snapshotActiveAccountData(page);
  await page.evaluate((storageKey: string) => {
    const originalSetItem = Storage.prototype.setItem;
    let failNextStateSave = true;
    (window as typeof window & { __restoreBeadCountSetItem?: () => void }).__restoreBeadCountSetItem = () => {
      Storage.prototype.setItem = originalSetItem;
    };
    Storage.prototype.setItem = function setItemWithOneFailure(key: string, value: string) {
      if (failNextStateSave && key === storageKey) {
        failNextStateSave = false;
        throw new Error("模拟账号删除失败");
      }
      return originalSetItem.call(this, key, value);
    };
  }, STORAGE_KEY);
  await page.getByLabel("确认删除账号").click();
  await expect(operationNotice(page)).toContainText("保存账号");
  await expect(operationNotice(page)).toContainText("模拟账号删除失败");
  await expect(page.getByLabel("正在处理：保存账号")).toHaveCount(0);
  await expect(page.getByLabel("删除账号确认对话框")).toBeVisible();
  await expect(page.getByText("确认删除「旅行备用」？该账号的库存和图纸记录会一并删除。")).toBeVisible();
  await expect(page.getByText("将删除 1 色库存、7 个拼豆、0 张图纸和 0 个图纸用量。 当前账号仍为 主账号。")).toBeVisible();
  await expect(page.getByLabel("确认删除账号")).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("取消删除账号")).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("旅行备用 切换账号")).toBeVisible();
  await expect(page.evaluate((storageKey: string) => {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
      accounts?: Array<{ name?: string }>;
    };
    return saved.accounts?.map((account) => account.name) ?? [];
  }, STORAGE_KEY)).resolves.toEqual(["主账号", "旅行备用", "临时账号", "达标账号"]);
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeAccountDeleteFailure);
  await page.evaluate(() => {
    (window as typeof window & { __restoreBeadCountSetItem?: () => void }).__restoreBeadCountSetItem?.();
    delete (window as typeof window & { __restoreBeadCountSetItem?: () => void }).__restoreBeadCountSetItem;
  });
  await page.getByLabel("取消删除账号").click();
  await expect(page.getByLabel("删除账号确认对话框")).toHaveCount(0);
  await expect(operationNotice(page)).toContainText("账号删除已取消");
  await expect(operationNotice(page)).toContainText("旅行备用 已保留，已关闭删除确认；没有删除账号、切换账号或修改库存、图纸、账号数据。");
  await expect(page.getByLabel("旅行备用 切换账号")).toBeVisible();
  await page.getByLabel("旅行备用 删除").click();
  await expect(page.getByLabel("删除账号确认对话框")).toBeVisible();
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "450"));
  await page.getByLabel("确认删除账号").click();
  await expect(page.getByLabel("正在处理：整理删除")).toBeVisible();
  const organizingAccountDeleteConfirmButton = page.getByLabel(/^确认删除账号/);
  await expect(organizingAccountDeleteConfirmButton).toHaveAttribute("aria-disabled", "true");
  await expect(organizingAccountDeleteConfirmButton).toHaveAttribute("aria-label", "确认删除账号，整理中");
  await expect(organizingAccountDeleteConfirmButton).toContainText("整理中");
  await expect(operationNotice(page)).toContainText("账号删除已开始");
  await expect(operationNotice(page)).toContainText("旅行备用 将被删除，将删除 1 色库存、7 个拼豆、0 张图纸和 0 个图纸用量。");
  await expect(operationNotice(page)).toContainText("正在保存账号数据，保存完成前不要重复操作，完成或失败都会提示。");
  await expect(page.getByLabel("正在处理：保存账号")).toBeVisible();
  const busyAccountDeleteConfirmButton = page.getByLabel(/^确认删除账号/);
  await expect(busyAccountDeleteConfirmButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyAccountDeleteConfirmButton).toHaveAttribute("aria-label", "确认删除账号，保存中");
  await expect(busyAccountDeleteConfirmButton).toContainText("保存中");
  const busyAccountDeleteCancelButton = page.getByLabel(/^取消删除账号/);
  await expect(busyAccountDeleteCancelButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyAccountDeleteCancelButton).toHaveAttribute("aria-label", "取消删除账号，处理中");
  await expect(busyAccountDeleteCancelButton).toContainText("取消");
  await expect(operationNotice(page)).toContainText("账号已删除");
  await expect(operationNotice(page)).toContainText("旅行备用 · 已删除 1 色库存、7 个拼豆、0 张图纸和 0 个图纸用量。");
  await expect(page.getByLabel("正在处理：保存账号")).toHaveCount(0);
  await expect(page.getByLabel("旅行备用 切换账号")).toHaveCount(0);
  await expect(page.getByText("主账号 · 2 色 · 180 个")).toBeVisible();
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-save-delay-ms"));

  await page.getByLabel("达标账号 删除").click();
  await expect(page.getByText("确认删除「达标账号」？该账号的库存和图纸记录会一并删除。")).toBeVisible();
  await expect(page.getByText("将删除 1 色库存、10 个拼豆、0 张图纸和 0 个图纸用量。 当前账号仍为 主账号。")).toBeVisible();
  await page.getByLabel("确认删除账号").click();
  await expect(operationNotice(page)).toContainText("账号已删除");
  await expect(operationNotice(page)).toContainText("达标账号 · 已删除 1 色库存、10 个拼豆、0 张图纸和 0 个图纸用量。");
  await expect(page.getByLabel("达标账号 切换账号")).toHaveCount(0);

  await page.getByLabel("主账号 删除").click();
  await expect(page.getByText("确认删除「主账号」？该账号的库存和图纸记录会一并删除。")).toBeVisible();
  await expect(page.getByText("将删除 2 色库存、180 个拼豆、1 张图纸和 20 个图纸用量。 删除后会切换到 临时账号。")).toBeVisible();
  await page.getByLabel("确认删除账号").click();
  await expect(operationNotice(page)).toContainText("账号已删除");
  await expect(operationNotice(page)).toContainText("主账号 · 已删除 2 色库存、180 个拼豆、1 张图纸和 20 个图纸用量。");
  await expect(operationNotice(page)).toContainText("已切换到 临时账号。");
  await expect(page.getByText("临时账号 · 2 色 · 11 个")).toBeVisible();
  await expect(page.getByLabel("主账号 当前账号，重新选择")).toHaveCount(0);

  await expect(page.getByLabel("临时账号 删除，需保留")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("临时账号 删除，需保留")).toContainText("需保留");
  await expect(page.getByText("至少保留一个账号，当前账号不能删除。")).toBeVisible();
  await page.getByText("库存", { exact: true }).click();
  await expect(page.getByText("C5", { exact: true })).toBeVisible();
  await expect(page.getByText("F3", { exact: true })).toBeVisible();

  await page.screenshot({
    path: path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-account-management.png`),
    fullPage: true,
  });

  writeFileSync(
    path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-account-management-report.json`),
    `${JSON.stringify({
      project: testInfo.project.name,
      checked: [
        "account rename opens inline edit controls",
        "account list shows inventory totals before account management",
        "account list shows pattern bead totals before account management",
        "account list shows pattern readiness totals before account management",
        "account list shows deducted pattern totals before account management",
        "account management controls expose inventory and pattern summaries to assistive technology",
        "account list shows low-stock replenishment needs before account management",
        "account list shows target-reached low-stock accounts without zero replenishment copy",
        "active account card low-stock fill returns to inventory batch input",
        "active account card low-stock fill explains global busy state",
        "account search narrows list by account name",
        "account search narrows list by inventory color",
        "account search narrows list by pattern name",
        "account search result cards show matched pattern color codes when a color search hits pattern usage",
        "account search scope hint explains searchable account inventory and pattern fields",
        "account search result cards show the matched account, inventory, or pattern source",
        "account search empty state is explicit",
        "account search empty state suggests clearing or changing keywords",
        "account search can be cleared",
        "account search clear notice confirms only search is cleared",
        "account search clear keeps account list current account inventory and new account name draft unchanged",
        "account search restore notice confirms only search is restored",
        "account search restore keeps account list current account inventory and new account name draft unchanged",
        "blank account creation keeps create action disabled with a reason label",
        "duplicate account creation shows failure notice and preserves account list",
        "duplicate account creation notice keeps pending name draft and unchanged data",
        "correcting new account name clears the stale duplicate-name notice",
        "new account name clear notice confirms only the pending name is cleared",
        "new account name clear keeps account search results current account inventory and inventory drafts unchanged",
        "duplicate account rename shows failure notice and preserves account name",
        "duplicate account rename notice keeps rename draft and unchanged data",
        "correcting account rename input clears the stale duplicate-name notice",
        "unchanged account rename exits edit mode without saving",
        "renamed account appears in account list and old name is removed",
        "account rename save failure keeps editable name and restores account list",
        "account rename save failure preserves active account data snapshot",
        "account rename save button recovers after save failure",
        "account rename succeeds after save failure retry",
        "account rename name input can be cleared after save failure",
        "blank account rename keeps save action disabled with a reason label",
        "account rename clear notice confirms only the pending name is cleared",
        "account rename clear keeps account search results current account inventory and inventory drafts unchanged",
        "account rename inline controls expose explicit cancel and save labels",
        "account rename start notice confirms save is required before account data changes",
        "account rename save start notice explains name-only persistence before completion",
        "account rename cancel closes inline editor without renaming the account",
        "account rename cancel notice confirms retained account data",
        "account rename cancel notice reports discarded pending name",
        "account rename shows busy state while local persistence is pending",
        "account rename save button is disabled while local persistence is pending",
        "account rename card action label explains save busy state",
        "account rename cancel button is disabled while local persistence is pending",
        "account rename name input is disabled during account rename save",
        "account rename clear button is disabled while local persistence is pending",
        "account rename clear button explains save busy state",
        "account search input is disabled during account save",
        "account search controls explain global busy state during account save",
        "account main card label explains global busy state during account save",
        "non-active account delete uses in-app confirmation",
        "account delete confirmation summarizes inventory and pattern impact",
        "account delete start notice summarizes deletion impact before confirmation",
        "account delete save start notice repeats deletion impact before completion",
        "account delete cancel closes confirmation without deleting the account",
        "account delete cancel notice confirms retained account data",
        "account delete save failure keeps confirmation open and restores account list",
        "account delete save failure preserves active account data snapshot",
        "account delete controls recover after save failure",
        "account delete cancel works after save failure",
        "account delete succeeds after save failure retry",
        "account delete confirmation dialog exposes a stable label",
        "account delete shows busy state while local persistence is pending",
        "account delete confirm button is disabled while local persistence is pending",
        "account delete card action label explains save busy state",
        "account delete confirm button explains save busy state",
        "account delete cancel button is disabled while local persistence is pending",
        "account delete cancel explains save busy state",
        "active account delete switches to a remaining account",
        "active account delete notice names the next active account",
        "deleted account inventory is no longer visible",
        "last remaining account delete button is disabled",
        "last remaining account delete explains why it is disabled and labels the retained account",
        "account rename completion summarizes old and new names",
        "account delete completion summarizes removed account impact",
        "visible completion notices after account rename and delete",
      ],
      dialogMessages,
    }, null, 2)}\n`,
  );
});

test("Excel inventory import merges deltas from the web file picker", async ({ page }, testInfo) => {
  await seedPageState(page, emptyState);
  const dialogMessages: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogMessages.push(`${dialog.message()}`);
    await dialog.accept();
  });

  await page.goto("/");
  await expect(page.getByText("拼豆库存", { exact: true })).toBeVisible();
  const excelFormatHint = page.getByLabel("Excel导入格式说明");
  await expect(excelFormatHint).toContainText("Excel 列：mard / coco / 数量");
  await expect(excelFormatHint).toContainText("正数增加库存，负数扣减库存");
  await expect(page.getByText("Excel 增删记录只会应用到当前账号 默认账号 的库存；不会影响其它账号或图纸记录。")).toBeVisible();
  await batchCodesInput(page).fill("F2 C02\nB2 F08\nC5 H07");
  await batchDeltaInput(page).fill("10");
  await page.getByLabel("应用批量库存").click();
  await expect(page.getByText("默认账号 · 3 色 · 30 个")).toBeVisible();

  const beforeExcelImportFailure = await snapshotActiveAccountData(page);
  await failNextStateSave(page, "模拟 Excel 导入保存失败");
  const failedImportChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "导入 Excel 库存增删记录到默认账号" }).click();
  await (await failedImportChooserPromise).setFiles(WEB_IMPORT_EXCEL_PATH);
  await expect(operationNotice(page)).toContainText("保存 Excel");
  await expect(operationNotice(page)).toContainText("模拟 Excel 导入保存失败");
  await expect(operationNotice(page)).toContainText("已停止本次库存更新，当前页面草稿已保留");
  await expect(operationNotice(page)).toContainText("保存失败会回滚本次库存变化，库存、图纸、账号列表和当前账号保持原状，可修正后重试");
  await expect(operationNotice(page)).not.toContainText("已处理 3 种拼豆");
  await expect(page.getByLabel("正在处理：保存库存")).toHaveCount(0);
  await expect(page.getByText("默认账号 · 3 色 · 30 个")).toBeVisible();
  await page.getByPlaceholder("mard").nth(1).fill("F2");
  await expect(page.getByText("F2 / C02")).toBeVisible();
  await expect(page.getByText("10", { exact: true }).first()).toBeVisible();
  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("C5");
  await expect(page.getByText("C5 / H07")).toBeVisible();
  await expect(page.getByText("10", { exact: true }).first()).toBeVisible();
  await expect(page.evaluate((storageKey: string) => {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
      activeAccountId?: string;
      dataByAccount?: Record<string, { inventory?: Array<{ mard?: string; count?: number }> }>;
    };
    const inventory = saved.dataByAccount?.[saved.activeAccountId as string]?.inventory ?? [];
    return inventory
      .map((item) => ({ mard: item.mard, count: item.count }))
      .sort((left, right) => String(left.mard).localeCompare(String(right.mard)));
  }, STORAGE_KEY)).resolves.toEqual([
    { mard: "B2", count: 10 },
    { mard: "C5", count: 10 },
    { mard: "F2", count: 10 },
  ]);
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeExcelImportFailure);
  await restoreStateSave(page);
  await expect(page.getByRole("button", { name: "导入 Excel 库存增删记录到默认账号" })).not.toHaveAttribute("aria-disabled", "true");

  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "导入 Excel 库存增删记录到默认账号" }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles(WEB_IMPORT_EXCEL_PATH);

  await expect(operationNotice(page)).toContainText("Excel 已导入");
  await expect(operationNotice(page)).toContainText("已处理 3 种拼豆，库存总数 30 → 43（+13）。只更新当前账号库存；不会修改图纸、账号列表或切换当前账号。");
  await expect(page.getByText("默认账号 · 3 色 · 43 个")).toBeVisible();
  await page.getByPlaceholder("mard").nth(1).fill("F2");
  await expect(page.getByText("F2 / C02")).toBeVisible();
  await expect(page.getByText("21", { exact: true }).first()).toBeVisible();
  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("C5");
  await expect(page.getByText("C5 / H07")).toBeVisible();
  await expect(page.getByText("8", { exact: true }).first()).toBeVisible();

  const missingAmountFileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "导入 Excel 库存增删记录到默认账号" }).click();
  await (await missingAmountFileChooserPromise).setFiles(WEB_MISSING_AMOUNT_EXCEL_PATH);
  await expect(operationNotice(page)).toContainText("Excel 已导入");
  await expect(operationNotice(page)).toContainText("已处理 1 种拼豆，库存总数 43 → 49（+6）。只更新当前账号库存；不会修改图纸、账号列表或切换当前账号。");
  await expect(page.getByText("默认账号 · 3 色 · 49 个")).toBeVisible();
  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("F2");
  await expect(page.getByText("F2 / C02")).toBeVisible();
  await expect(page.getByText("21", { exact: true }).first()).toBeVisible();
  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("B2");
  await expect(page.getByText("B2 / F08")).toBeVisible();
  await expect(page.getByText("20", { exact: true }).first()).toBeVisible();

  const beforeEmptyExcelImport = await snapshotActiveAccountData(page);
  const invalidFileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "导入 Excel 库存增删记录到默认账号" }).click();
  await (await invalidFileChooserPromise).setFiles(WEB_EMPTY_EXCEL_PATH);
  await expect(operationNotice(page)).toContainText("没有可导入的记录");
  await expect(operationNotice(page)).toContainText("请填写 MARD 或 COCO，并填写非 0 整数数量。");
  await expect(page.getByText("默认账号 · 3 色 · 49 个")).toBeVisible();
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeEmptyExcelImport);

  await page.screenshot({
    path: path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-excel-import.png`),
    fullPage: true,
  });

  writeFileSync(
    path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-excel-import-report.json`),
    `${JSON.stringify({
      project: testInfo.project.name,
      checked: [
        "web file picker opens from the Excel import button",
        "Excel import button exposes an explicit inventory-delta action label",
        "Excel import format hint explains required columns and signed quantities",
        "Excel import target hint explains active-account inventory isolation",
        "xlsx fixture imports three inventory deltas",
        "positive imported deltas merge into existing inventory",
        "negative imported delta decrements existing inventory",
        "Excel rows missing zero or fractional quantities are ignored without creating no-op records",
        "visible completion notice after Excel import",
        "Excel import save failure restores inventory and clears busy state",
        "Excel import save failure preserves active account inventory snapshot",
        "Excel import save failure preserves active account data snapshot",
        "Excel import button recovers after save failure",
        "Excel import succeeds after save failure retry",
        "empty Excel import shows actionable failure notice and preserves inventory",
        "empty Excel import preserves active account inventory snapshot",
        "empty Excel import preserves active account data snapshot",
      ],
      dialogMessages,
      excelFixture: path.relative(process.cwd(), WEB_IMPORT_EXCEL_PATH),
      missingAmountExcelFixture: path.relative(process.cwd(), WEB_MISSING_AMOUNT_EXCEL_PATH),
      emptyExcelFixture: path.relative(process.cwd(), WEB_EMPTY_EXCEL_PATH),
    }, null, 2)}\n`,
  );
});

test("pattern image import recognizes a local file from the web picker", async ({ page }, testInfo) => {
  await seedPageState(page, emptyState);
  const dialogMessages: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogMessages.push(`${dialog.message()}`);
    await dialog.accept();
  });

  await page.goto("/");
  await page.getByText("图纸", { exact: true }).click();
  const patternNameInput = page.getByPlaceholder("图纸名称");
  const patternNameClearButton = getPatternNameClearButton(page);
  await expect(page.getByText("可留空，导入后默认使用图片文件名。")).toBeVisible();
  const patternImportFlowHint = page.getByLabel("图纸导入流程说明");
  await expect(patternImportFlowHint).toContainText("选择图片后会先加入图纸列表并显示识别中");
  await expect(patternImportFlowHint).toContainText("会优先读取色号用量栏");
  await expect(patternImportFlowHint).toContainText("无法可信读取时按格取色统计");
  await expect(patternImportFlowHint).toContainText("完成或失败都会提示");
  await expect(page.getByText("图纸会新增到当前账号 默认账号；识别只统计用量，不会立即扣减库存或影响其它账号。")).toBeVisible();
  await expect(page.getByText("图纸导入到默认账号")).toBeVisible();
  await expect(patternNameClearButton).toHaveAttribute("aria-disabled", "true");
  await expect(patternNameClearButton).toContainText("无内容");
  await patternNameInput.fill("临时图纸名称");
  await page.getByText("库存", { exact: true }).click();
  await page.getByPlaceholder("mard").first().fill("F2");
  await page.getByPlaceholder("数量，负数为删").fill("6");
  await page.getByRole("textbox", { name: "查询 MARD 色号", exact: true }).fill("B2");
  await batchCodesInput(page).fill("C5 H07 3");
  await batchDeltaInput(page).fill("");
  await page.getByText("图纸", { exact: true }).click();
  await expect(patternNameClearButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(patternNameClearButton).toContainText("清空");
  await patternNameClearButton.click();
  await expect(operationNotice(page)).toContainText("图纸名称已清空");
  await expect(operationNotice(page)).toContainText("已清空待导入图纸名称，已丢弃“临时图纸名称”草稿；只清空待导入图纸名称，图纸列表、图纸搜索筛选、库存和库存输入草稿均未改变。");
  await expect(patternNameInput).toHaveValue("");
  await page.getByText("库存", { exact: true }).click();
  await expect(page.getByPlaceholder("mard").first()).toHaveValue("F2");
  await expect(page.getByPlaceholder("coco").first()).toHaveValue("C02");
  await expect(page.getByPlaceholder("数量，负数为删")).toHaveValue("6");
  await expect(page.getByRole("textbox", { name: "查询 MARD 色号", exact: true })).toHaveValue("B2");
  await expect(page.getByRole("textbox", { name: "查询 COCO 色号", exact: true })).toHaveValue("F08");
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 3");
  await page.getByText("图纸", { exact: true }).click();
  await expect(patternNameClearButton).toHaveAttribute("aria-disabled", "true");
  await expect(patternNameClearButton).toContainText("无内容");

  await patternNameInput.fill("Web 导入图纸");
  const beforePatternSaveFailure = await snapshotActiveAccountData(page);
  await failNextStateSave(page, "模拟图纸导入保存失败");
  const failedImportChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "选择图纸图片并识别到默认账号" }).click();
  await (await failedImportChooserPromise).setFiles(GENERATED_LEGEND_PATTERN_PATH);
  await expect(operationNotice(page)).toContainText("图纸识别失败");
  await expect(operationNotice(page)).toContainText("模拟图纸导入保存失败");
  await expect(operationNotice(page)).toContainText("未扣减库存、未切换账号或修改其他图纸");
  await expect(operationNotice(page)).toContainText("如果图纸已加入列表，会保留为识别失败并可重新识别或删除");
  await expect(page.getByLabel("正在处理：选择图纸")).toHaveCount(0);
  await expect(patternNameInput).toHaveValue("Web 导入图纸");
  await expect(patternNameInput).toBeEditable();
  await expect(page.getByRole("button", { name: "选择图纸图片并识别到默认账号" })).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("Web 导入图纸")).toHaveCount(0);
  await expect(page.getByText("模拟图纸导入保存失败")).toHaveCount(2);
  await expect(page.evaluate((storageKey: string) => {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
      activeAccountId?: string;
      dataByAccount?: Record<string, { patterns?: Array<{ name?: string; recognitionStatus?: string }> }>;
    };
    return saved.dataByAccount?.[saved.activeAccountId as string]?.patterns ?? [];
  }, STORAGE_KEY)).resolves.toEqual([]);
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforePatternSaveFailure);
  await restoreStateSave(page);

  await patternNameInput.fill("半失败图纸");
  await failNthStateSave(page, 2, "模拟识别失败状态保存失败");
  const failedStatusSaveChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "选择图纸图片并识别到默认账号" }).click();
  await (await failedStatusSaveChooserPromise).setFiles(GENERATED_INCOMPLETE_LEGEND_PATTERN_PATH);
  await expect(operationNotice(page)).toContainText("图纸识别失败");
  await expect(operationNotice(page)).toContainText("图纸色号栏识别不完整");
  await expect(operationNotice(page)).toContainText("已把当前页面中的图纸标记为识别失败，可重新识别或删除");
  await expect(operationNotice(page)).toContainText("失败状态暂未保存到本地存档：模拟识别失败状态保存失败");
  await expect(page.getByText("半失败图纸", { exact: true })).toBeVisible();
  await expect(page.getByText("识别失败 · 0 色 · 未扣减")).toBeVisible();
  await expect(page.getByText("半失败图纸 识别失败。图纸色号栏识别不完整")).toBeVisible();
  await expect(page.getByLabel("半失败图纸 正在识别色号用量")).toHaveCount(0);
  await expect(patternActionButton(page, "半失败图纸", "重新识别")).toContainText("重识别");
  await expect(page.evaluate((storageKey: string) => {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
      activeAccountId?: string;
      dataByAccount?: Record<string, { patterns?: Array<{ name?: string; recognitionStatus?: string }> }>;
    };
    return saved.dataByAccount?.[saved.activeAccountId as string]?.patterns
      ?.find((pattern) => pattern.name === "半失败图纸")?.recognitionStatus;
  }, STORAGE_KEY)).resolves.toBe("recognizing");
  await restoreStateSave(page);
  await page.reload();
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("半失败图纸", { exact: true })).toBeVisible();
  await expect(page.getByText("识别失败 · 0 色 · 未扣减")).toBeVisible();
  await expect(page.getByText("上次识别未完成，已标记为识别失败，可重新识别或删除。")).toBeVisible();
  await expect(page.evaluate((storageKey: string) => {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
      activeAccountId?: string;
      dataByAccount?: Record<string, { patterns?: Array<{ name?: string; recognitionStatus?: string; recognition?: { note?: string } }> }>;
    };
    return saved.dataByAccount?.[saved.activeAccountId as string]?.patterns
      ?.find((pattern) => pattern.name === "半失败图纸");
  }, STORAGE_KEY)).resolves.toMatchObject({
    recognitionStatus: "failed",
    recognition: { note: "上次识别未完成，已标记为识别失败，可重新识别或删除。" },
  });

  await patternNameInput.fill("Web 导入图纸");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-file-stage-delay-ms", "3000"));
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "3000"));
  await page.getByRole("button", { name: "选择图纸图片并识别到默认账号" }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles(GENERATED_LEGEND_PATTERN_PATH);

  await expect(page.getByLabel("正在处理：保存识别结果")).toBeVisible();
  await expect(page.getByText("Web 导入图纸", { exact: true })).toBeVisible();
  await expect(page.getByText("识别成功 · 色号栏 · 5 色 · 未扣减")).toBeVisible();
  await expect(operationNotice(page)).toContainText("Web 导入图纸 识别成功");
  await expect(operationNotice(page)).toContainText("识别方式：色号栏");
  await expect(operationNotice(page)).toContainText("可信度：高可信");
  await expect(operationNotice(page)).toContainText("识别到 5 种颜色、32 个图纸用量");
  await expect(operationNotice(page)).toContainText("仅保存图纸识别结果，不会扣减库存、切换账号或修改其他图纸。");
  await page.getByLabel("Web 导入图纸 明细").click();
  await expect(page.getByText("已优先读取图纸色号用量栏；未使用豆子颜色估算。")).toBeVisible();
  await expect(page.getByText("M F2 / C C02", { exact: true })).toBeVisible();
  await expect(page.getByText("12", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("M H7 / C B09", { exact: true })).toBeVisible();

  await page.getByLabel("关闭图纸明细").click();
  const patternSearchInput = textInputByLabel(page, "搜索图纸或色号");
  const patternFilterSummary = page.getByLabel("当前图纸筛选摘要");
  await patternSearchInput.fill("Web 导入图纸");
  await page.getByRole("button", { name: "显示识别异常图纸" }).click();
  await expect(patternSearchInput).toHaveValue("Web 导入图纸");
  await expect(patternFilterSummary).toContainText("当前筛选：识别异常 · 搜索：Web 导入图纸 · 0 张 · 总用量 0 个");
  await patternNameInput.fill("坏图纸");
  const invalidFileChooserPromise = page.waitForEvent("filechooser");
  const beforeInvalidPatternImport = await snapshotActiveAccountData(page);
  await page.getByRole("button", { name: "选择图纸图片并识别到默认账号" }).click();
  await (await invalidFileChooserPromise).setFiles(WEB_INVALID_PATTERN_PATH);
  await expect(operationNotice(page)).toContainText("图纸识别失败");
  await expect(operationNotice(page)).toContainText("图片加载失败");
  await expect(operationNotice(page)).toContainText("未扣减库存、未切换账号或修改其他图纸");
  await expect(operationNotice(page)).toContainText("如果图纸已加入列表，会保留为识别失败并可重新识别或删除");
  await expect(page.getByText("图片加载失败")).toHaveCount(2);
  await expect(page.getByLabel("正在处理：识别图纸")).toHaveCount(0);
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeInvalidPatternImport);
  await expect(page.getByRole("button", { name: "选择图纸图片并识别到默认账号" })).not.toHaveAttribute("aria-disabled", "true");
  await expect(patternNameClearButton).not.toHaveAttribute("aria-disabled", "true");
  await patternNameClearButton.click();
  await expect(operationNotice(page)).toContainText("图纸名称已清空");
  await expect(operationNotice(page)).toContainText("已清空待导入图纸名称，已丢弃“坏图纸”草稿；只清空待导入图纸名称，图纸列表、图纸搜索筛选、库存和库存输入草稿均未改变。");
  await expect(patternNameInput).toHaveValue("");
  await expect(patternSearchInput).toHaveValue("Web 导入图纸");
  await expect(patternFilterSummary).toContainText("当前筛选：识别异常 · 搜索：Web 导入图纸 · 0 张 · 总用量 0 个");
  await expect(page.getByText("图片加载失败")).toHaveCount(0);
  await getPatternResetButton(page).first().click();
  await expect(patternSearchInput).toHaveValue("");
  await expect(patternFilterSummary).toContainText("当前筛选：全部 · 2 张 · 总用量 32 个");
  await patternNameInput.fill("重试图纸");
  await expect(page.getByText("图片加载失败")).toHaveCount(0);
  const retryFileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "选择图纸图片并识别到默认账号" }).click();
  await (await retryFileChooserPromise).setFiles([]);
  await expect(operationNotice(page)).toContainText("图纸导入未执行；没有新增图纸、识别图片或扣减库存");
  await expect(operationNotice(page)).toContainText("图纸名称草稿和搜索筛选已保留，可重新选择图片");
  await expect(page.getByText("图片加载失败")).toHaveCount(0);
  await expect(page.getByText("坏图纸")).toHaveCount(0);
  const validRetryFileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "选择图纸图片并识别到默认账号" }).click();
  await (await validRetryFileChooserPromise).setFiles(GENERATED_LEGEND_PATTERN_PATH);
  await expect(page.getByText("重试图纸")).toBeVisible();
  await expect(page.getByLabel("重试图纸 明细")).toBeVisible();
  await expect(operationNotice(page)).toContainText("重试图纸 识别成功");
  await expect(operationNotice(page)).toContainText("识别方式：色号栏");
  await expect(operationNotice(page)).toContainText("可信度：高可信");
  await expect(operationNotice(page)).toContainText("识别到 5 种颜色、32 个图纸用量");
  await expect(page.getByText("图片加载失败")).toHaveCount(0);
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-file-stage-delay-ms"));
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));

  await page.screenshot({
    path: path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-pattern-import.png`),
    fullPage: true,
  });

  writeFileSync(
    path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-pattern-import-report.json`),
    `${JSON.stringify({
      project: testInfo.project.name,
      checked: [
        "web file picker opens from the pattern import button",
        "pattern import button exposes an explicit image-recognition action label",
        "pattern name hint explains blank names use the image file name",
        "pattern import flow hint explains background recognition and completion feedback",
        "pattern import target hint explains active-account pattern isolation",
        "pattern name input can be cleared before import",
        "pattern name clear notice confirms cleared pending name and preserved pattern search filters",
        "pattern name clear keeps pattern search filters and inventory drafts unchanged",
        "generated JPEG pattern imports into pattern management",
        "browser base64 recognition completes through the UI",
        "legend-usage recognition note states the labeled color table took priority over grid-color estimation",
        "recognized bead counts are visible in pattern detail",
        "visible completion notice after pattern image import",
        "pattern import completion notice shows recognition method",
        "pattern import completion notice shows recognition confidence",
        "pattern import completion notice summarizes recognized color and bead totals",
        "pattern import shows a save-recognition-result busy phase before completion",
        "pattern import save failure preserves name and leaves no pattern record",
        "pattern import save failure preserves active account data snapshot",
        "pattern import button recovers after save failure",
        "pattern import succeeds after save failure retry",
        "pattern import recognition failure keeps the in-page pattern retryable when failure-state save fails",
        "persisted interrupted pattern recognition is recovered as failed on reload",
        "invalid pattern image shows failure notice and clears busy state",
        "invalid pattern image preserves active account data snapshot",
        "invalid pattern image import button recovers after failure",
        "pattern import retry clears stale failure panel",
        "pattern name clear also clears stale failure panel",
        "pattern name clear stale failure path keeps inventory drafts unchanged",
        "cancelled retry after failed pattern import leaves no failed pattern record",
        "invalid pattern image import succeeds after failure retry",
      ],
      dialogMessages,
      invalidPatternFixture: path.relative(process.cwd(), WEB_INVALID_PATTERN_PATH),
    }, null, 2)}\n`,
  );
});

test("real downloaded WebP pattern imports through the web picker", async ({ page }, testInfo) => {
  await seedPageState(page, emptyState);
  const dialogMessages: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogMessages.push(`${dialog.message()}`);
    await dialog.accept();
  });

  await page.goto("/");
  await page.getByText("图纸", { exact: true }).click();
  const fixtureResults: Array<{
    id: string;
    patternName: string;
    recognizedColorCount: number;
    recognizedBeadTotal: number;
    sourceFixture: {
      name: string;
      sourcePage: string;
      sourceImage: string;
      expectedSummaryFromSourcePage: RealWebpPatternMetadata["expectedSummaryFromSourcePage"];
      localImage: string;
    };
  }> = [];

  for (const fixture of realWebpPatternFixtures) {
    await page.getByPlaceholder("图纸名称").fill(fixture.patternName);
    const fileChooserPromise = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: /^选择图纸图片并识别到/ }).click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles(fixture.localImagePath);

    await expect(page.getByText(fixture.patternName, { exact: true })).toBeVisible();
    const realPatternStatus = page.getByText(new RegExp(`${escapeRegexText(fixture.patternName)}[\\s\\S]*识别成功 · 按格取色 · \\d+ 色 · 未扣减`));
    await expect(realPatternStatus).toBeVisible({ timeout: 30000 });
    await expect(operationNotice(page)).toContainText(`${fixture.patternName} 识别成功`);
    const importedPatternSnapshot = (await snapshotActiveAccountData(page)).patterns.find(
      (pattern) => pattern.name === fixture.patternName,
    );
    const recognizedColorCount = importedPatternSnapshot?.beadCount ?? 0;
    expect(recognizedColorCount).toBeGreaterThan(0);
    expect(recognizedColorCount).toBeLessThanOrEqual(fixture.metadata.expectedSummaryFromSourcePage.colorCount);
    const recognizedBeadTotal = importedPatternSnapshot?.beadTotal ?? 0;
    expect(recognizedBeadTotal).toBeGreaterThan(0);
    expect(recognizedBeadTotal).toBeLessThanOrEqual(fixture.metadata.expectedSummaryFromSourcePage.totalBeads);
    await expect(operationNotice(page)).toContainText("识别方式：按格取色");
    await expect(operationNotice(page)).toContainText("可信度：中可信");
    await expect(operationNotice(page)).toContainText(`识别到 ${recognizedColorCount} 种颜色、${recognizedBeadTotal} 个图纸用量`);
    await expect(operationNotice(page)).toContainText("仅保存图纸识别结果，不会扣减库存、切换账号或修改其他图纸。");
    await patternActionButton(page, fixture.patternName, "明细").click();
    await expect(page.getByLabel("图纸明细内容").getByText("识别成功 · 按格取色 · 未扣减")).toBeVisible();
    const realPatternDetailSummaryText = (await page.getByLabel("图纸明细用量摘要").textContent()) ?? "";
    expect(Number(realPatternDetailSummaryText.match(/(\d+) 色 \/ (\d+) 个/)?.[2] ?? 0)).toBe(recognizedBeadTotal);
    await expect(operationNotice(page)).toContainText("图纸明细已打开");
    await expect(operationNotice(page)).toContainText(
      `${fixture.patternName} 已进入明细查看，识别可信度：按格取色 · 中可信，共 ${recognizedColorCount} 色 / ${recognizedBeadTotal} 个，当前缺 ${recognizedColorCount} 色 / ${recognizedBeadTotal} 个；没有修改图纸、库存、账号数据或页面草稿。`,
    );
    await expect(page.getByText(`${fixture.patternName} 识别成功。未读取到可信色号用量栏，已按图纸主体豆子格颜色统计。`)).toBeVisible();
    if (fixture.expectedDetailRowText) {
      await expect(page.getByText(fixture.expectedDetailRowText)).toBeVisible();
    }

    const screenshotName =
      fixture.id === "pixelbeads-cute-cat"
        ? `${testInfo.project.name}-real-pattern-import.png`
        : `${testInfo.project.name}-real-pattern-import-${fixture.id}.png`;
    await page.screenshot({
      path: path.join(UI_ARTIFACT_DIR, screenshotName),
      fullPage: true,
    });
    await page.getByLabel("关闭图纸明细").click();
    fixtureResults.push({
      id: fixture.id,
      patternName: fixture.patternName,
      recognizedColorCount,
      recognizedBeadTotal,
      sourceFixture: {
        name: fixture.metadata.name,
        sourcePage: fixture.metadata.sourcePage,
        sourceImage: fixture.metadata.sourceImage,
        expectedSummaryFromSourcePage: fixture.metadata.expectedSummaryFromSourcePage,
        localImage: path.relative(process.cwd(), fixture.localImagePath),
      },
    });
  }

  writeFileSync(
    path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-real-pattern-import-report.json`),
    `${JSON.stringify({
      project: testInfo.project.name,
      checked: [
        "real downloaded WebP pattern opens from the web file picker",
        "real WebP import uses the explicit pattern image recognition action",
        "browser image conversion feeds WebP content into recognition",
        "fallback grid-color recognition completes when no trusted labeled color table is found",
        "real WebP recognized color count is recorded without exceeding source-page color count",
        "real WebP detail header shows grid-color method and persisted total bead count",
        "grid-color recognition note states no trusted labeled color table was used",
        "recognized H7 black bead row is visible in pattern detail",
        "visible completion notice after real WebP pattern import",
        "real WebP import completion notice shows recognition method",
        "real WebP import completion notice shows recognition confidence",
        "real WebP import completion notice summarizes recognized color and bead totals",
        "second downloaded WebP fixture imports through the same browser picker flow",
      ],
      fixtureResults,
      dialogMessages,
    }, null, 2)}\n`,
  );
});

test("pattern recognition can be rerun without deleting the pattern", async ({ page }, testInfo) => {
  await seedPageState(page, patternRerunState);
  const dialogMessages: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogMessages.push(`${dialog.message()}`);
    await dialog.accept();
  });

  await page.goto("/");
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("库存充足图纸")).toBeVisible();
  await expect(page.getByText("识别成功 · 色号栏 · 2 色 · 未扣减")).toBeVisible();
  const rerunRecognitionButton = patternActionButton(page, "库存充足图纸", "重新识别");
  await expect(rerunRecognitionButton).not.toHaveAttribute("aria-disabled", "true");
  const beforePatternRerunFailure = await snapshotActiveAccountData(page);
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-file-stage-delay-ms", "3000"));
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "3000"));
  await failNextStateSave(page, "模拟图纸重新识别保存失败");
  await rerunRecognitionButton.click();
  await expect(page.getByLabel("库存充足图纸 正在识别色号用量")).toBeVisible();
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforePatternRerunFailure);
  await expect(operationNotice(page)).toContainText("图纸重新识别失败");
  await expect(operationNotice(page)).toContainText("模拟图纸重新识别保存失败");
  await expect(operationNotice(page)).toContainText("已保留「库存充足图纸」原有识别结果和库存数量，可检查图片后再次点重识别。");
  await expect(page.getByLabel("正在处理：识别图纸")).toHaveCount(0);
  await expect(page.getByLabel("库存充足图纸 正在识别色号用量")).toHaveCount(0);
  await expect(page.getByText("识别成功 · 色号栏 · 2 色 · 未扣减")).toBeVisible();
  await expect(rerunRecognitionButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforePatternRerunFailure);
  await restoreStateSave(page);
  await rerunRecognitionButton.click();
  await expect(page.getByLabel("正在处理：识别图纸")).toBeVisible();
  await expect(page.getByLabel("库存充足图纸 正在识别色号用量")).toBeVisible();
  await expect(page.getByText("正在识别色号用量，完成或失败都会提示。")).toBeVisible();
  await expect(operationNotice(page)).toContainText("图纸重新识别已开始");
  await expect(operationNotice(page)).toContainText("库存充足图纸 已开始后台识别");
  await expect(operationNotice(page)).toContainText("会优先读取色号用量栏，无法可信读取时按格取色统计");
  await expect(operationNotice(page)).toContainText("识别只统计 图纸账号 的图纸用量，不会扣减库存；完成或失败都会提示。");
  const recognizingRerunRecognitionButton = patternActionButton(page, "库存充足图纸", "重新识别");
  await expect(recognizingRerunRecognitionButton).toHaveAttribute("aria-disabled", "true");
  await expect(recognizingRerunRecognitionButton).toHaveAttribute("aria-label", "库存充足图纸 重新识别，识别中");
  await expect(recognizingRerunRecognitionButton).toContainText("识别中");
  await expect(patternActionButton(page, "库存充足图纸", "明细")).toHaveAttribute("aria-label", "库存充足图纸 明细，处理中");
  await expect(patternActionButton(page, "库存充足图纸", "扣减")).toHaveAttribute("aria-label", "库存充足图纸 扣减，处理中");
  await expect(patternActionButton(page, "库存充足图纸", "导出")).toHaveAttribute("aria-label", "库存充足图纸 导出，处理中");
  const savingRerunRecognitionButton = patternActionButton(page, "库存充足图纸", "重新识别");
  await expect(savingRerunRecognitionButton).toHaveAttribute("aria-disabled", "true");
  await expect(savingRerunRecognitionButton).toHaveAttribute("aria-label", "库存充足图纸 重新识别，保存中");
  await expect(savingRerunRecognitionButton).toContainText("保存中");
  await expect(page.getByLabel("正在处理：保存识别结果")).toBeVisible();
  await expect(operationNotice(page)).toContainText("库存充足图纸 重新识别成功");
  await expect(operationNotice(page)).toContainText("识别方式：色号栏");
  await expect(operationNotice(page)).toContainText("可信度：高可信");
  await expect(operationNotice(page)).toContainText("识别到 5 种颜色、32 个图纸用量");
  await expect(operationNotice(page)).toContainText("仅替换当前图纸识别结果，不会扣减库存、切换账号或修改其他图纸。");
  await expect(page.getByText("识别成功 · 色号栏 · 5 色 · 未扣减")).toBeVisible();
  await patternActionButton(page, "库存充足图纸", "明细").click();
  await expect(page.getByLabel("图纸明细对话框")).toBeVisible();
  await expect(page.getByText("库存充足图纸 重新识别成功。已优先读取图纸色号用量栏；未使用豆子颜色估算。")).toBeVisible();
  await expect(page.getByText("M F4 / C C06")).toBeVisible();
  await page.getByLabel("关闭图纸明细").click();

  await page.evaluate(() => window.localStorage.setItem("bead-count/test-save-delay-ms", "450"));
  await patternActionButton(page, "库存充足图纸", "扣减").click();
  await page.getByRole("button", { name: "确认扣减图纸库存" }).click();
  await expect(page.getByLabel("正在处理：保存图纸")).toBeVisible();
  await expect(page.getByLabel("正在处理：保存图纸")).toHaveCount(0);
  await expect(page.getByText("识别成功 · 色号栏 · 5 色 · 已扣减")).toBeVisible();
  await expect(rerunRecognitionButton).toHaveAttribute("aria-disabled", "true");
  await expect(rerunRecognitionButton).toHaveAttribute("aria-label", "库存充足图纸 重新识别，已扣减");
  await expect(rerunRecognitionButton).toContainText("已扣减");
  await rerunRecognitionButton.click({ force: true });
  await expect(operationNotice(page)).not.toContainText("重新识别成功");
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-file-stage-delay-ms"));
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-save-delay-ms"));

  await page.screenshot({
    path: path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-pattern-rerun.png`),
    fullPage: true,
  });

  writeFileSync(
    path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-pattern-rerun-report.json`),
    `${JSON.stringify({
      project: testInfo.project.name,
      checked: [
        "available pattern exposes a re-recognition action",
        "pattern re-recognition reuses the saved image without opening the file picker",
        "pattern re-recognition keeps the transient recognizing state out of saved data",
        "pattern re-recognition save failure restores previous recognition result",
        "pattern re-recognition failure notice explains original result and inventory are preserved",
        "pattern re-recognition button recovers after save failure",
        "pattern re-recognition succeeds after save failure retry",
        "pattern re-recognition shows busy progress and an in-list recognition progress row",
        "pattern re-recognition shows a save-recognition-result busy phase before completion",
        "pattern re-recognition start notice explains background recognition, account scope, and no inventory deduction",
        "recognizing pattern action buttons explain pending recognition",
        "pattern re-recognition completion notice summarizes recognized color count",
        "pattern re-recognition completion notice shows recognition method",
        "pattern re-recognition completion notice shows recognition confidence",
        "pattern re-recognition completion notice summarizes recognized bead total",
        "pattern re-recognition updates the method label, bead count, and detail note",
        "pattern re-recognition keeps the pattern available for normal deduct",
        "deducted pattern disables re-recognition until rollback and labels it as already deducted",
      ],
      dialogMessages,
    }, null, 2)}\n`,
  );
});

test("failed pattern recognition can recover through re-recognition", async ({ page }, testInfo) => {
  await seedPageState(page, failedPatternRecoveryState);
  const dialogMessages: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogMessages.push(`${dialog.message()}`);
    await dialog.accept();
  });

  await page.goto("/");
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("待恢复失败图纸", { exact: true })).toBeVisible();
  await expect(page.getByText("识别失败 · 0 色 · 未扣减")).toBeVisible();
  await expect(page.getByText("待恢复失败图纸 识别失败。图片加载失败，请重新识别。")).toBeVisible();
  await expect(page.getByText("识别失败，可重新识别或删除；明细、扣减和导出需识别成功后使用。", { exact: true })).toBeVisible();
  await expect(patternActionButton(page, "待恢复失败图纸", "明细")).toHaveAttribute("aria-label", "待恢复失败图纸 明细，待识别");
  await expect(patternActionButton(page, "待恢复失败图纸", "明细")).toContainText("待识别");
  await expect(patternActionButton(page, "待恢复失败图纸", "扣减")).toHaveAttribute("aria-label", "待恢复失败图纸 扣减，待识别");
  await expect(patternActionButton(page, "待恢复失败图纸", "扣减")).toContainText("待识别");
  await expect(patternActionButton(page, "待恢复失败图纸", "重新识别")).toContainText("重识别");
  await page.getByRole("button", { name: "显示识别异常图纸" }).click();
  await expect(page.getByLabel("当前图纸筛选摘要")).toContainText("当前筛选：识别异常 · 1 张 · 总用量 0 个");

  await page.evaluate(() => window.localStorage.setItem("bead-count/test-file-stage-delay-ms", "450"));
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "450"));
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-save-delay-ms", "450"));
  await patternActionButton(page, "待恢复失败图纸", "重新识别").click();
  await expect(page.getByLabel("正在处理：识别图纸")).toBeVisible();
  await expect(page.getByLabel("待恢复失败图纸 正在识别色号用量")).toBeVisible();
  await expect(operationNotice(page)).toContainText("图纸重新识别已开始");
  await expect(operationNotice(page)).toContainText("待恢复失败图纸 已开始后台识别");
  await expect(operationNotice(page)).toContainText("识别只统计 失败图纸账号 的图纸用量，不会扣减库存；完成或失败都会提示。");
  await expect(patternActionButton(page, "待恢复失败图纸", "明细")).toHaveAttribute("aria-label", "待恢复失败图纸 明细，处理中");
  await expect(patternActionButton(page, "待恢复失败图纸", "明细")).toContainText("待识别");
  await expect(patternActionButton(page, "待恢复失败图纸", "扣减")).toHaveAttribute("aria-label", "待恢复失败图纸 扣减，处理中");
  await expect(patternActionButton(page, "待恢复失败图纸", "扣减")).toContainText("处理中");
  await expect(page.getByLabel("正在处理：保存识别结果")).toBeVisible();
  await expect(operationNotice(page)).toContainText("待恢复失败图纸 重新识别成功");
  await expect(operationNotice(page)).toContainText("识别方式：色号栏");
  await expect(operationNotice(page)).toContainText("可信度：高可信");
  await expect(operationNotice(page)).toContainText("识别到 5 种颜色、32 个图纸用量");
  await expect(operationNotice(page)).toContainText("仅替换当前图纸识别结果，不会扣减库存、切换账号或修改其他图纸。");
  await expect(page.getByLabel("当前图纸筛选摘要")).toContainText("当前筛选：识别异常 · 0 张 · 总用量 0 个");
  await page.getByRole("button", { name: "显示全部图纸" }).click();
  await expect(page.getByText("识别成功 · 色号栏 · 5 色 · 未扣减")).toBeVisible();
  await expect(page.getByText("待恢复失败图纸 识别失败。图片加载失败，请重新识别。")).toHaveCount(0);
  await expect(patternActionButton(page, "待恢复失败图纸", "明细")).toHaveAttribute("aria-label", "待恢复失败图纸 明细");
  await expect(patternActionButton(page, "待恢复失败图纸", "明细")).toContainText("明细");
  await expect(patternActionButton(page, "待恢复失败图纸", "扣减")).toHaveAttribute("aria-label", "待恢复失败图纸 扣减");
  await expect(patternActionButton(page, "待恢复失败图纸", "扣减")).toContainText("扣减");
  await expect(snapshotActiveAccountData(page)).resolves.toMatchObject({
    activeAccountName: "失败图纸账号",
    patterns: [
      {
        name: "待恢复失败图纸",
        status: "available",
        beadTotal: 32,
      },
    ],
  });
  await patternActionButton(page, "待恢复失败图纸", "明细").click();
  await expect(page.getByLabel("图纸明细对话框")).toBeVisible();
  await expect(page.getByText("待恢复失败图纸 重新识别成功。已优先读取图纸色号用量栏；未使用豆子颜色估算。")).toBeVisible();
  await page.getByLabel("关闭图纸明细").click();
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-file-stage-delay-ms"));
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-save-delay-ms"));

  await page.screenshot({
    path: path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-failed-pattern-rerun.png`),
    fullPage: true,
  });

  writeFileSync(
    path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-failed-pattern-rerun-report.json`),
    `${JSON.stringify({
      project: testInfo.project.name,
      checked: [
        "failed pattern shows the recognition failure reason in the pattern card",
        "failed pattern card explains recovery actions and unavailable usage actions",
        "failed pattern appears in the recognition anomaly filter",
        "failed pattern keeps detail and deduct disabled before recovery",
        "failed pattern exposes a re-recognition recovery action",
        "failed pattern re-recognition shows busy progress and an in-list recognition progress row",
        "failed pattern re-recognition shows a save-recognition-result busy phase before completion",
        "failed pattern re-recognition start notice explains account-scoped background recognition",
        "failed pattern recovery completion notice shows recognition method",
        "failed pattern recovery completion notice shows recognition confidence",
        "failed pattern recovery completion notice summarizes recognized color and bead totals",
        "failed pattern recovery removes the pattern from the recognition anomaly filter",
        "failed pattern recovery clears the stale failure reason",
        "failed pattern recovery re-enables detail and deduct actions",
        "failed pattern recovery persists the recognized bead total",
        "failed pattern recovery detail note states the successful recognition method",
      ],
      dialogMessages,
    }, null, 2)}\n`,
  );
});

test("full backup import merges inventory and patterns into the active web account", async ({ page }, testInfo) => {
  await seedPageState(page, seededState);
  const dialogMessages: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogMessages.push(`${dialog.message()}`);
    await dialog.accept();
  });

  await page.goto("/");
  await page.getByText("账号", { exact: true }).click();
  await page.getByText("备用账号", { exact: true }).click();
  await expect(page.getByText("备用账号 · 1 色 · 7 个")).toBeVisible();

  await page.getByText("数据", { exact: true }).click();
  const backupTransferHint = page.getByLabel("完整备份导入目标提示");
  await expect(backupTransferHint).toContainText("导入目标：备用账号");
  await expect(backupTransferHint).toContainText("其他账号不会被覆盖");
  await expect(backupTransferHint).toContainText("同色库存按数量累加");
  const backupExportUsageHint = page.getByLabel("导出文件用途说明");
  await expect(backupExportUsageHint).toContainText("库存 Excel 只导出 备用账号 的库存，适合补货核对");
  await expect(backupExportUsageHint).toContainText("完整备份包含该账号库存、图纸记录和图片，用于换机或迁移");
  const backupImportFileHint = page.getByLabel("完整备份导入文件说明");
  await expect(backupImportFileHint).toContainText("导入前建议先导出当前账号完整备份，方便回退");
  await expect(backupImportFileHint).toContainText("请选择本应用导出的备份 ZIP");
  await expect(backupImportFileHint).toContainText("库存 Excel 增删记录请从库存页导入");
  const backupImportSafetyHint = page.getByLabel("完整备份导入前核对");
  await expect(backupImportSafetyHint).toContainText("当前账号已有 1 色 / 7 个 库存和 0 张 / 0 个 图纸用量");
  await expect(backupImportSafetyHint).toContainText("导入前先导出完整备份");
  await expect(backupImportSafetyHint).toContainText("之后可用备份文件回退");
  await expect(page.getByText("导入完成或失败都会提示；成功时会显示本次导入和合并后的色数、拼豆、图纸、图纸用量，方便和备份前导出的文件核对。")).toBeVisible();
  const beforeBackupImportFailure = await snapshotActiveAccountData(page);
  await failNextStateSave(page, "模拟备份导入保存失败");
  const failedBackupChooserPromise = page.waitForEvent("filechooser");
  const backupImportButton = page.getByRole("button", { name: "导入完整数据备份到备用账号" });
  await backupImportButton.click();
  await (await failedBackupChooserPromise).setFiles(WEB_IMPORT_BACKUP_PATH);
  await expect(operationNotice(page)).toContainText("保存数据");
  await expect(operationNotice(page)).toContainText("模拟备份导入保存失败");
  await expect(operationNotice(page)).toContainText("已停止本次备份导入");
  await expect(operationNotice(page)).toContainText("保存失败会回滚本次合并，当前账号库存、图纸、账号列表和页面草稿保持原状");
  await expect(page.getByLabel("正在处理：保存数据")).toHaveCount(0);
  await expect(page.getByText("备用账号 · 1 色 · 7 个")).toBeVisible();
  await page.getByText("库存", { exact: true }).click();
  await page.getByPlaceholder("mard").nth(1).fill("H7");
  await expect(page.getByText("H7 / B09")).toBeVisible();
  await expect(page.getByText("7", { exact: true }).first()).toBeVisible();
  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("F2");
  await expect(page.getByText("F2 / C02")).toBeVisible();
  await expect(page.getByText("0", { exact: true }).first()).toBeVisible();
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("备份导入图纸")).toHaveCount(0);
  await expect(page.evaluate((storageKey: string) => {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
      accounts?: Array<{ id?: string; name?: string }>;
      dataByAccount?: Record<string, { inventory?: Array<{ mard?: string; count?: number }>; patterns?: Array<{ name?: string }> }>;
    };
    const backupAccountId = saved.accounts?.find((account) => account.name === "备用账号")?.id;
    const data = backupAccountId ? saved.dataByAccount?.[backupAccountId] : undefined;
    return {
      inventory: data?.inventory?.map((item) => ({ mard: item.mard, count: item.count })),
      patterns: data?.patterns?.map((item) => item.name) ?? [],
    };
  }, STORAGE_KEY)).resolves.toEqual({ inventory: [{ mard: "H7", count: 7 }], patterns: [] });
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeBackupImportFailure);
  await restoreStateSave(page);
  await page.getByText("库存", { exact: true }).click();
  await getQueryClearButton(page).click();
  await expect(page.getByText("请选择或输入 MARD/COCO 色号")).toBeVisible();

  await page.getByText("数据", { exact: true }).click();
  await expect(backupImportButton).not.toHaveAttribute("aria-disabled", "true");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await backupImportButton.click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles(WEB_IMPORT_BACKUP_PATH);

  await expect(operationNotice(page)).toContainText("数据已导入");
  await expect(operationNotice(page)).toContainText("导入 2 色、20 个拼豆、1 张图纸、7 个图纸用量。");
  await expect(operationNotice(page)).toContainText("已合并到 备用账号，当前账号共 3 色、27 个拼豆、1 张图纸、7 个图纸用量。");
  await expect(page.getByText("备用账号 · 3 色 · 27 个")).toBeVisible();
  await page.getByText("库存", { exact: true }).click();
  await expect(page.getByText("H7", { exact: true })).toBeVisible();
  await expect(page.getByText("F2", { exact: true })).toBeVisible();
  await expect(page.getByText("B2", { exact: true })).toBeVisible();

  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("备份导入图纸")).toBeVisible();
  await expect(page.getByText("识别成功 · 按格取色 · 2 色 · 未扣减")).toBeVisible();
  await page.getByLabel("备份导入图纸 明细").click();
  await expect(page.getByText("备份导入测试图纸。")).toBeVisible();
  await expect(page.getByText("M F2 / C C02")).toBeVisible();
  await page.getByLabel("备份导入图纸 打开全屏").click();
  const restoredBackupZoomModal = page.getByLabel("全屏图纸对话框", { exact: true });
  await expect(restoredBackupZoomModal).toBeVisible();
  await expect(restoredBackupZoomModal.getByText("备份导入图纸")).toBeVisible();
  await expect(
    restoredBackupZoomModal.getByRole("img", { name: "备份导入图纸 全屏图纸图片" }).last(),
  ).toBeVisible();
  await page.getByLabel("关闭全屏图纸").click();
  await expect(page.getByLabel("全屏图纸对话框", { exact: true })).toHaveCount(0);
  await expect(operationNotice(page)).toContainText("全屏图纸已关闭");
  await expect(operationNotice(page)).toContainText("备份导入图纸 仅关闭全屏查看，没有修改图纸、库存、账号数据或页面草稿。");
  await expect(snapshotActiveAccountData(page)).resolves.toMatchObject({
    patterns: expect.arrayContaining([
      expect.objectContaining({
        name: "备份导入图纸",
        imageUri: expect.stringMatching(/^data:image\/jpeg;base64,/),
      }),
    ]),
  });
  await page.getByLabel("关闭图纸明细").click();
  await expect(page.getByLabel("图纸明细对话框")).toHaveCount(0);
  await page.screenshot({
    path: path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-backup-import.png`),
    fullPage: true,
  });
  await page.getByRole("button", { name: "显示识别异常图纸" }).click();
  await expect(page.getByLabel("图纸空结果提示")).toContainText("当前账号 备用账号 在“识别异常”筛选下没有图纸。");
  await expect(page.getByLabel("图纸空结果提示")).toContainText("可点“恢复全部”切回全部图纸，或先选择图片导入新的图纸；不会修改图纸、库存、账号数据或页面草稿。");
  await page.getByRole("button", { name: "显示全部图纸" }).click();

  await page.getByText("数据", { exact: true }).click();
  const missingPatternImageChooserPromise = page.waitForEvent("filechooser");
  await backupImportButton.click();
  await (await missingPatternImageChooserPromise).setFiles(WEB_MISSING_PATTERN_IMAGE_BACKUP_PATH);
  await expect(operationNotice(page)).toContainText("数据已导入");
  await expect(operationNotice(page)).toContainText("导入 1 色、6 个拼豆、1 张图纸、6 个图纸用量。");
  await expect(operationNotice(page)).toContainText("已合并到 备用账号，当前账号共 4 色、33 个拼豆、2 张图纸、13 个图纸用量。");
  await expect(operationNotice(page)).toContainText("1 张图纸图片未恢复，可重新导入图片。");
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("缺图备份图纸")).toBeVisible();
  await expect(page.getByText("图纸图片未恢复，仍可查看用量和扣减库存。", { exact: true })).toBeVisible();
  await expect(patternActionButton(page, "缺图备份图纸", "放大")).toHaveAttribute("aria-disabled", "true");
  await expect(patternActionButton(page, "缺图备份图纸", "放大")).toHaveAttribute("aria-label", "缺图备份图纸 放大，无图片");
  await expect(patternActionButton(page, "缺图备份图纸", "放大")).toContainText("无图片");
  await expect(patternActionButton(page, "缺图备份图纸", "重新识别")).toHaveAttribute("aria-disabled", "true");
  await expect(patternActionButton(page, "缺图备份图纸", "重新识别")).toHaveAttribute("aria-label", "缺图备份图纸 重新识别，无图片");
  await expect(patternActionButton(page, "缺图备份图纸", "重新识别")).toContainText("无图片");
  await patternActionButton(page, "缺图备份图纸", "明细").click();
  await expect(page.getByText("缺图备份导入测试图纸。")).toBeVisible();
  await expect(page.getByText("M C5 / C H07")).toBeVisible();
  await page.getByLabel("关闭图纸明细").click();

  await page.getByText("数据", { exact: true }).click();
  const dirtyBackupChooserPromise = page.waitForEvent("filechooser");
  await backupImportButton.click();
  await (await dirtyBackupChooserPromise).setFiles(WEB_DIRTY_BACKUP_PATH);
  await expect(operationNotice(page)).toContainText("数据已导入");
  await expect(operationNotice(page)).toContainText("导入 1 色、5 个拼豆、1 张图纸、2 个图纸用量。");
  await expect(operationNotice(page)).toContainText("已合并到 备用账号，当前账号共 4 色、38 个拼豆、3 张图纸、15 个图纸用量。");
  await expect(page.getByText("备用账号 · 4 色 · 38 个")).toBeVisible();
  await page.getByText("库存", { exact: true }).click();
  await page.getByPlaceholder("mard").nth(1).fill("F2");
  await expect(page.getByText("F2 / C02")).toBeVisible();
  await expect(page.getByText("17", { exact: true }).first()).toBeVisible();
  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("A5");
  await expect(page.getByText("未找到该色号")).toHaveCount(0);
  await expect(page.getByText("A5 / D03")).toBeVisible();
  await expect(page.getByText("0", { exact: true }).first()).toBeVisible();
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("脏备份图纸")).toBeVisible();
  await expect(page.getByText("清洗后空图纸")).toHaveCount(0);
  await page.getByLabel("脏备份图纸 明细").click();
  await expect(page.getByText("脏备份清洗测试图纸。")).toBeVisible();
  await expect(page.getByText("M F2 / C C02")).toBeVisible();
  await expect(page.getByText("M A5 / C D03")).toHaveCount(0);
  await expect(page.getByText("M C5 / C H07")).toHaveCount(0);
  await page.getByLabel("关闭图纸明细").click();

  await page.getByText("数据", { exact: true }).click();
  const malformedPatternImageMapChooserPromise = page.waitForEvent("filechooser");
  await backupImportButton.click();
  await (await malformedPatternImageMapChooserPromise).setFiles(WEB_MALFORMED_PATTERN_IMAGE_MAP_BACKUP_PATH);
  await expect(operationNotice(page)).toContainText("数据已导入");
  await expect(operationNotice(page)).toContainText("导入 1 色、4 个拼豆、1 张图纸、4 个图纸用量。");
  await expect(operationNotice(page)).toContainText("已合并到 备用账号，当前账号共 4 色、42 个拼豆、4 张图纸、19 个图纸用量。");
  await expect(operationNotice(page)).toContainText("1 张图纸图片未恢复，可重新导入图片。");
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("脏图片映射图纸")).toBeVisible();
  await expect(patternActionButton(page, "脏图片映射图纸", "放大")).toHaveAttribute("aria-disabled", "true");
  await expect(patternActionButton(page, "脏图片映射图纸", "放大")).toContainText("无图片");
  await patternActionButton(page, "脏图片映射图纸", "明细").click();
  await expect(page.getByText("脏图片映射导入测试图纸。")).toBeVisible();
  await expect(page.getByText("M B2 / C F08")).toBeVisible();
  await page.getByLabel("关闭图纸明细").click();

  await page.getByText("账号", { exact: true }).click();
  await page.getByText("主账号", { exact: true }).click();
  await expect(page.getByLabel("当前账号总览")).toContainText("主账号 · 3 色 · 195 个 · 低库存 0 色");
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("优先级测试图纸", { exact: true })).toBeVisible();

  await importInvalidBackupAndExpectUnchangedInventory(
    page,
    WEB_INVALID_BACKUP_PATH,
    "备份文件无法读取，请选择由本应用导出的完整备份 ZIP。",
  );
  await importInvalidBackupAndExpectUnchangedInventory(
    page,
    WEB_CORRUPT_MANIFEST_BACKUP_PATH,
    "备份文件清单无法解析，请重新导出完整备份后再导入。",
  );
  await importInvalidBackupAndExpectUnchangedInventory(
    page,
    WEB_MISSING_MANIFEST_BACKUP_PATH,
    "备份文件缺少 bead-count-backup.json",
  );
  await importInvalidBackupAndExpectUnchangedInventory(page, WEB_INCOMPATIBLE_BACKUP_PATH, "备份文件格式不兼容");
  await importInvalidBackupAndExpectUnchangedInventory(
    page,
    WEB_INCOMPLETE_BACKUP_PATH,
    "备份文件内容不完整，请重新导出完整备份后再导入。",
  );

  writeFileSync(
    path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-backup-import-report.json`),
    `${JSON.stringify({
      project: testInfo.project.name,
      checked: [
        "web file picker opens from the backup import button",
        "backup import button exposes an explicit current-account action label",
        "data screen explains the active backup import target before file selection",
        "data screen explains backup import merge behavior before file selection",
        "data screen explains export file use cases before backup import",
        "data screen explains full backup ZIP versus inventory Excel import files",
        "data screen shows import-before-backup readiness guidance",
        "data screen explains backup import completion totals for verification",
        "backup zip fixture imports into the active account",
        "imported inventory merges with existing active-account inventory",
        "imported pattern and image record appear in pattern management",
        "imported backup pattern image opens in the full-screen viewer after restore",
        "backup import completion summarizes imported inventory and pattern totals",
        "backup import completion names target account and merged totals",
        "backup import save failure restores account data and clears busy state",
        "backup import save failure preserves active account data snapshot",
        "backup import button recovers after save failure",
        "backup import succeeds after save failure retry",
        "backup import with missing pattern image keeps pattern, reports image recovery warning, and labels unavailable image actions",
        "backup import with missing pattern image keeps a persistent card explanation while usage stays available",
        "dirty backup import sanitizes fractional, negative, and unknown inventory rows",
        "dirty backup import filters invalid pattern beads and empty patterns",
        "backup import treats malformed pattern image mappings as missing images",
        "source account remains isolated after importing into the backup account",
        "account switch resets pattern filter to all",
        "visible completion notice after backup import",
        "invalid backup import shows friendly failure notice and preserves account data",
        "corrupt backup manifest shows friendly failure notice and preserves account data",
        "missing backup manifest shows failure notice and preserves account data",
        "incompatible backup manifest shows failure notice and preserves account data",
        "incomplete backup manifest shows failure notice and preserves account data",
        "invalid backup imports preserve active account inventory and patterns",
        "invalid backup imports preserve active account data snapshot",
      ],
      dialogMessages,
      backupFixture: path.relative(process.cwd(), WEB_IMPORT_BACKUP_PATH),
      dirtyBackupFixture: path.relative(process.cwd(), WEB_DIRTY_BACKUP_PATH),
      missingPatternImageBackupFixture: path.relative(process.cwd(), WEB_MISSING_PATTERN_IMAGE_BACKUP_PATH),
      malformedPatternImageMapBackupFixture: path.relative(process.cwd(), WEB_MALFORMED_PATTERN_IMAGE_MAP_BACKUP_PATH),
      invalidBackupFixture: path.relative(process.cwd(), WEB_INVALID_BACKUP_PATH),
      corruptManifestBackupFixture: path.relative(process.cwd(), WEB_CORRUPT_MANIFEST_BACKUP_PATH),
      missingManifestBackupFixture: path.relative(process.cwd(), WEB_MISSING_MANIFEST_BACKUP_PATH),
      incompatibleBackupFixture: path.relative(process.cwd(), WEB_INCOMPATIBLE_BACKUP_PATH),
      incompleteBackupFixture: path.relative(process.cwd(), WEB_INCOMPLETE_BACKUP_PATH),
    }, null, 2)}\n`,
  );
});

test("busy states disable long-action controls before file selection completes", async ({ page }, testInfo) => {
  await seedPageState(page, seededState);
  const dialogMessages: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogMessages.push(`${dialog.message()}`);
    await dialog.accept();
  });

  await page.goto("/");
  const excelImportButton = page.getByRole("button", { name: "导入 Excel 库存增删记录到主账号" });
  await expect(page.getByRole("textbox", { name: "单色 MARD 色号" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "单色 COCO 色号" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "单色增删数量" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "查询 MARD 色号" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "查询 COCO 色号" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "批量增删颜色列表" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "批量同增删数量" })).toBeVisible();

  await page.evaluate(() => window.localStorage.setItem("bead-count/test-save-delay-ms", "600"));
  await page.getByRole("textbox", { name: "单色 MARD 色号" }).fill("H7");
  await page.getByRole("textbox", { name: "单色增删数量" }).fill("4");
  await page.getByLabel("应用单色库存").click();
  await expect(page.getByLabel("正在处理：保存库存")).toBeVisible();
  await expect(page.getByLabel("正在处理：保存库存")).toHaveAttribute("role", "progressbar");
  await expect(page.getByLabel("处理进度指示器")).toBeVisible();
  await expect(page.getByText("主账号 · 其他操作已锁定，完成或失败都会提示；请留在当前页面。")).toBeVisible();
  await expect(page.getByLabel("应用单色库存")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("textbox", { name: "单色 MARD 色号" })).not.toBeEditable();
  await expect(page.getByRole("textbox", { name: "单色增删数量" })).not.toBeEditable();
  await expect(operationNotice(page)).toContainText("库存已更新");
  await expect(page.getByLabel("正在处理：保存库存")).toHaveCount(0);
  await expect(page.getByText("主账号 · 4 色 · 199 个")).toBeVisible();
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-save-delay-ms"));
  await page.getByRole("textbox", { name: "单色 MARD 色号" }).fill("F2");
  await page.getByRole("textbox", { name: "单色增删数量" }).fill("2");
  await page.getByRole("textbox", { name: "查询 MARD 色号" }).fill("F3");
  await textInputByLabel(page, "搜索库存色号").fill("F2");
  const currentInventoryList = page.getByLabel("当前库存列表");
  await page.getByRole("textbox", { name: "低库存补货目标" }).fill("12");
  await batchCodesInput(page).fill("B2 F08 1");
  await batchDeltaInput(page).fill("1");
  await expect(page.getByLabel("应用单色库存")).toContainText("应用");
  await expect(getSingleClearButton(page)).toContainText("清空");
  await expect(page.getByLabel("编辑查询颜色")).toContainText("编辑");
  await expect(page.getByLabel("补齐查询颜色")).toContainText("补齐");
  await expect(page.getByLabel("填入查询颜色图纸缺口到批量输入")).toContainText("补图纸");
  await expect(getQueryClearButton(page)).toContainText("清空");
  await expect(getInventorySearchClearButton(page)).toContainText("清空");
  await expect(getLowStockTargetResetButton(page)).toContainText("重置");
  await expect(page.getByLabel("填入低库存补货到批量输入")).toContainText("补到 12 个");
  await expect(page.getByLabel("应用批量库存")).toContainText("批量应用");
  await expect(getBatchResetButton(page)).toContainText("重置");
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-file-stage-delay-ms", "450"));
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "450"));

  const excelChooserPromise = page.waitForEvent("filechooser");
  await excelImportButton.click();
  await expect(page.getByLabel("正在处理：选择 Excel")).toBeVisible();
  await expect(excelImportButton).toHaveAttribute("aria-disabled", "true");
  await expect(excelImportButton).toHaveAttribute("aria-label", "导入 Excel 库存增删记录到主账号，选择中");
  await expect(excelImportButton).toContainText("选择中");
  await expect(page.getByRole("textbox", { name: "单色 MARD 色号" })).not.toBeEditable();
  await expect(page.getByRole("textbox", { name: "单色 COCO 色号" })).not.toBeEditable();
  await expect(page.getByRole("textbox", { name: "查询 MARD 色号" })).not.toBeEditable();
  await expect(page.getByRole("textbox", { name: "查询 COCO 色号" })).not.toBeEditable();
  await expect(page.getByRole("textbox", { name: "单色增删数量" })).not.toBeEditable();
  await expect(batchCodesInput(page)).not.toBeEditable();
  await expect(batchDeltaInput(page)).not.toBeEditable();
  const busySingleApplyButton = page.getByLabel(/^应用单色库存/);
  await expect(busySingleApplyButton).toHaveAttribute("aria-disabled", "true");
  await expect(busySingleApplyButton).toHaveAttribute("aria-label", "应用单色库存，处理中");
  await expect(busySingleApplyButton).toContainText("处理中");
  await expect(getSingleClearButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(getSingleClearButton(page)).toHaveAttribute("aria-label", "清空单色编辑，处理中");
  await expect(getSingleClearButton(page)).toContainText("清空");
  const busyBatchApplyButton = page.getByLabel(/^应用批量库存/);
  await expect(busyBatchApplyButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyBatchApplyButton).toHaveAttribute("aria-label", "应用批量库存，处理中");
  await expect(busyBatchApplyButton).toContainText("处理中");
  await expect(getQueryClearButton(page)).toHaveAttribute("aria-disabled", "true");
  const busyQueryEditButton = page.getByLabel(/^编辑查询颜色/);
  await expect(busyQueryEditButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyQueryEditButton).toHaveAttribute("aria-label", "编辑查询颜色，处理中");
  await expect(busyQueryEditButton).toContainText("编辑");
  const busyQueryReplenishButton = page.getByLabel(/^补齐查询颜色/);
  await expect(busyQueryReplenishButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyQueryReplenishButton).toHaveAttribute("aria-label", "补齐查询颜色，处理中");
  await expect(busyQueryReplenishButton).toContainText("处理中");
  const busyQueryPatternDemandFillButton = page.getByLabel(/^填入查询颜色图纸缺口到批量输入/);
  await expect(busyQueryPatternDemandFillButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyQueryPatternDemandFillButton).toHaveAttribute("aria-label", "填入查询颜色图纸缺口到批量输入，处理中");
  await expect(busyQueryPatternDemandFillButton).toContainText("处理中");
  await expect(getQueryClearButton(page)).toHaveAttribute("aria-label", "清空查询颜色，处理中");
  await expect(getQueryClearButton(page)).toContainText("清空");
  await expect(getInventorySearchClearButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(getInventorySearchClearButton(page)).toHaveAttribute("aria-label", "清空库存搜索，处理中");
  await expect(getInventorySearchClearButton(page)).toContainText("清空");
  await expect(currentInventoryList.getByRole("button", { name: /M F2 \/ C C02 当前库存/ })).toHaveAttribute("aria-disabled", "true");
  await expect(currentInventoryList.getByRole("button", { name: /M F2 \/ C C02 当前库存/ })).toContainText("处理中");
  await expect(getLowStockTargetResetButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(getLowStockTargetResetButton(page)).toHaveAttribute("aria-label", "重置补货目标，处理中");
  await expect(getLowStockTargetResetButton(page)).toContainText("重置");
  const busyLowStockReplenishmentButton = page.getByLabel(/^填入低库存补货到批量输入/);
  await expect(busyLowStockReplenishmentButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyLowStockReplenishmentButton).toHaveAttribute("aria-label", "填入低库存补货到批量输入，处理中");
  await expect(busyLowStockReplenishmentButton).toContainText("处理中");
  const busyPaletteFillButton = page.getByLabel(/^填入MARD\/COCO 221色到批量输入/);
  await expect(busyPaletteFillButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyPaletteFillButton).toHaveAttribute("aria-label", "填入MARD/COCO 221色到批量输入，处理中");
  await expect(busyPaletteFillButton).toContainText("处理中");
  await expect(getBatchResetButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(getBatchResetButton(page)).toHaveAttribute("aria-label", "重置批量输入，处理中");
  await expect(getBatchResetButton(page)).toContainText("重置");
  await expect(page.getByRole("button", { name: "显示缺货颜色" })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "显示全部库存" })).toContainText("全部 4");
  await expect(page.getByRole("button", { name: "显示缺货颜色" })).toContainText("缺货 0");
  await page.getByRole("button", { name: "显示缺货颜色" }).click({ force: true });
  await expect(page.getByText("当前筛选下没有库存。")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /切换到图纸页/ })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: /切换到图纸页.*处理中/ })).toHaveAttribute("aria-label", /处理中$/);
  await expect(page.getByRole("button", { name: /切换到图纸页/ })).toContainText("可 0/1 · 缺 1");
  await expect(page.getByRole("button", { name: /切换到数据页/ })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: /切换到数据页.*处理中/ })).toHaveAttribute("aria-label", /处理中$/);
  await expect(page.getByRole("button", { name: /切换到数据页/ })).toContainText("4色 · 1图");
  await page.getByRole("button", { name: /切换到图纸页/ }).click({ force: true });
  await expect(page.getByText("单色增删")).toBeVisible();
  await expect(page.getByText("图纸导入到主账号")).toHaveCount(0);
  await (await excelChooserPromise).setFiles(WEB_IMPORT_EXCEL_PATH);
  await expect(page.getByLabel("正在处理：解析 Excel")).toBeVisible();
  await expect(operationNotice(page)).toContainText("Excel 导入已开始");
  await expect(operationNotice(page)).toContainText("主账号 的库存增删记录已开始解析，只会应用到当前账号库存");
  await expect(operationNotice(page)).toContainText("保存前不会修改库存、图纸或账号数据");
  await expect(excelImportButton).toHaveAttribute("aria-disabled", "true");
  await expect(excelImportButton).toHaveAttribute("aria-label", "导入 Excel 库存增删记录到主账号，导入中");
  await expect(excelImportButton).toContainText("导入中");
  await expect(page.getByLabel("正在处理：保存 Excel")).toBeVisible();
  await expect(operationNotice(page)).toContainText("Excel 已导入");

  const excelCancelChooserPromise = page.waitForEvent("filechooser");
  const beforeExcelCancel = await snapshotActiveAccountData(page);
  await excelImportButton.click();
  await expect(page.getByLabel("正在处理：选择 Excel")).toBeVisible();
  await (await excelCancelChooserPromise).setFiles([]);
  await expect(operationNotice(page)).toContainText("已取消选择文件");
  await expect(operationNotice(page)).toContainText("Excel 导入未执行；没有解析或保存增删记录");
  await expect(operationNotice(page)).toContainText("当前账号库存、图纸、账号数据和页面草稿均未改变，可重新选择文件");
  await expect(page.getByLabel("正在处理：选择 Excel")).toHaveCount(0);
  await expect(excelImportButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(excelImportButton).toHaveAttribute("aria-label", "导入 Excel 库存增删记录到主账号");
  await expect(page.getByText("主账号 · 4 色 · 212 个")).toBeVisible();
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeExcelCancel);

  await page.getByText("账号", { exact: true }).click();
  await page.getByLabel("备用账号 重命名").click();
  await expect(accountNameInput(page)).toHaveValue("备用账号");

  await page.getByText("数据", { exact: true }).click();
  const backupImportButton = page.getByRole("button", { name: "导入完整数据备份到主账号" });
  const inventoryExportButton = page.getByRole("button", { name: "导出主账号库存 Excel" });
  const backupExportButton = page.getByRole("button", { name: "导出主账号完整数据备份" });
  const dataLowStockFillButton = page.getByRole("button", { name: "从数据概览填入低库存补货到批量输入" });
  await expect(dataLowStockFillButton).toContainText("填入补货");
  const backupChooserPromise = page.waitForEvent("filechooser");
  await backupImportButton.click();
  await expect(page.getByLabel("正在处理：选择备份")).toBeVisible();
  await expect(backupImportButton).toHaveAttribute("aria-disabled", "true");
  await expect(backupImportButton).toHaveAttribute("aria-label", "导入完整数据备份到主账号，选择中");
  await expect(backupImportButton).toContainText("选择中");
  await expect(inventoryExportButton).toHaveAttribute("aria-disabled", "true");
  await expect(inventoryExportButton).toHaveAttribute("aria-label", "导出主账号库存 Excel，处理中");
  await expect(inventoryExportButton).toContainText("导出主账号库存 Excel");
  await expect(backupExportButton).toHaveAttribute("aria-disabled", "true");
  await expect(backupExportButton).toHaveAttribute("aria-label", "导出主账号完整数据备份，处理中");
  await expect(backupExportButton).toContainText("导出主账号完整备份");
  await expect(dataLowStockFillButton).toHaveAttribute("aria-disabled", "true");
  await expect(dataLowStockFillButton).toHaveAttribute("aria-label", "从数据概览填入低库存补货到批量输入，处理中");
  await expect(dataLowStockFillButton).toContainText("处理中");
  await expect(page.getByRole("button", { name: /切换到图纸页/ })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: /切换到图纸页.*处理中/ })).toHaveAttribute("aria-label", /处理中$/);
  await expect(page.getByRole("button", { name: /切换到图纸页/ })).toContainText("可 0/1 · 缺 1");
  await expect(page.getByRole("button", { name: /切换到数据页/ })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: /切换到数据页.*处理中/ })).toHaveAttribute("aria-label", /处理中$/);
  await expect(page.getByRole("button", { name: /切换到数据页/ })).toContainText("4色 · 1图");
  await expect(page.getByRole("button", { name: /切换到账号页/ })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: /切换到账号页.*处理中/ })).toHaveAttribute("aria-label", /处理中$/);
  await expect(page.getByRole("button", { name: /切换到账号页/ })).toContainText("主账号 · 2个");
  await page.getByRole("button", { name: /切换到图纸页/ }).click({ force: true });
  await expect(page.getByText("导入导出")).toBeVisible();
  await expect(page.getByText("图纸导入到主账号")).toHaveCount(0);
  await (await backupChooserPromise).setFiles(WEB_IMPORT_BACKUP_PATH);
  await expect(page.getByLabel("正在处理：解析备份")).toBeVisible();
  await expect(operationNotice(page)).toContainText("完整备份导入已开始");
  await expect(operationNotice(page)).toContainText("主账号 的完整备份已开始解析，只会合并到当前账号");
  await expect(operationNotice(page)).toContainText("保存前不会修改库存、图纸或账号数据");
  await expect(backupImportButton).toHaveAttribute("aria-disabled", "true");
  await expect(backupImportButton).toHaveAttribute("aria-label", "导入完整数据备份到主账号，导入中");
  await expect(backupImportButton).toContainText("导入中");
  await expect(page.getByLabel("正在处理：整理备份")).toBeVisible();
  await expect(page.getByLabel("正在处理：还原图纸 0/1")).toBeVisible();
  await expect(page.getByLabel("正在处理：还原图纸 1/1")).toBeVisible();
  await expect(page.getByLabel("正在处理：保存数据")).toBeVisible();
  await expect(operationNotice(page)).toContainText("数据已导入");

  await page.getByText("数据", { exact: true }).click();
  const backupCancelChooserPromise = page.waitForEvent("filechooser");
  const beforeBackupCancel = await snapshotActiveAccountData(page);
  await backupImportButton.click();
  await expect(page.getByLabel("正在处理：选择备份")).toBeVisible();
  await (await backupCancelChooserPromise).setFiles([]);
  await expect(operationNotice(page)).toContainText("已取消选择文件");
  await expect(operationNotice(page)).toContainText("完整备份导入未执行；没有合并库存、图纸或账号数据");
  await expect(operationNotice(page)).toContainText("当前账号和页面草稿均未改变，可重新选择备份文件");
  await expect(page.getByLabel("正在处理：选择备份")).toHaveCount(0);
  await expect(backupImportButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(backupImportButton).toHaveAttribute("aria-label", "导入完整数据备份到主账号");
  await expect(page.getByText("主账号 · 4 色 · 232 个")).toBeVisible();
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforeBackupCancel);

  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByRole("textbox", { name: "图纸名称" })).toBeVisible();
  await page.getByRole("textbox", { name: "图纸名称" }).fill("Busy 图纸");
  await textInputByLabel(page, "搜索图纸或色号").fill("图纸");
  await expect(getPatternNameClearButton(page)).toContainText("清空");
  await expect(getPatternSearchClearButton(page)).toContainText("清空");
  const patternImportButton = page.getByRole("button", { name: "选择图纸图片并识别到主账号" });
  const patternChooserPromise = page.waitForEvent("filechooser");
  await patternImportButton.click();
  await expect(page.getByLabel("正在处理：选择图纸")).toBeVisible();
  await expect(operationNotice(page)).toContainText("图纸选择已开始");
  await expect(operationNotice(page)).toContainText("正在为 主账号 选择图纸图片");
  await expect(operationNotice(page)).toContainText("取消选择不会修改库存、图纸或账号数据");
  await expect(page.getByRole("textbox", { name: "图纸名称" })).not.toBeEditable();
  await expect(textInputByLabel(page, "搜索图纸或色号")).not.toBeEditable();
  await expect(getPatternNameClearButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(getPatternNameClearButton(page)).toContainText("清空");
  await expect(getPatternSearchClearButton(page)).toHaveAttribute("aria-disabled", "true");
  await expect(getPatternSearchClearButton(page)).toContainText("清空");
  await expect(patternImportButton).toHaveAttribute("aria-disabled", "true");
  await expect(patternImportButton).toHaveAttribute("aria-label", "选择图纸图片并识别到主账号，选择中");
  await expect(patternImportButton).toContainText("选择中");
  const busyNoticeCloseButton = page.getByLabel(/^关闭操作通知/);
  await expect(busyNoticeCloseButton).toHaveAttribute("aria-label", "关闭操作通知，处理中");
  await expect(busyNoticeCloseButton).toContainText("处理中");
  await busyNoticeCloseButton.click();
  await expect(operationNotice(page)).toContainText("正在处理");
  await expect(operationNotice(page)).toContainText("选择图纸进行中，本次点击不会重复执行，也不会修改当前库存、图纸、账号数据或页面草稿；请等待完成或失败提示。");
  const busyFilteredPatternShortageFillButton = page.getByLabel(/^填入当前筛选图纸合并缺口到批量输入/);
  await expect(busyFilteredPatternShortageFillButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyFilteredPatternShortageFillButton).toHaveAttribute("aria-label", "填入当前筛选图纸合并缺口到批量输入，处理中");
  await expect(busyFilteredPatternShortageFillButton).toContainText("处理中");
  await expect(page.getByRole("button", { name: "显示识别异常图纸" })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "显示全部图纸" })).toContainText("全部 2");
  await expect(page.getByRole("button", { name: "显示识别异常图纸" })).toContainText("识别异常 0");
  await page.getByRole("button", { name: "显示识别异常图纸" }).click({ force: true });
  await expect(page.getByLabel("图纸空结果提示")).toHaveCount(0);
  await (await patternChooserPromise).setFiles(GENERATED_LEGEND_PATTERN_PATH);
  await expect(page.getByLabel("正在处理：准备图纸")).toBeVisible();
  await expect(patternImportButton).toHaveAttribute("aria-disabled", "true");
  await expect(patternImportButton).toHaveAttribute("aria-label", "选择图纸图片并识别到主账号，准备中");
  await expect(patternImportButton).toContainText("准备中");
  await expect(page.getByLabel("正在处理：识别图纸")).toBeVisible();
  await expect(patternImportButton).toHaveAttribute("aria-label", "选择图纸图片并识别到主账号，识别中");
  await expect(patternImportButton).toContainText("识别中");
  await expect(page.getByLabel("Busy 图纸 正在识别色号用量")).toBeVisible();
  await expect(page.getByText("正在识别色号用量，完成或失败都会提示。")).toBeVisible();
  await expect(operationNotice(page)).toContainText("图纸识别已开始");
  await expect(operationNotice(page)).toContainText("Busy 图纸 已开始后台识别");
  await expect(operationNotice(page)).toContainText("识别只统计 主账号 的图纸用量，不会扣减库存；完成或失败都会提示。");
  await expect(page.getByRole("button", { name: "选择图纸图片并识别到主账号，保存中" })).toBeVisible();
  await expect(operationNotice(page)).toContainText("Busy 图纸 识别成功");
  await expect(page.getByText("识别成功 · 色号栏 · 5 色 · 未扣减")).toBeVisible();
  await page.getByRole("textbox", { name: "图纸名称" }).fill("取消图纸");
  const patternCancelChooserPromise = page.waitForEvent("filechooser");
  const beforePatternCancel = await snapshotActiveAccountData(page);
  await patternImportButton.click();
  await expect(page.getByLabel("正在处理：选择图纸")).toBeVisible();
  await (await patternCancelChooserPromise).setFiles([]);
  await expect(operationNotice(page)).toContainText("已取消选择文件");
  await expect(operationNotice(page)).toContainText("图纸导入未执行；没有新增图纸、识别图片或扣减库存");
  await expect(operationNotice(page)).toContainText("图纸名称草稿和搜索筛选已保留，可重新选择图片");
  await expect(page.getByLabel("正在处理：选择图纸")).toHaveCount(0);
  await expect(patternImportButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(patternImportButton).toHaveAttribute("aria-label", "选择图纸图片并识别到主账号");
  await expect(page.getByText("取消图纸")).toHaveCount(0);
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforePatternCancel);
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-file-stage-delay-ms"));
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));

  writeFileSync(
    path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-busy-interactions-report.json`),
    `${JSON.stringify({
      project: testInfo.project.name,
      checked: [
        "Excel import shows busy live region before file selection completes",
        "single inventory save shows busy live region before local persistence completes",
        "busy live region is exposed as a progressbar",
        "busy live region includes a visible progress indicator",
        "busy live region explains completion feedback",
        "busy live region explains failure feedback",
        "busy live region names the active account and asks the user to stay on the current page",
        "single inventory save disables edit controls while local persistence is pending",
        "single inventory code input is disabled during inventory save",
        "single inventory amount input is disabled during inventory save",
        "Excel import button is disabled while the file picker is pending",
        "Excel import button explains selection and import busy phases",
        "Excel import busy state is checked through the explicit inventory-delta action label",
        "inventory edit and query inputs expose explicit purpose labels",
        "inventory mutating controls are disabled while a file action is pending",
        "inventory mutating controls explain global busy state",
        "single inventory apply button is disabled while a file action is pending",
        "single inventory clear button is disabled while a file action is pending",
        "batch inventory apply button is disabled while a file action is pending",
        "query action controls explain global busy state",
        "query clear button is disabled while a file action is pending",
        "query edit button is disabled while a file action is pending",
        "query replenish button is disabled while a file action is pending",
        "query pattern shortage fill button is disabled while a file action is pending",
        "inventory search and target controls explain global busy state",
        "inventory search clear button is disabled while a file action is pending",
        "inventory color edit card is disabled while a file action is pending",
        "low-stock target reset button is disabled while a file action is pending",
        "low-stock fill button is disabled while a file action is pending",
        "inventory edit inputs are read-only while a file action is pending",
        "query inputs and clear action are disabled while a file action is pending",
        "query MARD input is disabled while a file action is pending",
        "query COCO input is disabled while a file action is pending",
        "batch inventory inputs expose explicit purpose labels",
        "batch inventory code list is read-only while a file action is pending",
        "batch shared amount input is read-only while a file action is pending",
        "batch palette fill button is disabled while a file action is pending",
        "batch reset is disabled while a file action is pending",
        "batch reset button is disabled while a file action is pending",
        "inventory filters are disabled while a file action is pending",
        "inventory shortage filter button is disabled while a file action is pending",
        "busy inventory filters keep their label and count context",
        "busy inventory filters do not change the active inventory list",
        "bottom tabs are disabled while a long action is pending",
        "pattern tab is disabled while a long action is pending",
        "account tab is disabled while a long action is pending",
        "bottom tabs expose explicit destination labels",
        "bottom tabs expose inventory, pattern, data, and account summary labels",
        "busy bottom tabs do not switch the active screen",
        "backup import shows busy live region before file selection completes",
        "backup import disables data action buttons while the file picker is pending",
        "backup import and export buttons explain selection, import, and blocked busy phases",
        "backup import button is disabled during backup import selection",
        "inventory export button is disabled during backup import selection",
        "backup export button is disabled during backup import selection",
        "backup export button explains global busy state during backup import",
        "data overview low-stock fill button is disabled during backup import selection",
        "data overview low-stock fill explains global busy state",
        "backup import disables access to other tabs while the file picker is pending",
        "backup import disables pattern tab while the file picker is pending",
        "backup import disables account tab while the file picker is pending",
        "pattern import shows busy live region before image selection completes",
        "pattern import selection start notice explains account scope and cancellation safety",
        "pattern name input exposes an explicit purpose label",
        "pattern name input is read-only while image selection is pending",
        "pattern search input is read-only while image selection is pending",
        "pattern name clear button is disabled while image selection is pending",
        "pattern search clear button is disabled while image selection is pending",
        "pattern import button is disabled while the file picker is pending",
        "pattern import button explains selection, preparation, recognition, and save-result busy phases",
        "pattern import button is disabled during image preparation",
        "pattern import busy state is checked through the explicit image-recognition action label",
        "pattern import shows recognition busy live region after fixture selection",
        "pattern setup controls explain global busy state",
        "pattern import start notice explains account-scoped background recognition before completion",
        "pattern filters are disabled while image selection is pending",
        "filtered pattern shortage fill button is disabled while image selection is pending",
        "pattern anomaly filter button is disabled while image selection is pending",
        "busy pattern filters keep their label and count context",
        "busy pattern anomaly filter does not change the active pattern list",
        "busy pattern filters do not change the active pattern list",
        "notice dismissal is blocked with an explicit no-change message while a long action is pending",
        "busy notice dismissal does not hide the existing operation notice",
        "pattern import shows an in-list recognition progress row while image recognition is pending",
        "file picker cancellation shows a completion notice and clears busy state",
        "Excel picker cancellation restores the import button",
        "Excel picker cancellation preserves active account data snapshot",
        "backup picker cancellation restores the import button",
        "backup picker cancellation preserves active account data snapshot",
        "pattern picker cancellation restores the import button",
        "pattern picker cancellation preserves active account data snapshot",
        "long file-based actions still show completion notices after fixture selection",
        "Excel import start notice explains active-account inventory scope and unchanged data before save",
        "backup import start notice explains active-account merge scope and unchanged data before save",
        "Excel import shows parsing and save busy phases after fixture selection",
        "backup import shows parsing sanitize restore and save busy phases after fixture selection",
        "backup import restore phase exposes restored pattern count progress",
        "pattern import shows preparation recognition and save-result busy phases after fixture selection",
      ],
      dialogMessages,
    }, null, 2)}\n`,
  );
});

test("UI changes persist across reloads and stay account-isolated", async ({ page }, testInfo) => {
  await failNextStateLoadOnStartup(page, "模拟启动读取失败");
  const dialogMessages: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogMessages.push(`${dialog.message()}`);
    await dialog.accept();
  });

  await page.addInitScript(() => {
    window.localStorage.setItem("bead-count/test-startup-load-delay-ms", "450");
  });
  await page.goto("/");
  await expect(page.getByLabel("正在加载本地库存")).toHaveAttribute("role", "progressbar");
  await expect(page.getByLabel("启动加载进度指示器")).toBeVisible();
  await expect(page.getByText("正在加载本地库存")).toHaveCount(0);
  await expect(operationNotice(page)).toContainText("加载失败");
  await expect(operationNotice(page)).toContainText("启动读取失败，已在当前页面恢复为空的默认账号");
  await expect(operationNotice(page)).toContainText("未导入本地存档，库存、图纸、账号列表和页面草稿均使用安全初始状态");
  await expect(operationNotice(page)).toContainText("模拟启动读取失败");
  await expect(page.getByText("默认账号 · 0 色 · 0 个")).toBeVisible();

  const corruptPage = await page.context().newPage();
  await seedCorruptStateOnStartup(corruptPage, "{坏掉的库存状态");
  await corruptPage.goto("/");
  await expect(corruptPage.getByText("正在加载本地库存")).toHaveCount(0);
  await expect(operationNotice(corruptPage)).toContainText("加载失败");
  await expect(operationNotice(corruptPage)).toContainText("本地保存的数据无法读取，已恢复为空的默认账号");
  await expect(operationNotice(corruptPage)).toContainText("原存档未继续导入，库存、图纸、账号列表和页面草稿均使用安全初始状态");
  await expect(operationNotice(corruptPage)).toContainText("Expected property name or '}'");
  await expect(corruptPage.getByText("默认账号 · 0 色 · 0 个")).toBeVisible();
  await replaceInputValue(corruptPage.getByPlaceholder("mard").first(), "C5");
  await replaceInputValue(corruptPage.getByPlaceholder("数量，负数为删"), "3");
  await corruptPage.getByLabel("应用单色库存").click();
  await expect(corruptPage.getByText("默认账号 · 1 色 · 3 个")).toBeVisible();
  await expect(snapshotActiveAccountData(corruptPage)).resolves.toMatchObject({
    activeAccountName: "默认账号",
    inventory: [{ mard: "C5", coco: "H07", count: 3 }],
    patterns: [],
  });
  await corruptPage.close();

  await replaceInputValue(page.getByPlaceholder("mard").first(), "F2");
  await replaceInputValue(page.getByPlaceholder("数量，负数为删"), "22");
  await page.getByLabel("应用单色库存").click();
  await expect(page.getByLabel("当前账号总览")).toContainText("默认账号 · 1 色 · 22 个 · 低库存 0 色");
  await expect(snapshotActiveAccountData(page)).resolves.toMatchObject({
    activeAccountName: "默认账号",
    inventory: [{ mard: "F2", coco: "C02", count: 22 }],
    patterns: [],
  });

  await page.getByText("账号", { exact: true }).click();
  await page.getByPlaceholder("新账号名称").fill("隔离账号");
  await page.getByRole("button", { name: "创建账号并切换" }).click();
  await expect(page.getByText("隔离账号 · 0 色 · 0 个")).toBeVisible();
  await page.getByText("库存", { exact: true }).click();
  await batchCodesInput(page).fill("B2 F08");
  await batchDeltaInput(page).fill("9");
  await page.getByLabel("应用批量库存").click();
  await expect(page.getByLabel("当前账号总览")).toContainText("隔离账号 · 1 色 · 9 个 · 低库存 1 色 / 需补 1 个");

  await page.getByText("图纸", { exact: true }).click();
  await page.getByPlaceholder("图纸名称").fill("持久化图纸");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "选择图纸图片并识别到隔离账号" }).click();
  await (await fileChooserPromise).setFiles(GENERATED_GRID_PATTERN_PATH);
  await expect(page.getByText("持久化图纸", { exact: true })).toBeVisible();
  await expect(page.getByText("识别成功 · 按格取色 · 3 色 · 未扣减")).toBeVisible();

  await page.reload();
  await expect(page.getByLabel("当前账号总览")).toContainText("隔离账号 · 1 色 · 9 个 · 低库存 1 色 / 需补 1 个");
  await page.getByPlaceholder("coco").nth(1).fill("F08");
  await expect(page.getByText("B2 / F08")).toBeVisible();
  await expect(page.getByText("9", { exact: true }).first()).toBeVisible();
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("持久化图纸", { exact: true })).toBeVisible();
  await expect(page.getByText("识别成功 · 按格取色 · 3 色 · 未扣减")).toBeVisible();

  await page.getByText("账号", { exact: true }).click();
  await page.getByLabel("默认账号 切换账号").click();
  await expect(page.getByLabel("当前账号总览")).toContainText("默认账号 · 1 色 · 22 个 · 低库存 0 色");
  await page.getByText("库存", { exact: true }).click();
  await expect(page.getByText("F2", { exact: true })).toBeVisible();
  await expect(page.getByText("C02", { exact: true })).toBeVisible();
  await expect(page.getByText("22", { exact: true }).first()).toBeVisible();
  await expect(snapshotActiveAccountData(page)).resolves.toMatchObject({
    activeAccountName: "默认账号",
    inventory: [{ mard: "F2", coco: "C02", count: 22 }],
    patterns: [],
  });
  await expect(page.getByText("B2", { exact: true })).toHaveCount(0);
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("持久化图纸")).toHaveCount(0);

  writeFileSync(
    path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-persistence-report.json`),
    `${JSON.stringify({
      project: testInfo.project.name,
      checked: [
        "startup loading state exposes an accessible progress label",
        "startup loading state exposes a visible progress indicator",
        "startup storage load failure recovers to editable default account",
        "corrupt saved state recovers to editable default account with a visible notice",
        "corrupt saved state recovery accepts a new inventory save",
        "startup storage load failure recovery accepts a new inventory save",
        "startup storage load failure recovery persists saved inventory after reload",
        "inventory edit persists after page reload",
        "created account remains active after page reload",
        "imported pattern remains available after page reload",
        "secondary account inventory remains isolated from default account",
        "secondary account patterns remain isolated from default account",
      ],
      dialogMessages,
    }, null, 2)}\n`,
  );
});

test("key screens pass automated layout quality checks", async ({ page, consoleDiagnostics }, testInfo) => {
  await seedPageState(page, patternActionState);
  const { consoleErrors, consoleWarnings } = consoleDiagnostics;
  const issues: LayoutAuditIssue[] = [];

  await page.goto("/");
  await expect(page.getByText("拼豆库存", { exact: true })).toBeVisible();
  await expect(page.getByLabel("当前账号总览")).toContainText("图纸账号 · 3 色 · 76 个 · 低库存 1 色 / 需补 4 个");
  await expect(page.getByLabel("当前账号总览")).toContainText("图纸 2 张 / 30 个");
  await expect(page.getByLabel("当前账号总览")).toContainText("可开工 1 张 / 需补货 1 张");
  await expect(page.getByRole("button", { name: /切换到库存页.*3 色库存，76 个拼豆，低库存 1 色 \/ 需补 4 个/ })).toContainText("3 色 · 补 4");
  issues.push(...await runLayoutAudit(page, "inventory"));

  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("库存充足图纸")).toBeVisible();
  issues.push(...await runLayoutAudit(page, "patterns"));

  await page.getByLabel("库存不足图纸 扣减").click();
  await expect(page.getByText("库存不足 1 种 · 共缺 4 个，可强制扣减到 0。")).toBeVisible();
  issues.push(...await runLayoutAudit(page, "pattern-action-dialog"));
  await page.getByText("取消", { exact: true }).click();

  await page.getByLabel("库存充足图纸 明细").click();
  await expect(page.getByText("库存充足图纸识别成功。")).toBeVisible();
  issues.push(...await runLayoutAudit(page, "pattern-detail"));
  await page.getByLabel("关闭图纸明细").click();

  await page.getByText("数据", { exact: true }).click();
  await expect(page.getByText("导出图纸账号完整备份")).toBeVisible();
  issues.push(...await runLayoutAudit(page, "data"));

  await page.evaluate((storageKey: string) => {
    window.localStorage.setItem(storageKey, JSON.stringify({
      activeAccountId: "acct_empty_for_data_layout",
      accounts: [
        { id: "acct_empty_for_data_layout", name: "空数据账号", createdAt: "2026-08-07T00:00:00.000Z" },
      ],
      dataByAccount: {
        acct_empty_for_data_layout: {
          inventory: [],
          patterns: [],
        },
      },
    }));
  }, STORAGE_KEY);
  await page.reload();
  await page.getByText("数据", { exact: true }).click();
  const emptyBackupImportSafetyHint = page.getByLabel("完整备份导入前核对");
  await expect(emptyBackupImportSafetyHint).toContainText("当前账号暂无库存或图纸");
  await expect(emptyBackupImportSafetyHint).toContainText("可直接导入完整备份");
  await expect(emptyBackupImportSafetyHint).toContainText("导入后仍只合并到 空数据账号");
  issues.push(...await runLayoutAudit(page, "data-empty-account"));

  const closeNotice = page.getByLabel("关闭操作通知");
  if (await closeNotice.isVisible()) {
    await closeNotice.click();
  }
  await page.getByText("账号", { exact: true }).click();
  await expect(page.getByText("空数据账号", { exact: true })).toBeVisible();
  issues.push(...await runLayoutAudit(page, "accounts"));

  const report = {
    project: testInfo.project.name,
    checked: [
      "inventory screen text overflow",
      "patterns screen text overflow",
      "pattern action dialog layout",
      "pattern detail modal layout",
      "data screen action layout",
      "data screen empty-account import readiness guidance layout",
      "accounts screen action layout",
      "bottom inventory tab shows low-stock replenishment pressure",
      "bottom pattern tab shows ready and shortage pressure",
      "bottom data tab shows current account export scope",
      "visible interactive touch target sizes",
      "interactive element overlap",
      "visible text contrast against rendered backgrounds",
      "console errors and warnings during layout audit",
    ],
    consoleErrors,
    consoleWarnings,
    issues,
  };
  writeFileSync(
    path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-layout-audit-report.json`),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  expect(consoleErrors).toEqual([]);
  expect(consoleWarnings).toEqual([]);
  expect(issues).toEqual([]);
});

test("empty successful pattern labels unavailable actions as no usage", async ({ page }, testInfo) => {
  await seedPageState(page, emptyUsagePatternState);

  await page.goto("/");
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("空用量成功图纸", { exact: true })).toBeVisible();
  await expect(page.getByText("识别成功 · 按格取色 · 0 色 · 未扣减")).toBeVisible();
  await expect(page.getByText("该图纸还没有识别到可操作的用量。", { exact: true })).toBeVisible();
  await expect(page.getByLabel("当前图纸筛选摘要")).toContainText("当前筛选：全部 · 1 张 · 总用量 0 个");
  await expect(page.getByLabel("当前图纸筛选摘要")).toContainText("当前筛选无可制作图纸");
  await expect(patternActionButton(page, "空用量成功图纸", "明细")).toHaveAttribute("aria-disabled", "true");
  await expect(patternActionButton(page, "空用量成功图纸", "明细")).toHaveAttribute("aria-label", "空用量成功图纸 明细，无明细");
  await expect(patternActionButton(page, "空用量成功图纸", "明细")).toContainText("无明细");
  await expect(patternActionButton(page, "空用量成功图纸", "扣减")).toHaveAttribute("aria-disabled", "true");
  await expect(patternActionButton(page, "空用量成功图纸", "扣减")).toHaveAttribute("aria-label", "空用量成功图纸 扣减，无用量");
  await expect(patternActionButton(page, "空用量成功图纸", "扣减")).toContainText("无用量");
  await expect(patternActionButton(page, "空用量成功图纸", "导出")).toHaveAttribute("aria-disabled", "true");
  await expect(patternActionButton(page, "空用量成功图纸", "导出")).toHaveAttribute("aria-label", "空用量成功图纸 导出，无用量");
  await expect(patternActionButton(page, "空用量成功图纸", "导出")).toContainText("无用量");
  await patternActionButton(page, "空用量成功图纸", "扣减").click({ force: true });
  await expect(page.getByLabel("图纸扣减对话框")).toHaveCount(0);
  await patternActionButton(page, "空用量成功图纸", "明细").click({ force: true });
  await expect(page.getByLabel("图纸明细对话框")).toHaveCount(0);

  writeFileSync(
    path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-empty-success-pattern-report.json`),
    `${JSON.stringify({
      project: testInfo.project.name,
      checked: [
        "successful pattern with zero usage is shown as recognized but unavailable",
        "empty successful pattern card explains that no actionable usage was recognized",
        "empty successful pattern detail action labels the missing detail reason",
        "empty successful pattern deduct action labels no usable pattern usage",
        "empty successful pattern export action labels no usable pattern usage",
        "empty successful pattern deduct action stays disabled and does not open the deduct dialog",
        "empty successful pattern detail action stays disabled and does not open the detail dialog",
      ],
    }, null, 2)}\n`,
  );
});

test("pattern deduct, rollback, force deduct, and delete work from UI controls", async ({ page }, testInfo) => {
  await seedPageState(page, patternActionState);
  const dialogMessages: string[] = [];
  page.on("dialog", async (dialog) => {
    dialogMessages.push(`${dialog.message()}`);
    await dialog.accept();
  });

  await page.goto("/");
  await page.getByRole("textbox", { name: "单色 MARD 色号" }).fill("C5");
  await page.getByRole("textbox", { name: "单色增删数量" }).fill("2");
  await expect(page.getByLabel("单色预览")).toContainText("M C5 / C H07 · 当前 6 · 变化 +2 → 8");
  await expect(page.getByLabel("单色预览")).toContainText("图纸影响：应用后该色库存 8 个，未扣减图纸合计需要 10 个，还缺 2 个。");
  await expect(page.getByLabel("单色预览")).toContainText("涉及图纸：库存不足图纸。");
  await expect(page.getByLabel("单色预览")).toContainText("应用后状态：仍需补货：库存不足图纸。");
  await page.getByRole("textbox", { name: "单色增删数量" }).fill("4");
  await expect(page.getByLabel("单色预览")).toContainText("M C5 / C H07 · 当前 6 · 变化 +4 → 10");
  await expect(page.getByLabel("单色预览")).toContainText("图纸影响：应用后该色库存 10 个，未扣减图纸合计需要 10 个，图纸仍可制作。");
  await expect(page.getByLabel("单色预览")).toContainText("应用后状态：可开工：库存不足图纸。");
  await getSingleClearButton(page).click();
  await expect(page.getByLabel("单色预览")).toHaveCount(0);
  await batchCodesInput(page).fill("C5 H07 2");
  await batchDeltaInput(page).fill("");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 1 种，合计 +2");
  await expect(page.getByLabel("批量预览")).toContainText("库存总数 76 → 78");
  await expect(page.getByLabel("批量预览")).toContainText("图纸影响：应用后影响 1 色、1 张未扣减图纸，仍缺 2 个，已减少缺口 2 个。");
  await expect(page.getByLabel("批量预览")).toContainText("涉及图纸：库存不足图纸。");
  await expect(page.getByLabel("批量预览")).toContainText("应用后状态：仍需补货：库存不足图纸。");
  await getBatchResetButton(page).click();
  await expect(page.getByLabel("批量预览")).toHaveCount(0);
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("库存充足图纸")).toBeVisible();
  await expect(page.getByText("库存不足图纸")).toBeVisible();
  await expect(page.getByText("总用量 20 个", { exact: true })).toBeVisible();
  await expect(page.getByText("总用量 10 个", { exact: true })).toBeVisible();
  await expect(page.getByText("库存充足", { exact: true })).toBeVisible();
  await expect(page.getByText("库存不足 1 种 · 共缺 4 个 · M C5 / C H07 缺 4", { exact: true })).toBeVisible();
  const patternFilterSummary = page.getByLabel("当前图纸筛选摘要");
  const patternNameInput = page.getByRole("textbox", { name: "图纸名称" });
  const patternSearchInput = textInputByLabel(page, "搜索图纸或色号");
  const clearPatternSearchButton = getPatternSearchClearButton(page);
  const resetPatternListViewButton = getPatternResetButton(page);
  const fillFilteredPatternShortageButton = page.getByLabel("填入当前筛选图纸合并缺口到批量输入");
  const currentPatternList = page.getByLabel("当前图纸列表");
  await expect(patternFilterSummary).toContainText("当前筛选：全部 · 2 张 · 总用量 30 个");
  await expect(patternFilterSummary).toContainText("合并制作缺 1 色 / 4 个 · M C5 / C H07 缺 4");
  await expect(patternFilterSummary).toContainText("补齐后当前账号库存 80 个");
  await expect(fillFilteredPatternShortageButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(clearPatternSearchButton).toHaveAttribute("aria-disabled", "true");
  await expect(clearPatternSearchButton).toContainText("无内容");
  await expect(resetPatternListViewButton).toHaveAttribute("aria-disabled", "true");
  await expect(resetPatternListViewButton).toContainText("已全部");
  await expect(patternActionButton(page, "库存充足图纸", "扣减")).not.toHaveAttribute("aria-disabled", "true");
  await expect(patternActionButton(page, "库存充足图纸", "扣减")).toHaveAttribute("aria-label", "库存充足图纸 扣减");
  await expect(patternActionButton(page, "库存充足图纸", "扣减")).toContainText("扣减");
  await expect(patternActionButton(page, "库存充足图纸", "回退")).toHaveAttribute("aria-disabled", "true");
  await expect(patternActionButton(page, "库存充足图纸", "回退")).toHaveAttribute("aria-label", "库存充足图纸 回退，无需回退");
  await expect(patternActionButton(page, "库存充足图纸", "回退")).toContainText("无需回退");
  await expect(patternActionButton(page, "库存充足图纸", "明细")).toContainText("明细");
  await expect(patternActionButton(page, "库存充足图纸", "放大")).toContainText("放大");
  await expect(patternActionButton(page, "库存充足图纸", "重新识别")).toContainText("重识别");
  await expect(patternActionButton(page, "库存充足图纸", "导出")).toContainText("导出");
  await expect(page.getByRole("button", { name: "显示全部图纸" })).toContainText("全部 2");
  await expect(page.getByRole("button", { name: "显示可开工图纸" })).toContainText("可开工 1");
  await expect(page.getByRole("button", { name: "显示需补货图纸" })).toContainText("需补货 1");
  await patternSearchInput.fill("不足");
  await expect(patternFilterSummary).toContainText("当前筛选：全部 · 搜索：不足 · 1 张 · 总用量 10 个");
  await expect(patternFilterSummary).toContainText("合并制作缺 1 色 / 4 个 · M C5 / C H07 缺 4");
  await expect(patternFilterSummary).toContainText("补齐后当前账号库存 80 个");
  await expect(fillFilteredPatternShortageButton).not.toHaveAttribute("aria-disabled", "true");
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "450"));
  await fillFilteredPatternShortageButton.click();
  await expect(page.getByLabel("正在处理：生成筛选缺口")).toBeVisible();
  await expect(fillFilteredPatternShortageButton).toHaveAttribute("aria-label", "填入当前筛选图纸合并缺口到批量输入，生成中");
  await expect(fillFilteredPatternShortageButton).toContainText("生成中");
  await expect(page.getByLabel("正在处理：整理筛选缺口")).toBeVisible();
  await expect(fillFilteredPatternShortageButton).toHaveAttribute("aria-disabled", "true");
  await expect(fillFilteredPatternShortageButton).toHaveAttribute("aria-label", "填入当前筛选图纸合并缺口到批量输入，整理中");
  await expect(fillFilteredPatternShortageButton).toContainText("整理中");
  await expect(operationNotice(page)).toContainText("筛选图纸缺口生成已开始");
  await expect(operationNotice(page)).toContainText("1 张可制作图纸的合并缺口正在整理到批量输入");
  await expect(operationNotice(page)).toContainText("只会生成批量输入草稿，不会修改库存、图纸或账号数据，完成或失败都会提示。");
  await expect(operationNotice(page)).toContainText("已填入筛选缺口");
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));
  await expect(operationNotice(page)).toContainText("全部 · 不足 · 1 张可制作图纸，已生成 1 色、共 4 个缺少拼豆的批量补库存记录。");
  await expect(operationNotice(page)).toContainText("仅更新批量输入，库存数量未改变；批量应用后才会补齐库存。");
  await expect(operationNotice(page)).toContainText("批量应用后当前账号库存 80 个。");
  await expect(page.getByText("库存", { exact: true })).toBeVisible();
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 4");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 1 种，合计 +4");
  await expect(page.getByLabel("批量预览")).toContainText("应用后状态：可开工：库存不足图纸。");
  await page.getByText("图纸", { exact: true }).click();
  await patternNameInput.fill("恢复筛选保留图纸名称草稿");
  await expect(patternNameInput).toHaveValue("恢复筛选保留图纸名称草稿");
  await expect(patternSearchInput).toHaveValue("不足");
  await expect(currentPatternList.getByText("库存不足图纸", { exact: true })).toBeVisible();
  await expect(currentPatternList.getByText("匹配：图纸名 库存不足图纸", { exact: true })).toBeVisible();
  await expect(currentPatternList.getByText("库存充足图纸")).toHaveCount(0);
  await expect(clearPatternSearchButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(clearPatternSearchButton).toContainText("清空");
  await expect(resetPatternListViewButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(resetPatternListViewButton).toContainText("恢复全部");
  await patternSearchInput.fill("h7");
  await expect(patternFilterSummary).toContainText("当前筛选：全部 · 搜索：H07 · 1 张 · 总用量 10 个");
  await expect(patternFilterSummary).toContainText("合并制作缺 1 色 / 4 个 · M C5 / C H07 缺 4");
  await expect(patternFilterSummary).toContainText("补齐后当前账号库存 80 个");
  await expect(currentPatternList.getByText("库存不足图纸", { exact: true })).toBeVisible();
  await expect(currentPatternList.getByText("匹配：色号 M C5 / C H07", { exact: true })).toBeVisible();
  await expect(currentPatternList.getByText("库存充足图纸")).toHaveCount(0);
  await page.getByRole("button", { name: "显示可开工图纸" }).click();
  await expect(operationNotice(page)).toContainText("图纸筛选已切换");
  await expect(operationNotice(page)).toContainText("已切到“可开工”，当前搜索 h7 下显示 0 张 / 总用量 0 个；只切换图纸列表视图，没有修改图纸、库存、账号数据或页面草稿。");
  await expect(patternFilterSummary).toContainText("当前筛选：可开工 · 搜索：h7 · 0 张 · 总用量 0 个");
  await expect(patternFilterSummary).toContainText("当前筛选无可制作图纸");
  await expect(fillFilteredPatternShortageButton).toHaveAttribute("aria-disabled", "true");
  await expect(fillFilteredPatternShortageButton).toHaveAttribute("aria-label", "填入当前筛选图纸合并缺口到批量输入，当前筛选无需补货");
  const patternEmptyHint = page.getByLabel("图纸空结果提示");
  await expect(patternEmptyHint).toContainText("当前账号 图纸账号 在“可开工”筛选和“h7”搜索下没有图纸。");
  await expect(patternEmptyHint).toContainText("可清空搜索或恢复全部图纸筛选；不会修改图纸、库存、账号数据或页面草稿。");
  const patternEmptyRestoreButton = patternEmptyHint.getByRole("button", { name: "恢复全部图纸筛选和搜索" });
  await expect(patternEmptyRestoreButton).toBeVisible();
  await expect(patternEmptyRestoreButton).toContainText("恢复全部");
  await patternEmptyRestoreButton.click();
  await expect(operationNotice(page)).toContainText("图纸筛选已恢复");
  await expect(operationNotice(page)).toContainText("从“可开工”筛选和“h7”搜索恢复到全部，已显示全部 2 张 / 总用量 30 个图纸并清空搜索；只恢复图纸列表视图，图纸、库存、待导入图纸名称和库存输入草稿均未改变。");
  await expect(patternNameInput).toHaveValue("恢复筛选保留图纸名称草稿");
  await expect(patternSearchInput).toHaveValue("");
  await expect(patternFilterSummary).toContainText("当前筛选：全部 · 2 张 · 总用量 30 个");
  await expect(resetPatternListViewButton).toContainText("已全部");
  await page.getByText("库存", { exact: true }).click();
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 4");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await page.getByText("图纸", { exact: true }).click();
  await expect(patternNameInput).toHaveValue("恢复筛选保留图纸名称草稿");
  await patternSearchInput.fill("h7");
  await page.getByRole("button", { name: "显示可开工图纸" }).click();
  await clearPatternSearchButton.click();
  await expect(operationNotice(page)).toContainText("图纸搜索已清空");
  await expect(operationNotice(page)).toContainText("已清空“h7”搜索，原先匹配 0 张 / 总用量 0 个；已恢复当前“可开工”筛选，显示 1 张 / 总用量 20 个；只清空图纸搜索，图纸、库存、待导入图纸名称和库存输入草稿均未改变。");
  await expect(patternNameInput).toHaveValue("恢复筛选保留图纸名称草稿");
  await expect(patternSearchInput).toHaveValue("");
  await expect(patternFilterSummary).toContainText("当前筛选：可开工 · 1 张 · 总用量 20 个");
  await expect(clearPatternSearchButton).toContainText("无内容");
  await page.getByText("库存", { exact: true }).click();
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 4");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await page.getByText("图纸", { exact: true }).click();
  await expect(patternNameInput).toHaveValue("恢复筛选保留图纸名称草稿");
  await expect(patternFilterSummary).toContainText("合并制作库存充足");
  await expect(fillFilteredPatternShortageButton).toHaveAttribute("aria-disabled", "true");
  await expect(currentPatternList.getByText("库存充足图纸", { exact: true })).toBeVisible();
  await expect(currentPatternList.getByText("识别可信度：色号栏 · 高可信", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "显示可开工图纸" }).click();
  await expect(operationNotice(page)).toContainText("图纸筛选已保持");
  await expect(operationNotice(page)).toContainText("已保持“可开工”，当前显示 1 张 / 总用量 20 个；只确认图纸列表视图，没有修改图纸、库存、账号数据或页面草稿。");
  await expect(patternFilterSummary).toContainText("当前筛选：可开工 · 1 张 · 总用量 20 个");
  await expect(patternFilterSummary).toContainText("合并制作库存充足");
  await expect(fillFilteredPatternShortageButton).toHaveAttribute("aria-disabled", "true");
  await expect(fillFilteredPatternShortageButton).toContainText("当前筛选无需补货");
  await expect(fillFilteredPatternShortageButton).toHaveAttribute("aria-label", "填入当前筛选图纸合并缺口到批量输入，当前筛选无需补货");
  await expect(page.getByText("库存充足图纸")).toBeVisible();
  await expect(page.getByText("库存不足图纸")).toHaveCount(0);
  await page.getByRole("button", { name: "显示需补货图纸" }).click();
  await expect(operationNotice(page)).toContainText("图纸筛选已切换");
  await expect(operationNotice(page)).toContainText("已切到“需补货”，当前显示 1 张 / 总用量 10 个；只切换图纸列表视图，没有修改图纸、库存、账号数据或页面草稿。");
  await expect(patternFilterSummary).toContainText("当前筛选：需补货 · 1 张 · 总用量 10 个");
  await expect(patternFilterSummary).toContainText("合并制作缺 1 色 / 4 个 · M C5 / C H07 缺 4");
  await expect(fillFilteredPatternShortageButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("库存不足图纸")).toBeVisible();
  await expect(page.getByText("识别可信度：按格取色 · 中可信")).toBeVisible();
  await expect(page.getByText("库存充足图纸")).toHaveCount(0);
  await page.getByRole("button", { name: "显示识别异常图纸" }).click();
  await expect(patternFilterSummary).toContainText("当前筛选：识别异常 · 0 张 · 总用量 0 个");
  await expect(patternFilterSummary).toContainText("当前筛选无可制作图纸");
  await expect(fillFilteredPatternShortageButton).toHaveAttribute("aria-disabled", "true");
  await expect(fillFilteredPatternShortageButton).toContainText("当前筛选无需补货");
  await expect(fillFilteredPatternShortageButton).toHaveAttribute("aria-label", "填入当前筛选图纸合并缺口到批量输入，当前筛选无需补货");
  await expect(page.getByLabel("图纸空结果提示")).toContainText("当前账号 图纸账号 在“识别异常”筛选下没有图纸。");
  await expect(page.getByLabel("图纸空结果提示")).toContainText("可点“恢复全部”切回全部图纸，或先选择图片导入新的图纸；不会修改图纸、库存、账号数据或页面草稿。");
  await page.getByRole("button", { name: "显示全部图纸" }).click();
  await expect(patternFilterSummary).toContainText("当前筛选：全部 · 2 张 · 总用量 30 个");
  await expect(patternFilterSummary).toContainText("合并制作缺 1 色 / 4 个 · M C5 / C H07 缺 4");
  await expect(fillFilteredPatternShortageButton).not.toHaveAttribute("aria-disabled", "true");

  await page.getByLabel("库存充足图纸 明细").click();
  await expect(page.getByLabel("图纸明细对话框")).toBeVisible();
  await expect(operationNotice(page)).toContainText("图纸明细已打开");
  await expect(operationNotice(page)).toContainText("库存充足图纸 已进入明细查看，识别可信度：色号栏 · 高可信，共 2 色 / 20 个，当前库存充足；没有修改图纸、库存、账号数据或页面草稿。");
  await expect(page.getByLabel("图纸明细用量摘要")).toContainText("总用量");
  await expect(page.getByLabel("图纸明细用量摘要")).toContainText("2 色 / 20 个");
  await expect(page.getByLabel("图纸明细用量摘要")).toContainText("库存充足");
  await expect(page.getByLabel("图纸明细用量摘要")).toContainText("识别可信度");
  await expect(page.getByLabel("图纸明细用量摘要")).toContainText("色号栏 · 高可信");
  await expect(page.getByText("库存 40 · 充足", { exact: true })).toBeVisible();
  const naturalDetailOrder = (await page.getByLabel("图纸明细内容").textContent()) ?? "";
  const detailB2Index = naturalDetailOrder.indexOf("M B2 / C F08");
  const detailF2Index = naturalDetailOrder.indexOf("M F2 / C C02");
  expect(detailB2Index).toBeGreaterThanOrEqual(0);
  expect(detailF2Index).toBeGreaterThanOrEqual(0);
  expect(detailB2Index).toBeLessThan(detailF2Index);
  await page.getByLabel("库存充足图纸 打开全屏").click();
  await expect(page.getByLabel("全屏图纸对话框", { exact: true })).toBeVisible();
  await expect(page.getByText("识别成功 · 色号栏 · 高可信 · 2 色 / 20 个 · 未扣减", { exact: true })).toBeVisible();
  await expect(operationNotice(page)).toContainText("全屏图纸已打开");
  await expect(operationNotice(page)).toContainText("库存充足图纸 已进入全屏查看，识别可信度：色号栏 · 高可信；可双指缩放或拖动查看细节；没有修改图纸、库存、账号数据或页面草稿。");
  await page.getByLabel("关闭全屏图纸").click();
  await expect(page.getByLabel("全屏图纸对话框", { exact: true })).toHaveCount(0);
  await expect(operationNotice(page)).toContainText("全屏图纸已关闭");
  await expect(operationNotice(page)).toContainText("库存充足图纸 仅关闭全屏查看，没有修改图纸、库存、账号数据或页面草稿。");
  await page.getByLabel("关闭图纸明细").click();
  await expect(operationNotice(page)).toContainText("图纸明细已关闭");
  await expect(operationNotice(page)).toContainText("库存充足图纸 仅关闭查看，没有修改图纸、库存、账号数据或页面草稿。");
  await page.getByLabel("库存不足图纸 明细").click();
  await expect(page.getByLabel("图纸明细对话框")).toBeVisible();
  await expect(page.getByLabel("图纸明细用量摘要")).toContainText("1 色 / 10 个");
  await expect(page.getByLabel("图纸明细用量摘要")).toContainText("缺 1 色 / 4 个");
  await expect(page.getByLabel("图纸明细用量摘要")).toContainText("按格取色 · 中可信");
  await expect(page.getByLabel("图纸明细用量摘要")).toContainText("补齐后当前账号库存 80 个");
  await expect(page.getByText("库存 6 · 缺 4", { exact: true })).toBeVisible();
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "450"));
  await page.getByLabel("库存不足图纸 从明细填入缺口到批量输入").click();
  await expect(page.getByLabel("正在处理：生成缺口")).toBeVisible();
  const generatingPatternDetailShortageFillButton = page.getByLabel(/^库存不足图纸 从明细填入缺口到批量输入/);
  await expect(generatingPatternDetailShortageFillButton).toHaveAttribute("aria-disabled", "true");
  await expect(generatingPatternDetailShortageFillButton).toHaveAttribute("aria-label", "库存不足图纸 从明细填入缺口到批量输入，生成中");
  await expect(generatingPatternDetailShortageFillButton).toContainText("生成中");
  await expect(page.getByLabel("正在处理：整理缺口")).toBeVisible();
  const organizingPatternDetailShortageFillButton = page.getByLabel(/^库存不足图纸 从明细填入缺口到批量输入/);
  await expect(organizingPatternDetailShortageFillButton).toHaveAttribute("aria-disabled", "true");
  await expect(organizingPatternDetailShortageFillButton).toHaveAttribute("aria-label", "库存不足图纸 从明细填入缺口到批量输入，整理中");
  await expect(organizingPatternDetailShortageFillButton).toContainText("整理中");
  await expect(operationNotice(page)).toContainText("图纸缺口生成已开始");
  await expect(operationNotice(page)).toContainText("库存不足图纸 的 1 种缺口正在整理到批量输入");
  await expect(operationNotice(page)).toContainText("只会生成批量输入草稿，不会修改库存、图纸或账号数据，完成或失败都会提示。");
  await expect(page.getByLabel("图纸明细对话框")).toHaveCount(0);
  await expect(operationNotice(page)).toContainText("已填入缺口");
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));
  await expect(operationNotice(page)).toContainText("库存不足图纸 · 已生成 1 种、共 4 个缺少拼豆的批量补库存记录。");
  await expect(operationNotice(page)).toContainText("仅更新批量输入，库存数量未改变；批量应用后才会补齐库存。");
  await expect(page.getByLabel("当前账号总览")).toContainText("图纸账号 · 3 色 · 76 个 · 低库存 1 色 / 需补 4 个");
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 4");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await page.getByText("图纸", { exact: true }).click();
  await page.getByLabel("库存不足图纸 明细").click();
  await expect(page.getByLabel("图纸明细对话框")).toBeVisible();
  await page.getByLabel("M C5 / C H07 编辑库存").click();
  await expect(page.getByLabel("当前账号总览")).toContainText("图纸账号 · 3 色 · 76 个 · 低库存 1 色 / 需补 4 个");
  await expect(operationNotice(page)).toContainText("M C5 / C H07 · 当前库存 6 个。");
  await expect(page.getByPlaceholder("mard").first()).toHaveValue("C5");
  await expect(page.getByPlaceholder("coco").first()).toHaveValue("H07");
  await expect(page.getByPlaceholder("mard").nth(1)).toHaveValue("C5");
  await expect(page.getByPlaceholder("coco").nth(1)).toHaveValue("H07");
  await expect(page.getByText("C5 / H07")).toBeVisible();
  await expect(page.getByText("低库存 · 建议补到 10 个 · 需补 4")).toBeVisible();
  await expect(operationNotice(page)).toContainText("已选择颜色");
  await expect(operationNotice(page)).toContainText("仅填入单色编辑，库存数量未改变；点应用后才会更新库存。");
  await page.getByText("图纸", { exact: true }).click();

  await page.getByLabel("库存充足图纸 扣减").click();
  await expect(operationNotice(page)).toContainText("图纸扣减待确认");
  await expect(operationNotice(page)).toContainText("库存充足图纸 已进入扣减预览，将扣减 20 个 · 实扣 20 个 · 扣后库存 56 个；当前库存满足该图纸；确认前不会扣减库存、标记图纸已扣减、修改账号数据或页面草稿。");
  await expect(page.getByLabel("图纸扣减对话框")).toBeVisible();
  await expect(page.getByText("扣减图纸库存", { exact: true })).toBeVisible();
  await expect(page.getByLabel("图纸扣减预览")).toContainText("将扣减 20 个 · 实扣 20 个 · 扣后库存 56 个");
  await expect(page.getByLabel("图纸扣减预览")).toContainText("确认后会更新库存，并将图纸标记为已扣减。");
  const naturalPreviewOrder = (await page.getByLabel("图纸扣减预览").textContent()) ?? "";
  const previewB2Index = naturalPreviewOrder.indexOf("M B2 / C F08");
  const previewF2Index = naturalPreviewOrder.indexOf("M F2 / C C02");
  expect(previewB2Index).toBeGreaterThanOrEqual(0);
  expect(previewF2Index).toBeGreaterThanOrEqual(0);
  expect(previewB2Index).toBeLessThan(previewF2Index);
  await expect(page.getByLabel("图纸扣减预览")).toContainText("M F2 / C C02 当前 40 · 需 12 · 扣后 28");
  await expect(page.getByText("当前库存满足该图纸，库存数量未改变。")).toBeVisible();
  await page.getByLabel("取消图纸扣减").click();
  await expect(page.getByLabel("图纸扣减对话框")).toHaveCount(0);
  await expect(page.getByText("识别成功 · 色号栏 · 2 色 · 未扣减")).toBeVisible();
  await expect(operationNotice(page)).toContainText("图纸扣减已取消");
  await expect(operationNotice(page)).toContainText("库存充足图纸 保持未扣减，已关闭扣减确认；没有扣减库存、修改图纸状态、账号数据或页面草稿。");
  await page.getByLabel("库存不足图纸 明细").click();
  await expect(page.getByLabel("图纸明细对话框")).toBeVisible();
  await expect(page.getByLabel("关闭图纸明细")).toContainText("关闭");
  await expect(page.getByLabel("库存不足图纸 从明细填入缺口到批量输入")).toContainText("补齐该图纸缺口");
  await expect(page.getByLabel("库存不足图纸 打开全屏")).toContainText("打开全屏");
  await expect(page.getByLabel("M C5 / C H07 编辑库存")).toContainText("编辑");
  await page.getByLabel("库存充足图纸 扣减").click({ force: true });
  await expect(page.getByLabel("图纸扣减对话框")).toBeVisible();
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-save-delay-ms", "600"));
  const deductButton = page.getByRole("button", { name: "确认扣减图纸库存" });
  const beforePatternDeductFailure = await snapshotActiveAccountData(page);
  await failNextStateSave(page, "模拟图纸扣减保存失败");
  await deductButton.click();
  await expect(operationNotice(page)).toContainText("保存图纸");
  await expect(operationNotice(page)).toContainText("模拟图纸扣减保存失败");
  await expect(page.getByLabel("正在处理：保存图纸")).toHaveCount(0);
  await expect(page.getByLabel("图纸扣减对话框")).toBeVisible();
  await expect(page.getByLabel("图纸扣减预览")).toContainText("将扣减 20 个 · 实扣 20 个 · 扣后库存 56 个");
  await expect(page.getByText("识别成功 · 色号栏 · 2 色 · 未扣减")).toBeVisible();
  await expect(deductButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("取消图纸扣减")).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("库存充足图纸 扣减")).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.evaluate((storageKey: string) => {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
      activeAccountId?: string;
      dataByAccount?: Record<string, { inventory?: Array<{ mard?: string; count?: number }>; patterns?: Array<{ name?: string; status?: string }> }>;
    };
    const data = saved.dataByAccount?.[saved.activeAccountId as string];
    return {
      f2: data?.inventory?.find((item) => item.mard === "F2")?.count,
      patternStatus: data?.patterns?.find((item) => item.name === "库存充足图纸")?.status,
    };
  }, STORAGE_KEY)).resolves.toEqual({ f2: 40, patternStatus: "available" });
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforePatternDeductFailure);
  await restoreStateSave(page);
  await page.getByLabel("取消图纸扣减").click();
  await expect(page.getByLabel("图纸扣减对话框")).toHaveCount(0);
  await expect(page.getByText("识别成功 · 色号栏 · 2 色 · 未扣减")).toBeVisible();
  await expect(operationNotice(page)).toContainText("图纸扣减已取消");
  await expect(operationNotice(page)).toContainText("库存充足图纸 保持未扣减，已关闭扣减确认；没有扣减库存、修改图纸状态、账号数据或页面草稿。");
  await page.getByLabel("关闭图纸明细").click();
  await expect(page.getByLabel("图纸明细对话框")).toHaveCount(0);
  await page.getByLabel("库存不足图纸 明细").click();
  await expect(page.getByLabel("图纸明细对话框")).toBeVisible();
  await page.getByLabel("库存充足图纸 扣减").click({ force: true });
  await expect(page.getByLabel("图纸扣减对话框")).toBeVisible();
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "450"));
  await deductButton.click();
  await expect(page.getByLabel("正在处理：计算扣减")).toBeVisible();
  const busyPatternCardDeductButton = patternActionButton(page, "库存充足图纸", "扣减");
  await expect(busyPatternCardDeductButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyPatternCardDeductButton).toHaveAttribute("aria-label", /库存充足图纸 扣减，(计算中|保存中)/);
  await expect(busyPatternCardDeductButton).toContainText(/计算中|保存中/);
  const busyPatternDeductConfirmButton = page.getByLabel(/^确认扣减图纸库存/);
  await expect(busyPatternDeductConfirmButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyPatternDeductConfirmButton).toHaveAttribute("aria-label", "确认扣减图纸库存，计算中");
  await expect(busyPatternDeductConfirmButton).toContainText("计算中");
  const busyPatternDetailCloseButton = page.getByLabel(/^关闭图纸明细/);
  await expect(busyPatternDetailCloseButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyPatternDetailCloseButton).toHaveAttribute("aria-label", "关闭图纸明细，处理中");
  await expect(busyPatternDetailCloseButton).toContainText("关闭");
  const busyPatternShortageFillButton = page.getByLabel(/^库存不足图纸 从明细填入缺口到批量输入/);
  await expect(busyPatternShortageFillButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyPatternShortageFillButton).toHaveAttribute("aria-label", "库存不足图纸 从明细填入缺口到批量输入，处理中");
  await expect(busyPatternShortageFillButton).toContainText("处理中");
  const busyPatternZoomButton = page.getByLabel(/^库存不足图纸 打开全屏/);
  await expect(busyPatternZoomButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyPatternZoomButton).toHaveAttribute("aria-label", "库存不足图纸 打开全屏，处理中");
  await expect(busyPatternZoomButton).toContainText("打开全屏");
  const busyPatternDetailEditButton = page.getByLabel(/^M C5 \/ C H07 编辑库存/);
  await expect(busyPatternDetailEditButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyPatternDetailEditButton).toHaveAttribute("aria-label", "M C5 / C H07 编辑库存，处理中");
  await expect(busyPatternDetailEditButton).toContainText("编辑");
  const busyPatternActionCancelButton = page.getByLabel(/^取消图纸扣减/);
  await expect(busyPatternActionCancelButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyPatternActionCancelButton).toHaveAttribute("aria-label", "取消图纸扣减，处理中");
  await expect(busyPatternActionCancelButton).toContainText("取消");
  await expect(patternActionButton(page, "库存充足图纸", "明细")).toHaveAttribute("aria-disabled", "true");
  await expect(patternActionButton(page, "库存充足图纸", "明细")).toHaveAttribute("aria-label", "库存充足图纸 明细，处理中");
  await expect(patternActionButton(page, "库存充足图纸", "明细")).toContainText("明细");
  await expect(patternActionButton(page, "库存充足图纸", "放大")).toHaveAttribute("aria-disabled", "true");
  await expect(patternActionButton(page, "库存充足图纸", "放大")).toHaveAttribute("aria-label", "库存充足图纸 放大，处理中");
  await expect(patternActionButton(page, "库存充足图纸", "放大")).toContainText("放大");
  await expect(patternActionButton(page, "库存充足图纸", "回退")).toHaveAttribute("aria-disabled", "true");
  await expect(patternActionButton(page, "库存充足图纸", "回退")).toHaveAttribute("aria-label", /库存充足图纸 回退，(处理中|保存中)/);
  await expect(patternActionButton(page, "库存充足图纸", "回退")).toContainText(/处理中|保存中/);
  await expect(patternActionButton(page, "库存充足图纸", "导出")).toHaveAttribute("aria-disabled", "true");
  await expect(patternActionButton(page, "库存充足图纸", "导出")).toHaveAttribute("aria-label", "库存充足图纸 导出，处理中");
  await expect(patternActionButton(page, "库存充足图纸", "导出")).toContainText("导出");
  await expect(page.getByText("识别成功 · 色号栏 · 2 色 · 已扣减")).toBeVisible();
  await expect(operationNotice(page)).toContainText("已扣减");
  await expect(operationNotice(page)).toContainText("已扣减 2 色、20 个拼豆");
  await expect(operationNotice(page)).toContainText("仅扣减当前账号库存并将「库存充足图纸」标记为已扣减，没有切换账号、修改其他图纸或页面草稿。");
  await expect(page.getByLabel("正在处理：保存图纸")).toHaveCount(0);
  await expect(page.evaluate((storageKey: string) => {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
      activeAccountId?: string;
      dataByAccount?: Record<string, { inventory?: Array<{ mard?: string; count?: number }>; patterns?: Array<{ name?: string; status?: string }> }>;
    };
    const data = saved.dataByAccount?.[saved.activeAccountId as string];
    return {
      f2: data?.inventory?.find((item) => item.mard === "F2")?.count,
      patternStatus: data?.patterns?.find((item) => item.name === "库存充足图纸")?.status,
    };
  }, STORAGE_KEY)).resolves.toEqual({ f2: 28, patternStatus: "deducted" });
  await expect(page.getByLabel("库存充足图纸 已扣影响摘要")).toContainText("已扣 20 个 · M B2 / C F08 扣 8、M F2 / C C02 扣 12");
  await expect(page.getByLabel("库存充足图纸 已扣操作提示")).toContainText("该图纸已扣减库存，可回退；再次扣减或重新识别需先回退。");
  await expect(patternActionButton(page, "库存充足图纸", "扣减")).toHaveAttribute("aria-disabled", "true");
  await expect(patternActionButton(page, "库存充足图纸", "扣减")).toHaveAttribute("aria-label", "库存充足图纸 扣减，已扣减");
  await expect(patternActionButton(page, "库存充足图纸", "扣减")).toContainText("已扣减");
  await expect(patternActionButton(page, "库存充足图纸", "回退")).not.toHaveAttribute("aria-disabled", "true");
  await expect(patternActionButton(page, "库存充足图纸", "回退")).toHaveAttribute("aria-label", "库存充足图纸 回退");
  await expect(patternActionButton(page, "库存充足图纸", "回退")).toContainText("回退");
  await expect(patternActionButton(page, "库存充足图纸", "重新识别")).toHaveAttribute("aria-label", "库存充足图纸 重新识别，已扣减");
  await expect(patternActionButton(page, "库存充足图纸", "重新识别")).toContainText("已扣减");
  await expect(page.getByRole("button", { name: "显示已扣减图纸" })).toContainText("已扣减 1");
  await page.getByRole("button", { name: "显示已扣减图纸" }).click();
  await expect(operationNotice(page)).toContainText("图纸筛选已切换");
  await expect(operationNotice(page)).toContainText("已切到“已扣减”，当前显示 1 张 / 总用量 20 个；只切换图纸列表视图，没有修改图纸、库存、账号数据或页面草稿。");
  await expect(patternFilterSummary).toContainText("当前筛选：已扣减 · 1 张 · 总用量 20 个");
  await expect(patternFilterSummary).toContainText("当前筛选无可制作图纸");
  await expect(fillFilteredPatternShortageButton).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("库存充足图纸")).toBeVisible();
  await expect(page.getByText("库存不足图纸")).toHaveCount(0);
  await page.getByRole("button", { name: "显示全部图纸" }).click();
  await expect(operationNotice(page)).toContainText("图纸筛选已切换");
  await expect(operationNotice(page)).toContainText("已切到“全部”，当前显示 2 张 / 总用量 30 个；只切换图纸列表视图，没有修改图纸、库存、账号数据或页面草稿。");
  await expect(patternFilterSummary).toContainText("当前筛选：全部 · 2 张 · 总用量 30 个");
  await expect(patternFilterSummary).toContainText("合并制作缺 1 色 / 4 个 · M C5 / C H07 缺 4");
  await expect(fillFilteredPatternShortageButton).not.toHaveAttribute("aria-disabled", "true");
  await page.getByText("账号", { exact: true }).click();
  await expect(page.getByText("可开工 0 张 · 需补货 1 张 · 已扣减 1 张", { exact: true })).toBeVisible();
  await expect(page.getByLabel("图纸账号 当前账号，重新选择")).toHaveAttribute(
    "aria-label",
    /3 色，56 个库存，2 张图纸，图纸用量 30 个，可开工 0 张，需补货 1 张，已扣减 1 张/,
  );
  await page.getByText("库存", { exact: true }).click();
  await expect(page.getByLabel("当前账号总览")).toContainText("图纸账号 · 3 色 · 56 个 · 低库存 1 色 / 需补 4 个");
  await page.getByPlaceholder("mard").nth(1).fill("F2");
  await page.getByPlaceholder("coco").nth(1).fill("C02");
  await expect(page.getByText("F2 / C02")).toBeVisible();
  await expect(page.getByText("28", { exact: true }).first()).toBeVisible();

  await page.getByText("图纸", { exact: true }).click();
  const enoughPatternRollbackButton = page.getByLabel("库存充足图纸 回退");
  await enoughPatternRollbackButton.click();
  await expect(operationNotice(page)).toContainText("图纸回退待确认");
  await expect(operationNotice(page)).toContainText("库存充足图纸 已进入回退确认，预计恢复 2 色、20 个拼豆；确认前不会恢复库存、修改图纸状态、账号数据或页面草稿。");
  await expect(page.getByLabel("回退图纸确认对话框")).toBeVisible();
  await expect(page.getByText("确认回退「库存充足图纸」？")).toBeVisible();
  await expect(page.getByText("将恢复该图纸上次实际扣减的库存，预计恢复 2 色、20 个拼豆。")).toBeVisible();
  await page.getByLabel("取消回退图纸").click();
  await expect(page.getByLabel("回退图纸确认对话框")).toHaveCount(0);
  await expect(page.getByText("识别成功 · 色号栏 · 2 色 · 已扣减")).toBeVisible();
  await expect(operationNotice(page)).toContainText("图纸回退已取消");
  await expect(operationNotice(page)).toContainText("库存充足图纸 保持已扣减，已关闭回退确认；没有恢复库存、修改图纸状态、账号数据或页面草稿。");
  await enoughPatternRollbackButton.click();
  await expect(page.getByLabel("回退图纸确认对话框")).toBeVisible();
  const confirmRollbackPatternButton = page.getByRole("button", { name: "确认回退图纸库存" });
  const beforePatternRollbackFailure = await snapshotActiveAccountData(page);
  await failNextStateSave(page, "模拟图纸回退保存失败");
  await confirmRollbackPatternButton.click();
  await expect(operationNotice(page)).toContainText("模拟图纸回退保存失败");
  await expect(page.getByLabel("正在处理：保存图纸")).toHaveCount(0);
  await expect(page.getByLabel("回退图纸确认对话框")).toBeVisible();
  await expect(page.getByText("将恢复该图纸上次实际扣减的库存，预计恢复 2 色、20 个拼豆。")).toBeVisible();
  await expect(page.getByText("识别成功 · 色号栏 · 2 色 · 已扣减")).toBeVisible();
  await expect(confirmRollbackPatternButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("取消回退图纸")).not.toHaveAttribute("aria-disabled", "true");
  await expect(enoughPatternRollbackButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.evaluate((storageKey: string) => {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
      activeAccountId?: string;
      dataByAccount?: Record<string, { inventory?: Array<{ mard?: string; count?: number }>; patterns?: Array<{ name?: string; status?: string }> }>;
    };
    const data = saved.dataByAccount?.[saved.activeAccountId as string];
    return {
      f2: data?.inventory?.find((item) => item.mard === "F2")?.count,
      patternStatus: data?.patterns?.find((item) => item.name === "库存充足图纸")?.status,
    };
  }, STORAGE_KEY)).resolves.toEqual({ f2: 28, patternStatus: "deducted" });
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforePatternRollbackFailure);
  await restoreStateSave(page);
  await page.getByLabel("取消回退图纸").click();
  await expect(page.getByLabel("回退图纸确认对话框")).toHaveCount(0);
  await expect(page.getByText("识别成功 · 色号栏 · 2 色 · 已扣减")).toBeVisible();
  await expect(operationNotice(page)).toContainText("图纸回退已取消");
  await expect(operationNotice(page)).toContainText("库存充足图纸 保持已扣减，已关闭回退确认；没有恢复库存、修改图纸状态、账号数据或页面草稿。");
  await enoughPatternRollbackButton.click();
  await expect(page.getByLabel("回退图纸确认对话框")).toBeVisible();
  await confirmRollbackPatternButton.click();
  await expect(page.getByLabel("正在处理：计算回退")).toBeVisible();
  const busyRollbackConfirmButton = page.getByLabel(/^确认回退图纸库存/);
  await expect(busyRollbackConfirmButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyRollbackConfirmButton).toHaveAttribute("aria-label", "确认回退图纸库存，计算中");
  await expect(busyRollbackConfirmButton).toContainText("计算中");
  const busyRollbackCancelButton = page.getByLabel(/^取消回退图纸/);
  await expect(busyRollbackCancelButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyRollbackCancelButton).toHaveAttribute("aria-label", "取消回退图纸，处理中");
  await expect(busyRollbackCancelButton).toContainText("取消");
  await expect(patternActionButton(page, "库存充足图纸", "回退")).toHaveAttribute("aria-disabled", "true");
  await expect(patternActionButton(page, "库存充足图纸", "回退")).toHaveAttribute("aria-label", "库存充足图纸 回退，计算中");
  await expect(patternActionButton(page, "库存充足图纸", "回退")).toContainText("计算中");
  await expect(page.getByText("识别成功 · 色号栏 · 2 色 · 未扣减")).toBeVisible();
  await expect(page.getByLabel("回退图纸确认对话框")).toHaveCount(0);
  await expect(page.getByLabel("正在处理：保存图纸")).toHaveCount(0);
  await expect(page.getByLabel("库存充足图纸 扣减")).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("库存充足图纸 扣减")).toContainText("扣减");
  await expect(enoughPatternRollbackButton).toHaveAttribute("aria-disabled", "true");
  await expect(enoughPatternRollbackButton).toContainText("无需回退");
  await expect(page.getByLabel("库存充足图纸 已扣影响摘要")).toHaveCount(0);
  await expect(page.getByLabel("库存充足图纸 已扣操作提示")).toHaveCount(0);
  await expect(operationNotice(page)).toContainText("已回退图纸");
  await expect(operationNotice(page)).toContainText("已回退 2 色、20 个拼豆");
  await expect(operationNotice(page)).toContainText("仅恢复当前账号库存并将「库存充足图纸」恢复为未扣减，没有切换账号、修改其他图纸或页面草稿。");
  await page.getByText("库存", { exact: true }).click();
  await expect(page.getByLabel("当前账号总览")).toContainText("图纸账号 · 3 色 · 76 个 · 低库存 1 色 / 需补 4 个");

  await page.getByText("图纸", { exact: true }).click();
  await page.getByLabel("库存不足图纸 扣减").click();
  await expect(operationNotice(page)).toContainText("库存不足图纸 已进入扣减预览，将扣减 10 个 · 实扣 6 个 · 扣后库存 70 个；库存不足 1 种 · 共缺 4 个，可强制扣减到 0；确认前不会扣减库存、标记图纸已扣减、修改账号数据或页面草稿。");
  await expect(page.getByLabel("图纸扣减预览")).toContainText("将扣减 10 个 · 实扣 6 个 · 扣后库存 70 个");
  await expect(page.getByLabel("图纸扣减预览")).toContainText("M C5 / C H07 当前 6 · 需 10 · 扣后 0");
  await expect(page.getByText("库存不足 1 种 · 共缺 4 个，可强制扣减到 0。")).toBeVisible();
  await expect(page.getByText("补齐后当前账号库存 80 个。")).toBeVisible();
  await expect(page.getByText("M C5 / C H07 缺 4", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "确认扣减图纸库存" })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByRole("button", { name: "确认扣减图纸库存" })).toHaveAttribute("aria-label", "确认扣减图纸库存，先补缺口");
  await expect(page.getByRole("button", { name: "确认扣减图纸库存" })).toContainText("先补缺口");
  await expect(page.getByRole("button", { name: "填入图纸缺口到批量输入" })).toContainText("补齐缺口");
  await page.getByRole("button", { name: "填入图纸缺口到批量输入" }).click();
  await expect(page.getByLabel("图纸扣减对话框")).toHaveCount(0);
  await expect(operationNotice(page)).toContainText("已填入缺口");
  await expect(operationNotice(page)).toContainText("库存不足图纸 · 已生成 1 种、共 4 个缺少拼豆的批量补库存记录。");
  await expect(operationNotice(page)).toContainText("仅更新批量输入，库存数量未改变；批量应用后才会补齐库存。");
  await expect(operationNotice(page)).toContainText("批量应用后当前账号库存 80 个。");
  await expect(page.getByLabel("当前账号总览")).toContainText("图纸账号 · 3 色 · 76 个 · 低库存 1 色 / 需补 4 个");
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 4");
  await expect(batchDeltaInput(page)).toHaveValue("");

  await page.getByText("图纸", { exact: true }).click();
  await page.getByLabel("库存不足图纸 扣减").click();
  await expect(page.getByText("库存不足 1 种 · 共缺 4 个，可强制扣减到 0。")).toBeVisible();
  await expect(page.getByRole("button", { name: "确认扣减图纸库存" })).toContainText("先补缺口");
  await expect(page.getByRole("button", { name: "强制扣减图纸库存到零" })).toHaveAttribute("aria-label", "强制扣减图纸库存到零，数量强制扣减");
  await expect(page.getByRole("button", { name: "强制扣减图纸库存到零" })).toContainText("数量强制扣减");
  await page.getByRole("button", { name: "强制扣减图纸库存到零" }).click();
  await expect(page.getByLabel("正在处理：计算扣减")).toBeVisible();
  const busyForceDeductButton = page.getByLabel(/^强制扣减图纸库存到零/);
  await expect(busyForceDeductButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyForceDeductButton).toHaveAttribute("aria-label", "强制扣减图纸库存到零，计算中");
  await expect(busyForceDeductButton).toContainText("计算中");
  const busyPatternDialogShortageFillButton = page.getByLabel(/^填入图纸缺口到批量输入/);
  await expect(busyPatternDialogShortageFillButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyPatternDialogShortageFillButton).toHaveAttribute("aria-label", "填入图纸缺口到批量输入，处理中");
  await expect(busyPatternDialogShortageFillButton).toContainText("处理中");
  await expect(page.getByRole("button", { name: "确认扣减图纸库存" })).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByText("识别成功 · 按格取色 · 1 色 · 已扣减")).toBeVisible();
  await expect(page.getByLabel("库存不足图纸 已扣影响摘要")).toContainText("已扣 6 个 · M C5 / C H07 扣 6");
  await expect(page.getByLabel("库存不足图纸 已扣操作提示")).toContainText("该图纸已扣减库存，可回退；再次扣减或重新识别需先回退。");
  await expect(operationNotice(page)).toContainText("已强制扣减");
  await expect(operationNotice(page)).toContainText("已扣减 1 色、6 个拼豆");
  await expect(operationNotice(page)).toContainText("仅扣减当前账号库存并将「库存不足图纸」标记为已扣减，没有切换账号、修改其他图纸或页面草稿。");
  await expect(page.getByLabel("正在处理：保存图纸")).toHaveCount(0);
  await page.getByText("库存", { exact: true }).click();
  await expect(page.getByLabel("当前账号总览")).toContainText("图纸账号 · 3 色 · 70 个 · 低库存 1 色 / 需补 10 个");
  await getQueryClearButton(page).click();
  await expect(page.getByText("请选择或输入 MARD/COCO 色号")).toBeVisible();
  await page.getByPlaceholder("mard").nth(1).fill("C5");
  await expect(page.getByText("C5 / H07")).toBeVisible();
  await expect(page.getByText("0", { exact: true }).first()).toBeVisible();
  await expect(page.getByLabel("查询颜色图纸需求")).toContainText("当前未被未扣减图纸使用");
  await expect(page.getByLabel("填入查询颜色图纸缺口到批量输入")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("填入查询颜色图纸缺口到批量输入")).toContainText("无需补图纸");

  await page.getByText("图纸", { exact: true }).click();
  await page.getByLabel("库存不足图纸 回退").click();
  await expect(page.getByLabel("回退图纸确认对话框")).toBeVisible();
  await expect(page.getByText("将恢复该图纸上次实际扣减的库存，预计恢复 1 色、6 个拼豆。")).toBeVisible();
  await page.getByRole("button", { name: "确认回退图纸库存" }).click();
  await expect(page.getByLabel("正在处理：计算回退")).toBeVisible();
  await expect(page.getByText("识别成功 · 按格取色 · 1 色 · 未扣减")).toBeVisible();
  await expect(page.getByLabel("回退图纸确认对话框")).toHaveCount(0);
  await expect(page.getByLabel("库存不足图纸 已扣影响摘要")).toHaveCount(0);
  await expect(page.getByLabel("库存不足图纸 已扣操作提示")).toHaveCount(0);
  await expect(operationNotice(page)).toContainText("已回退图纸");
  await expect(operationNotice(page)).toContainText("已回退 1 色、6 个拼豆");
  await expect(operationNotice(page)).toContainText("仅恢复当前账号库存并将「库存不足图纸」恢复为未扣减，没有切换账号、修改其他图纸或页面草稿。");
  await expect(page.getByLabel("正在处理：保存图纸")).toHaveCount(0);
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));
  await page.getByText("库存", { exact: true }).click();
  await expect(page.getByLabel("当前账号总览")).toContainText("图纸账号 · 3 色 · 76 个 · 低库存 1 色 / 需补 4 个");
  await getQueryClearButton(page).click();
  await page.getByRole("textbox", { name: "低库存补货目标" }).fill("8");
  await page.getByPlaceholder("mard").nth(1).fill("C5");
  await expect(page.getByText("C5 / H07")).toBeVisible();
  await expect(page.getByText("6", { exact: true }).first()).toBeVisible();
  await expect(page.getByLabel("查询颜色图纸需求")).toContainText("1 张未扣减图纸共需 10 个");
  await expect(page.getByLabel("查询颜色图纸需求")).toContainText("按全部制作还缺 4 个 · 1 张单独制作会缺");
  await expect(page.getByLabel("查询颜色图纸需求")).toContainText("库存不足图纸 需 10 个 · 单张缺 4");
  await expect(page.getByLabel("查询颜色结果")).toContainText("补货选择：补货目标需补 2 个，图纸缺口需补 4 个；若要做完相关图纸，点“补图纸”。");
  await expect(page.getByLabel("填入查询颜色图纸缺口到批量输入")).not.toHaveAttribute("aria-disabled", "true");
  await page.getByLabel("填入查询颜色图纸缺口到批量输入").click();
  await expect(operationNotice(page)).toContainText("已填入图纸缺口");
  await expect(operationNotice(page)).toContainText("M C5 / C H07 按当前未扣减图纸还缺 4 个。");
  await expect(operationNotice(page)).toContainText("仅更新批量输入，库存数量未改变；批量应用后才会补齐库存。");
  await expect(operationNotice(page)).toContainText("批量应用后当前账号库存 80 个。");
  await expect(batchCodesInput(page)).toHaveValue("C5 H07 4");
  await expect(batchDeltaInput(page)).toHaveValue("");
  await expect(page.getByLabel("批量预览")).toContainText("将处理 1 种，合计 +4");

  await page.getByText("图纸", { exact: true }).click();
  const beforePatternExportFailure = await snapshotActiveAccountData(page);
  await failNextBrowserDownload(page, "模拟图纸导出下载失败");
  await page.getByLabel("库存充足图纸 导出").click();
  await expect(operationNotice(page)).toContainText("准备图纸文件");
  await expect(operationNotice(page)).toContainText("模拟图纸导出下载失败");
  await expect(page.getByLabel("正在处理：准备图纸文件")).toHaveCount(0);
  await expect(page.getByLabel("库存充足图纸 导出")).not.toHaveAttribute("aria-disabled", "true");
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforePatternExportFailure);
  await restoreBrowserDownload(page);
  const patternDownloadPromise = page.waitForEvent("download");
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-file-stage-delay-ms", "450"));
  await page.getByLabel("库存充足图纸 导出").click();
  await expect(operationNotice(page)).toContainText("图纸导出已开始");
  await expect(operationNotice(page)).toContainText("库存充足图纸 的图纸 Excel 已开始生成，包含 2 色用量");
  await expect(operationNotice(page)).toContainText("导出只生成文件，不会修改库存、图纸或账号数据，完成或失败都会提示。");
  await expect(page.getByLabel("正在处理：生成图纸表")).toBeVisible();
  await expect(page.getByLabel("正在处理：生成图纸表")).toHaveAttribute("role", "progressbar");
  await expect(page.getByText("图纸账号 · 其他操作已锁定，完成或失败都会提示；请留在当前页面。")).toBeVisible();
  const busyPatternExportButton = page.getByLabel(/^库存充足图纸 导出/);
  await expect(busyPatternExportButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyPatternExportButton).toHaveAttribute("aria-label", "库存充足图纸 导出，生成中");
  await expect(busyPatternExportButton).toContainText("生成中");
  await expect(page.getByLabel("库存充足图纸 明细")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("库存充足图纸 明细")).toContainText("明细");
  await expect(page.getByLabel(/^库存不足图纸 删除/)).toHaveAttribute("aria-disabled", "true");
  const patternDownload = await patternDownloadPromise;
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-file-stage-delay-ms"));
  expect(patternDownload.suggestedFilename()).toBe("pattern_库存充足图纸.xlsx");
  const patternDownloadPath = await patternDownload.path();
  expect(patternDownloadPath).toBeTruthy();
  const patternWorkbook = XLSX.read(readFileSync(patternDownloadPath ?? ""), { type: "buffer" });
  const patternRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(patternWorkbook.Sheets["图纸用量"], { defval: "" });
  expect(patternRows).toEqual([
    { mard: "B2", coco: "F08", 数量: 8, color: "#64F343" },
    { mard: "F2", coco: "C02", 数量: 12, color: "#F73D48" },
  ]);
  await expect(operationNotice(page)).toContainText("导出图纸 Excel 完成");
  await expect(operationNotice(page)).toContainText("库存充足图纸 · 2 色、20 个图纸用量；只生成图纸 Excel 文件，没有修改库存、图纸、账号数据或页面草稿。");

  await page.getByLabel("库存不足图纸 删除").click();
  await expect(operationNotice(page)).toContainText("图纸删除待确认");
  await expect(operationNotice(page)).toContainText("库存不足图纸 已进入删除确认，将删除 1 色、10 个图纸用量；确认前图纸仍保留，不会扣减或回退库存，也不会修改账号数据或页面草稿。");
  await expect(page.getByLabel("删除图纸确认对话框")).toBeVisible();
  await expect(page.getByText("确认删除「库存不足图纸」？")).toBeVisible();
  await expect(page.getByText("将删除 1 色图纸用量；库存数量不会扣减或回退，已扣减图纸删除后也不会自动恢复库存。")).toBeVisible();
  await page.getByLabel("取消删除图纸").click();
  await expect(page.getByLabel("删除图纸确认对话框")).toHaveCount(0);
  await expect(operationNotice(page)).toContainText("图纸删除已取消");
  await expect(operationNotice(page)).toContainText("库存不足图纸 已保留，已关闭删除确认；没有删除图纸、扣减或回退库存，也没有修改账号数据或页面草稿。");
  await expect(page.getByLabel("库存不足图纸 删除")).toBeVisible();
  await page.getByLabel("库存不足图纸 删除").click();
  await expect(page.getByLabel("删除图纸确认对话框")).toBeVisible();
  const deletePatternButton = page.getByRole("button", { name: "确认删除图纸" });
  const beforePatternDeleteFailure = await snapshotActiveAccountData(page);
  await failNextStateSave(page, "模拟图纸删除保存失败");
  await deletePatternButton.click();
  await expect(operationNotice(page)).toContainText("模拟图纸删除保存失败");
  await expect(page.getByLabel("正在处理：保存图纸")).toHaveCount(0);
  await expect(page.getByLabel("删除图纸确认对话框")).toBeVisible();
  await expect(page.getByText("确认删除「库存不足图纸」？")).toBeVisible();
  await expect(page.getByText("将删除 1 色图纸用量；库存数量不会扣减或回退，已扣减图纸删除后也不会自动恢复库存。")).toBeVisible();
  await expect(deletePatternButton).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("取消删除图纸")).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByLabel("库存不足图纸 删除")).toBeVisible();
  await expect(page.evaluate((storageKey: string) => {
    const saved = JSON.parse(window.localStorage.getItem(storageKey) ?? "{}") as {
      activeAccountId?: string;
      dataByAccount?: Record<string, { patterns?: Array<{ name?: string }> }>;
    };
    const data = saved.dataByAccount?.[saved.activeAccountId as string];
    return data?.patterns?.map((item) => item.name).sort();
  }, STORAGE_KEY)).resolves.toEqual(["库存不足图纸", "库存充足图纸"]);
  await expect(snapshotActiveAccountData(page)).resolves.toEqual(beforePatternDeleteFailure);
  await restoreStateSave(page);
  await page.getByLabel("取消删除图纸").click();
  await expect(page.getByLabel("删除图纸确认对话框")).toHaveCount(0);
  await expect(operationNotice(page)).toContainText("图纸删除已取消");
  await expect(operationNotice(page)).toContainText("库存不足图纸 已保留，已关闭删除确认；没有删除图纸、扣减或回退库存，也没有修改账号数据或页面草稿。");
  await expect(page.getByLabel("库存不足图纸 删除")).toBeVisible();
  await page.getByLabel("库存不足图纸 删除").click();
  await expect(page.getByLabel("删除图纸确认对话框")).toBeVisible();
  await page.evaluate(() => window.localStorage.setItem("bead-count/test-busy-stage-delay-ms", "450"));
  await deletePatternButton.click();
  await expect(page.getByLabel("正在处理：计算删除")).toBeVisible();
  const busyPatternCardDeleteButton = page.getByLabel("库存不足图纸 删除，计算中");
  await expect(busyPatternCardDeleteButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyPatternCardDeleteButton).toContainText("计算中");
  const busyDeletePatternButton = page.getByLabel(/^确认删除图纸/);
  await expect(busyDeletePatternButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyDeletePatternButton).toHaveAttribute("aria-label", "确认删除图纸，计算中");
  await expect(busyDeletePatternButton).toContainText("计算中");
  const busyPatternDeleteCancelButton = page.getByLabel(/^取消删除图纸/);
  await expect(busyPatternDeleteCancelButton).toHaveAttribute("aria-disabled", "true");
  await expect(busyPatternDeleteCancelButton).toHaveAttribute("aria-label", "取消删除图纸，处理中");
  await expect(busyPatternDeleteCancelButton).toContainText("取消");
  await expect(operationNotice(page)).toContainText("图纸已删除");
  await expect(operationNotice(page)).toContainText("库存不足图纸 · 已删除 1 色、10 个图纸用量；没有扣减或回退库存，也没有修改账号数据或页面草稿。");
  await expect(page.getByLabel("正在处理：保存图纸")).toHaveCount(0);
  await expect(page.getByLabel("库存不足图纸 删除")).toHaveCount(0);
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-busy-stage-delay-ms"));
  await page.evaluate(() => window.localStorage.removeItem("bead-count/test-save-delay-ms"));

  await page.evaluate(({ storageKey, state }) => {
    window.localStorage.setItem(storageKey, JSON.stringify(state));
  }, { storageKey: STORAGE_KEY, state: longPatternShortageState });
  await page.goto("/");
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("长缺口图纸")).toBeVisible();
  await expect(page.getByText("库存不足 8 种 · 共缺 48 个 · M A1 / C E02 缺 6", { exact: true })).toBeVisible();
  await page.getByLabel("长缺口图纸 扣减").click();
  await expect(page.getByLabel("图纸扣减对话框")).toBeVisible();
  await expect(page.getByLabel("图纸扣减预览")).toContainText("还有 4 种颜色未展开，确认后会一并扣减。");
  await expect(page.getByText("库存不足 8 种 · 共缺 48 个，可强制扣减到 0。")).toBeVisible();
  await expect(page.getByText("补齐后当前账号库存 48 个。")).toBeVisible();
  await expect(page.getByText("M A1 / C E02 缺 6", { exact: true })).toBeVisible();
  await expect(page.getByText("M A5 / C D03 缺 6", { exact: true })).toBeVisible();
  await expect(page.getByText("还有 3 种缺口未展开，补齐缺口按钮会一并填入。")).toBeVisible();
  await page.getByRole("button", { name: "填入图纸缺口到批量输入" }).click();
  await expect(operationNotice(page)).toContainText("已填入缺口");
  await expect(operationNotice(page)).toContainText("长缺口图纸 · 已生成 8 种、共 48 个缺少拼豆的批量补库存记录。");
  await expect(operationNotice(page)).toContainText("仅更新批量输入，库存数量未改变；批量应用后才会补齐库存。");
  await expect(operationNotice(page)).toContainText("批量应用后当前账号库存 48 个。");
  await expect(batchCodesInput(page)).toHaveValue([
    "A1 E02 6",
    "A2 E01 6",
    "A3 E05 6",
    "A4 E07 6",
    "A5 D03 6",
    "A6 D05 6",
    "A7 D08 6",
    "A8 E08 6",
  ].join("\n"));

  await page.evaluate(({ storageKey, state }) => {
    window.localStorage.setItem(storageKey, JSON.stringify(state));
  }, { storageKey: STORAGE_KEY, state: longPatternDeductState });
  await page.goto("/");
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("长扣减图纸")).toBeVisible();
  await expect(page.getByText("库存充足", { exact: true })).toBeVisible();
  await expect(page.getByText("可按图纸名称、MARD 或 COCO 色号搜索图纸，并可和全部、充足、缺口、已扣减筛选叠加；不会修改图纸、库存、账号数据或页面草稿。")).toBeVisible();
  await page.getByLabel("长扣减图纸 扣减").click();
  await expect(page.getByLabel("图纸扣减预览")).toContainText("将扣减 48 个 · 实扣 48 个 · 扣后库存 32 个");
  await expect(page.getByLabel("图纸扣减预览")).toContainText("还有 4 种颜色未展开，确认后会一并扣减。");
  await page.getByRole("button", { name: "确认扣减图纸库存" }).click();
  await expect(page.getByText("识别成功 · 按格取色 · 8 色 · 已扣减")).toBeVisible();
  await expect(page.getByLabel("长扣减图纸 已扣影响摘要")).toContainText(
    "已扣 48 个 · M A1 / C E02 扣 6、M A2 / C E01 扣 6，另有 6 色已扣",
  );
  await expect(page.getByLabel("长扣减图纸 已扣操作提示")).toContainText("该图纸已扣减库存，可回退；再次扣减或重新识别需先回退。");

  await page.screenshot({
    path: path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-pattern-actions.png`),
    fullPage: true,
  });

  writeFileSync(
    path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-pattern-actions-report.json`),
    `${JSON.stringify({
      project: testInfo.project.name,
      checked: [
        "pattern detail action entry through UI",
        "pattern list shows recognition method labels",
        "pattern list shows recognition method and confidence",
        "pattern list shows total bead usage before opening detail",
        "pattern list shows stock readiness before opening the action dialog",
        "pattern list shows first missing color and amount before opening the action dialog",
        "pattern list shows total missing bead count before opening the action dialog",
        "pattern readiness filters show all, ready, shortage, deducted, and empty states",
        "pattern filter summary shows filtered pattern count and total bead usage",
        "pattern filter summary shows combined shortage for currently visible patterns",
        "pattern filter summary shows inventory total after filling combined shortage",
        "pattern filter summary shows combined readiness when visible patterns can be made together",
        "pattern filter summary excludes deducted and unavailable patterns from combined shortage",
        "combined pattern shortage can be copied into batch inventory input",
        "combined pattern shortage copy returns to inventory batch input",
        "combined pattern shortage start notice explains batch draft generation and unchanged data",
        "combined pattern shortage copy notice summarizes filtered pattern count and missing bead total",
        "combined pattern shortage copy notice shows inventory total after filling shortage",
        "combined pattern shortage fill is disabled when current pattern filter has no shortage",
        "pattern search scope hint explains searchable fields and filter stacking",
        "pattern list search narrows cards by pattern name",
        "pattern list search narrows cards by recognized COCO code",
        "pattern list search combines with readiness filters",
        "pattern search result cards show the matched pattern name or color source",
        "pattern list search empty state is explicit",
        "pattern empty states suggest clear or restore next actions",
        "pattern list search can be cleared",
        "pattern search clear notice confirms only pattern search is cleared",
        "pattern search clear keeps pattern and inventory input drafts unchanged",
        "pattern filter and search restore notice confirms only list view is restored",
        "pattern filter and search restore keeps pattern and inventory input drafts unchanged",
        "pattern detail rows show current stock and shortage",
        "pattern detail summary shows total usage and stock readiness",
        "pattern detail summary shows recognition method and confidence",
        "full-screen pattern header shows recognition method and confidence",
        "pattern detail summary shows inventory total after filling shortage",
        "batch inventory preview shows related undeducted pattern demand before pattern actions",
        "batch inventory preview names related undeducted pattern before pattern actions",
        "batch inventory preview groups related patterns by post-apply readiness",
        "pattern detail shortage action fills batch replenishment input",
        "pattern detail rows use natural MARD sorting",
        "pattern detail open notice confirms stock status and unchanged inventory",
        "pattern detail close notice confirms pattern and inventory are unchanged",
        "pattern zoom open notice confirms pattern and inventory are unchanged while viewing",
        "pattern zoom close notice confirms pattern and inventory are unchanged",
        "pattern detail rows can fill inventory edit inputs",
        "pattern detail inventory edit notice includes current stock",
        "pattern detail inventory edit also updates the query result",
        "query result shows selected color demand from active patterns",
        "query result excludes deducted patterns from active demand",
        "query result pattern shortage fill is disabled when the selected color has no active pattern shortage",
        "query result pattern shortage can be copied into batch inventory input",
        "query result pattern shortage fill closes pending color suggestions",
        "query result pattern shortage copy notice summarizes the selected color and missing bead total",
        "query result pattern shortage copy notice shows inventory total after filling shortage",
        "pattern detail modal exposes a stable label",
        "pattern deduct action and dialog are labelled as deduct instead of select",
        "pattern action dialog exposes explicit normal deduct, fill-shortage, and force-deduct labels",
        "pattern action and delete confirmation dialogs expose stable labels",
        "available pattern enables deduct and disables rollback",
        "normal pattern deduct through UI",
        "pattern deduct start notice confirms inventory, pattern status, account data, and page drafts stay unchanged before confirmation",
        "pattern deduct completion summarizes affected colors and bead totals",
        "pattern list shows deducted impact summary after normal deduct",
        "deducted pattern card explains rollback-first recovery before repeat deduct or re-recognition",
        "account list shows deducted pattern totals after pattern deduct",
        "pattern action cancel closes dialog without deducting inventory",
        "pattern action cancel notice confirms retained available pattern, unchanged inventory, accounts, and page drafts",
        "pattern deduct save failure keeps action dialog and restores inventory",
        "pattern deduct save failure preserves active account data snapshot",
        "pattern deduct controls recover after save failure",
        "pattern deduct cancel works after save failure",
        "pattern deduct cancel notice works after save failure",
        "pattern deduct succeeds after save failure retry",
        "pattern deduct shows busy state while local persistence is pending",
        "pattern deduct confirm button is disabled while local persistence is pending",
        "pattern action cancel button is disabled while local persistence is pending",
        "pattern action cancel explains save busy state",
        "pattern detail and zoom entry points are disabled while local persistence is pending",
        "pattern zoom button is disabled while local persistence is pending",
        "pattern zoom button explains global busy state during pattern save",
        "pattern detail close button is disabled while local persistence is pending",
        "pattern detail close button explains global busy state during pattern save",
        "pattern detail inventory edit button is disabled while local persistence is pending",
        "pattern detail inventory edit button explains global busy state during pattern save",
        "pattern detail shortage fill button is disabled while local persistence is pending",
        "pattern detail shortage fill button explains global busy state during pattern save",
        "pattern rollback button is disabled while local persistence is pending",
        "pattern rollback button explains global busy state during pattern save",
        "pattern export button is disabled while local persistence is pending",
        "pattern export button explains global busy state during pattern save",
        "pattern delete button is disabled while local persistence is pending",
        "pattern delete button explains global busy state during pattern save",
        "pattern detail shortage fill explains global busy state",
        "available pattern action buttons explain global busy state",
        "available pattern action buttons show their active labels",
        "deducted pattern disables repeat deduct and rerun while enabling rollback",
        "pattern rollback through UI",
        "pattern rollback confirmation previews restored inventory",
        "pattern rollback start notice summarizes restored inventory and unchanged inventory, pattern state, accounts, and page drafts before confirmation",
        "pattern rollback cancel closes confirmation without changing inventory",
        "pattern rollback cancel notice confirms retained deducted pattern, unchanged inventory, accounts, and page drafts",
        "pattern rollback completion summarizes restored colors and bead totals",
        "pattern deducted summary clears after rollback",
        "pattern deducted summary caps long lists and summarizes hidden deducted colors",
        "pattern rollback save failure keeps deducted state and inventory",
        "pattern rollback save failure preserves active account data snapshot",
        "pattern rollback controls recover after save failure",
        "pattern rollback cancel works after save failure",
        "pattern rollback cancel notice works after save failure",
        "pattern rollback succeeds after save failure retry",
        "pattern rollback shows busy state while local persistence is pending",
        "pattern rollback confirm button is disabled while local persistence is pending",
        "pattern rollback confirm button explains save busy state",
        "pattern rollback cancel button is disabled while local persistence is pending",
        "pattern rollback cancel explains save busy state",
        "rolled back pattern re-enables deduct and disables rollback",
        "shortage explanation through UI",
        "pattern action dialog previews deduction totals",
        "pattern action dialog caps long deduction previews and summarizes hidden colors",
        "pattern deduct dialog explains confirmation will update inventory and mark deducted",
        "pattern deduct dialog labels disabled normal deduct while shortages remain",
        "pattern action dialog rows use natural MARD sorting",
        "pattern workbook rows use natural MARD sorting",
        "shortage dialog shows total missing bead count",
        "shortage dialog shows inventory total after filling shortage",
        "shortage dialog caps long lists and summarizes hidden missing colors",
        "shortage can be copied into batch inventory input",
        "shortage copy closes dialog and returns to inventory batch input",
        "shortage copy start notice explains batch draft generation and unchanged data",
        "shortage copy notice summarizes pattern name and total missing bead count",
        "shortage copy notice shows inventory total after filling shortage",
        "force pattern deduct clamps missing inventory through UI",
        "force pattern deduct button is disabled while local persistence is pending",
        "force pattern deduct dialog explains save busy state",
        "pattern list shows forced deduct impact summary",
        "forced pattern rollback restores only the actually deducted inventory",
        "pattern workbook download through UI",
        "pattern workbook downloaded content matches selected pattern beads",
        "pattern export start notice explains selected pattern scope and unchanged data",
        "pattern export shows busy progress and disables duplicate export while preparing workbook",
        "pattern export disables other pattern actions while preparing workbook",
        "pattern export completion summarizes exported colors and bead totals",
        "pattern export completion confirms only a pattern Excel file is generated and inventory, patterns, accounts, and page drafts stay unchanged",
        "pattern export download failure shows error notice and clears busy state",
        "pattern export download failure preserves active account data snapshot",
        "pattern export button recovers after download failure",
        "pattern export succeeds after download failure retry",
        "pattern delete confirmation through UI",
        "pattern delete confirmation exposes an explicit confirm label",
        "pattern delete confirmation previews removed usage and confirms inventory will not be deducted or restored",
        "pattern delete start notice summarizes removed usage and confirms the pattern, inventory, accounts, and page drafts stay unchanged before confirmation",
        "pattern delete cancel closes confirmation without deleting the pattern",
        "pattern delete cancel notice confirms retained pattern, unchanged inventory, accounts, and page drafts",
        "pattern delete save failure keeps confirmation open and restores pattern list",
        "pattern delete save failure preserves active account data snapshot",
        "pattern delete controls recover after save failure",
        "pattern delete cancel works after save failure",
        "pattern delete succeeds after save failure retry",
        "pattern delete shows busy state while local persistence is pending",
        "pattern delete confirm button is disabled while local persistence is pending",
        "pattern delete confirm button explains save busy state",
        "pattern delete cancel button is disabled while local persistence is pending",
        "pattern delete cancel explains save busy state",
        "pattern delete completion summarizes removed usage and confirms inventory, accounts, and page drafts stay unchanged",
        "visible completion notices after pattern actions",
      ],
      dialogMessages,
      downloadContent: {
        patternWorkbook: {
          fileName: patternDownload.suggestedFilename(),
          rows: patternRows,
        },
      },
    }, null, 2)}\n`,
  );
});
