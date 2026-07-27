import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";
import { createBackupZipBase64 } from "../src/lib/files";

const STORAGE_KEY = "bead-count/state/v1";
const UI_ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases", "ui");
const GENERATED_LEGEND_PATTERN_PATH = path.join(
  process.cwd(),
  "docs",
  "test-cases",
  "patterns",
  "generated-legend-priority-pattern.jpg",
);
const GENERATED_GRID_PATTERN_PATH = path.join(
  process.cwd(),
  "docs",
  "test-cases",
  "patterns",
  "generated-grid-pattern.jpg",
);
const WEB_IMPORT_BACKUP_PATH = path.join(UI_ARTIFACT_DIR, "web-import-backup.zip");
const TEST_PATTERN_IMAGE_URI = `data:image/jpeg;base64,${readFileSync(
  GENERATED_LEGEND_PATTERN_PATH,
  "base64",
)}`;
const TEST_GRID_PATTERN_IMAGE_URI = `data:image/jpeg;base64,${readFileSync(GENERATED_GRID_PATTERN_PATH, "base64")}`;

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

const seedPageState = async (page: Page, state: typeof seededState | typeof emptyState | typeof patternActionState) => {
  await page.addInitScript(({ key, value }) => {
    window.localStorage.setItem(key, JSON.stringify(value));
  }, { key: STORAGE_KEY, value: state });
};

const operationNotice = (page: Page) => page.getByLabel("操作通知", { exact: true });

test.beforeAll(() => {
  mkdirSync(UI_ARTIFACT_DIR, { recursive: true });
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
  );
  writeFileSync(WEB_IMPORT_BACKUP_PATH, Buffer.from(base64, "base64"));
});

test("inventory, query, patterns, data, and accounts render without layout regressions", async ({ page }, testInfo) => {
  await seedPageState(page, seededState);
  const consoleErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") {
      consoleErrors.push(message.text());
    }
  });
  page.on("pageerror", (error) => {
    consoleErrors.push(error.message);
  });

  await page.goto("/");
  await expect(page.getByText("拼豆库存", { exact: true })).toBeVisible();
  await expect(page.getByText("主账号 · 3 色 · 195 个")).toBeVisible();
  await expect(page.getByText("F2", { exact: true })).toBeVisible();
  await expect(page.getByText("100", { exact: true }).first()).toBeVisible();

  await page.getByPlaceholder("mard").nth(1).fill("F2");
  await expect(page.getByText("F2 / C02")).toBeVisible();
  await expect(page.getByText("100", { exact: true }).first()).toBeVisible();

  await page.screenshot({
    path: path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-inventory.png`),
    fullPage: true,
  });

  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("选择图片并识别")).toBeVisible();
  await expect(page.getByText("优先级测试图纸")).toBeVisible();
  await expect(page.getByText("识别成功 · 2 色 · 未扣减")).toBeVisible();
  await page.getByText("明细", { exact: true }).click();
  await expect(page.getByText("已优先读取图纸色号用量栏；未使用豆子颜色估算。")).toBeVisible();
  await expect(page.getByText("M F2 / C C02")).toBeVisible();
  await page.getByLabel("优先级测试图纸 打开全屏").click();
  const zoomModal = page.getByLabel("全屏图纸", { exact: true });
  await expect(zoomModal).toBeVisible();
  await expect(zoomModal.getByText("优先级测试图纸")).toBeVisible();
  await page.getByLabel("关闭全屏图纸").click();
  await page.getByLabel("关闭图纸明细").click();

  await page.getByText("数据", { exact: true }).click();
  await expect(page.getByText("导出库存 Excel")).toBeVisible();
  await expect(page.getByText("导出完整数据备份")).toBeVisible();
  await expect(page.getByText("导入完整数据到当前账号")).toBeVisible();
  const inventoryDownloadPromise = page.waitForEvent("download");
  await page.getByText("导出库存 Excel").click();
  const inventoryDownload = await inventoryDownloadPromise;
  expect(inventoryDownload.suggestedFilename()).toMatch(/^bead_inventory_\d+\.xlsx$/);
  await expect(operationNotice(page)).toContainText("导出库存 Excel 完成");
  const backupDownloadPromise = page.waitForEvent("download");
  await page.getByText("导出完整数据备份").click();
  const backupDownload = await backupDownloadPromise;
  expect(backupDownload.suggestedFilename()).toMatch(/^bead_count_backup_\d+\.zip$/);
  await expect(operationNotice(page)).toContainText("导出完整数据备份完成");

  await page.getByText("账号", { exact: true }).click();
  await expect(page.getByText("主账号", { exact: true })).toBeVisible();
  await expect(page.getByText("备用账号", { exact: true })).toBeVisible();
  await page.getByText("备用账号", { exact: true }).click();
  await expect(operationNotice(page)).toContainText("账号已切换");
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
        "query by MARD",
        "pattern list and detail modal",
        "pattern full-screen zoom modal",
        "recognition method note",
        "data import/export controls",
        "inventory workbook download through UI",
        "full backup download through UI",
        "account switching",
      ],
      consoleErrors,
    }, null, 2)}\n`,
  );
  expect(consoleErrors).toEqual([]);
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

  await page.getByPlaceholder("mard").first().fill("F2");
  await page.getByPlaceholder("数量，负数为删").fill("25");
  await page.getByText("应用", { exact: true }).click();
  await expect(page.getByText("默认账号 · 1 色 · 25 个")).toBeVisible();
  await expect(operationNotice(page)).toContainText("库存已更新");
  await expect(operationNotice(page)).toContainText("已处理 1 种拼豆。");

  await page.getByPlaceholder("mard").first().fill("");
  await page.getByPlaceholder("coco").first().fill("F08");
  await page.getByPlaceholder("数量，负数为删").fill("5");
  await page.getByText("应用", { exact: true }).click();
  await expect(page.getByText("默认账号 · 2 色 · 30 个")).toBeVisible();

  await page.getByPlaceholder("coco").first().fill("F08");
  await page.getByPlaceholder("数量，负数为删").fill("-50");
  await page.getByText("应用", { exact: true }).click();
  await expect(page.getByText("默认账号 · 2 色 · 25 个")).toBeVisible();
  await page.getByPlaceholder("coco").nth(1).fill("F08");
  await expect(page.getByText("B2 / F08")).toBeVisible();
  await expect(page.getByText("0", { exact: true }).first()).toBeVisible();

  await page.getByPlaceholder("每行一种颜色，例如：\nA01 C01\nA02,C02").fill("B2 F08\nC5 H07");
  await page.getByPlaceholder("每种同增删数量").fill("10");
  await page.getByText("批量应用", { exact: true }).click();
  await expect(page.getByText("默认账号 · 3 色 · 45 个")).toBeVisible();

  await page.getByPlaceholder("coco").nth(1).fill("F08");
  await expect(page.getByText("B2 / F08")).toBeVisible();
  await expect(page.getByText("10", { exact: true }).first()).toBeVisible();

  await page.getByText("账号", { exact: true }).click();
  await page.getByPlaceholder("新账号名称").fill("新账号");
  await page.getByText("创建并切换", { exact: true }).click();
  await expect(operationNotice(page)).toContainText("账号已创建");
  await expect(page.getByText("新账号 · 0 色 · 0 个")).toBeVisible();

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
        "visible completion notice after inventory edit",
        "COCO-only single inventory add through UI",
        "negative inventory edit clamps through UI",
        "batch inventory add through UI",
        "COCO query through UI",
        "account creation and switch through UI",
      ],
      dialogMessages,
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
  await page.getByPlaceholder("图纸名称").fill("Web 导入图纸");
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByText("选择图片并识别", { exact: true }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles(GENERATED_LEGEND_PATTERN_PATH);

  await expect(page.getByText("Web 导入图纸")).toBeVisible();
  await expect(page.getByText("识别成功 · 5 色 · 未扣减")).toBeVisible();
  await expect(operationNotice(page)).toContainText("Web 导入图纸 识别成功");
  await page.getByLabel("Web 导入图纸 明细").click();
  await expect(page.getByText("已优先读取图纸色号用量栏；未使用豆子颜色估算。")).toBeVisible();
  await expect(page.getByText("M F2 / C C02")).toBeVisible();
  await expect(page.getByText("12", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("M H7 / C B09")).toBeVisible();
  await page.getByLabel("关闭图纸明细").click();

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
        "generated JPEG pattern imports into pattern management",
        "browser base64 recognition completes through the UI",
        "legend-usage recognition note is shown after import",
        "recognized bead counts are visible in pattern detail",
        "visible completion notice after pattern image import",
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
  const fileChooserPromise = page.waitForEvent("filechooser");
  await page.getByText("导入完整数据到当前账号", { exact: true }).click();
  const fileChooser = await fileChooserPromise;
  await fileChooser.setFiles(WEB_IMPORT_BACKUP_PATH);

  await expect(operationNotice(page)).toContainText("数据已导入");
  await expect(page.getByText("备用账号 · 3 色 · 27 个")).toBeVisible();
  await page.getByText("库存", { exact: true }).click();
  await expect(page.getByText("H7", { exact: true })).toBeVisible();
  await expect(page.getByText("F2", { exact: true })).toBeVisible();
  await expect(page.getByText("B2", { exact: true })).toBeVisible();

  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("备份导入图纸")).toBeVisible();
  await expect(page.getByText("识别成功 · 2 色 · 未扣减")).toBeVisible();
  await page.getByLabel("备份导入图纸 明细").click();
  await expect(page.getByText("备份导入测试图纸。")).toBeVisible();
  await expect(page.getByText("M F2 / C C02")).toBeVisible();
  await page.getByLabel("关闭图纸明细").click();

  await page.getByText("账号", { exact: true }).click();
  await page.getByText("主账号", { exact: true }).click();
  await expect(page.getByText("主账号 · 3 色 · 195 个")).toBeVisible();

  await page.screenshot({
    path: path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-backup-import.png`),
    fullPage: true,
  });

  writeFileSync(
    path.join(UI_ARTIFACT_DIR, `${testInfo.project.name}-backup-import-report.json`),
    `${JSON.stringify({
      project: testInfo.project.name,
      checked: [
        "web file picker opens from the backup import button",
        "backup zip fixture imports into the active account",
        "imported inventory merges with existing active-account inventory",
        "imported pattern and image record appear in pattern management",
        "source account remains isolated after importing into the backup account",
        "visible completion notice after backup import",
      ],
      dialogMessages,
      backupFixture: path.relative(process.cwd(), WEB_IMPORT_BACKUP_PATH),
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
  await page.getByText("图纸", { exact: true }).click();
  await expect(page.getByText("库存充足图纸")).toBeVisible();
  await expect(page.getByText("库存不足图纸")).toBeVisible();

  await page.getByLabel("库存充足图纸 选择").click();
  await expect(page.getByText("当前库存满足该图纸。")).toBeVisible();
  await page.getByText("数量扣减", { exact: true }).click();
  await expect(page.getByText("识别成功 · 2 色 · 已扣减")).toBeVisible();
  await expect(operationNotice(page)).toContainText("已扣减");
  await page.getByText("库存", { exact: true }).click();
  await expect(page.getByText("图纸账号 · 3 色 · 56 个")).toBeVisible();
  await page.getByPlaceholder("mard").nth(1).fill("F2");
  await expect(page.getByText("F2 / C02")).toBeVisible();
  await expect(page.getByText("28", { exact: true }).first()).toBeVisible();

  await page.getByText("图纸", { exact: true }).click();
  await page.getByLabel("库存充足图纸 回退").click();
  await expect(page.getByText("识别成功 · 2 色 · 未扣减")).toBeVisible();
  await expect(operationNotice(page)).toContainText("已回退图纸");
  await page.getByText("库存", { exact: true }).click();
  await expect(page.getByText("图纸账号 · 3 色 · 76 个")).toBeVisible();

  await page.getByText("图纸", { exact: true }).click();
  await page.getByLabel("库存不足图纸 选择").click();
  await expect(page.getByText("库存不足 1 种，可强制扣减到 0。")).toBeVisible();
  await expect(page.getByText("M C5 / C H07 缺 4")).toBeVisible();
  await page.getByText("数量强制扣减", { exact: true }).click();
  await expect(page.getByText("识别成功 · 1 色 · 已扣减")).toBeVisible();
  await expect(operationNotice(page)).toContainText("已强制扣减");
  await page.getByText("库存", { exact: true }).click();
  await expect(page.getByText("图纸账号 · 3 色 · 70 个")).toBeVisible();
  await page.getByPlaceholder("mard").nth(1).fill("");
  await page.getByPlaceholder("mard").nth(1).fill("C5");
  await expect(page.getByText("C5 / H07")).toBeVisible();
  await expect(page.getByText("0", { exact: true }).first()).toBeVisible();

  await page.getByText("图纸", { exact: true }).click();
  const patternDownloadPromise = page.waitForEvent("download");
  await page.getByLabel("库存充足图纸 导出").click();
  const patternDownload = await patternDownloadPromise;
  expect(patternDownload.suggestedFilename()).toBe("pattern_库存充足图纸.xlsx");
  await expect(operationNotice(page)).toContainText("导出图纸 Excel 完成");

  await page.getByLabel("库存不足图纸 删除").click();
  await expect(page.getByText("确认删除「库存不足图纸」？")).toBeVisible();
  await page.getByText("删除", { exact: true }).last().click();
  await expect(operationNotice(page)).toContainText("图纸已删除");
  await expect(page.getByLabel("库存不足图纸 删除")).toHaveCount(0);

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
        "normal pattern deduct through UI",
        "pattern rollback through UI",
        "shortage explanation through UI",
        "force pattern deduct clamps missing inventory through UI",
        "pattern workbook download through UI",
        "pattern delete confirmation through UI",
        "visible completion notices after pattern actions",
      ],
      dialogMessages,
    }, null, 2)}\n`,
  );
});
