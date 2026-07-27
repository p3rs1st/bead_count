import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const STORAGE_KEY = "bead-count/state/v1";
const UI_ARTIFACT_DIR = path.join(process.cwd(), "docs", "test-cases", "ui");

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

test.beforeAll(() => {
  mkdirSync(UI_ARTIFACT_DIR, { recursive: true });
});

test.beforeEach(async ({ page }) => {
  await page.addInitScript(({ key, value }) => {
    window.localStorage.setItem(key, JSON.stringify(value));
  }, { key: STORAGE_KEY, value: seededState });
});

test("inventory, query, patterns, data, and accounts render without layout regressions", async ({ page }, testInfo) => {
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
  await page.getByText("关闭", { exact: true }).click();

  await page.getByText("数据", { exact: true }).click();
  await expect(page.getByText("导出库存 Excel")).toBeVisible();
  await expect(page.getByText("导出完整数据备份")).toBeVisible();
  await expect(page.getByText("导入完整数据到当前账号")).toBeVisible();

  await page.getByText("账号", { exact: true }).click();
  await expect(page.getByText("主账号", { exact: true })).toBeVisible();
  await expect(page.getByText("备用账号", { exact: true })).toBeVisible();
  await page.getByText("备用账号", { exact: true }).click();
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
        "recognition method note",
        "data import/export controls",
        "account switching",
      ],
      consoleErrors,
    }, null, 2)}\n`,
  );
  expect(consoleErrors).toEqual([]);
});
