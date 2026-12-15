import { readFileSync, writeFileSync } from "node:fs";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { E2E_FIXTURE } from "./constants";

async function noHorizontalOverflow(page: Page) {
  const { scroll, client } = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
  expect(scroll, "page should not scroll horizontally").toBeLessThanOrEqual(client);
}

async function seriousA11yViolations(page: Page) {
  const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  return results.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${v.id}: ${v.nodes.length} node(s) – ${v.nodes[0]?.target.join(" ")}`);
}

test.describe("dashboard", () => {
  test("shows official workbook totals, reconciled, and live sync state @mobile", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { name: "NDC Supplier Feature Coverage (synthetic fixture)" })).toBeVisible();
    const totals = page.getByRole("region", { name: "Workbook totals" });
    await expect(totals.getByRole("link", { name: /Checks reviewed/ })).toContainText("48");
    await expect(totals.getByRole("link", { name: /Supported gaps/ })).toContainText("2");
    await expect(totals.getByLabel("Reconciled")).toHaveCount(5);
    await expect(totals.getByLabel("Mismatch")).toHaveCount(0);
    await expect(page.getByLabel("Synchronization: Live")).toBeVisible();
    await noHorizontalOverflow(page);
  });

  test("has no serious accessibility violations", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("region", { name: "Workbook totals" })).toBeVisible();
    expect(await seriousA11yViolations(page)).toEqual([]);
  });
});

test.describe("supplier explorer", () => {
  test("expands supplier → category → feature and shows details @mobile", async ({ page }) => {
    await page.goto("/explorer");
    await page.getByRole("button", { name: "AuroraAir: expand" }).click();
    const booking = page.locator('li[role="treeitem"][aria-level="3"]', { hasText: "Booking" }).first();
    await booking.locator(":scope > button").click();
    await page.getByRole("button", { name: "Hold booking: show details" }).click();
    await expect(page.getByText("Hold supported by the supplier; not yet built in the platform.")).toBeVisible();
    await expect(page.getByRole("link", { name: /AuroraAir!11/ })).toHaveAttribute("href", /#gid=1001&range=B11:G11$/);
    await noHorizontalOverflow(page);
  });

  test("search filters across suppliers and keeps the result in the URL", async ({ page }) => {
    await page.goto("/explorer");
    await page.getByRole("main").getByRole("textbox").first().fill("cancellation");
    await expect(page).toHaveURL(/q=cancellation/);
    await expect(page.getByRole("button", { name: /Voluntary cancellation: (show|hide) details/ }).first()).toBeVisible();
    expect(await seriousA11yViolations(page)).toEqual([]);
  });
});

test.describe("feature inspector", () => {
  test("opens from a shareable URL with source traceability", async ({ page }) => {
    await page.goto("/explorer?inspect=AuroraAir!11");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toContainText("Hold booking");
    await expect(dialog).toContainText("Not implemented");
    await expect(dialog).toContainText("Gap");
    await expect(dialog.getByRole("link", { name: /Open row in Google Sheets/ })).toHaveAttribute("href", /fixture-spreadsheet\/edit#gid=1001&range=B11:G11/);
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(page).not.toHaveURL(/inspect=/);
  });
});

test.describe("supplier page", () => {
  test("shows stats, notes and the attention list", async ({ page }) => {
    await page.goto("/suppliers/dracolegacy");
    await expect(page.getByRole("heading", { name: "DracoLegacy", level: 1 })).toBeVisible();
    await expect(page.getByText("Legacy supplier entry. DracoV3 has its own tab.").first()).toBeVisible();
    await expect(page).toHaveTitle(/DracoLegacy/);
    expect(await seriousA11yViolations(page)).toEqual([]);
  });

  test("unknown slugs show a helpful empty state", async ({ page }) => {
    await page.goto("/suppliers/does-not-exist");
    await expect(page.getByText("Supplier not found")).toBeVisible();
  });
});

test.describe("interactive graph", () => {
  test("expands a supplier into categories and features", async ({ page }) => {
    await page.goto("/graph");
    const supplier = page.locator('.react-flow__node[data-id="s:auroraair"]');
    await expect(supplier).toBeVisible();
    await supplier.click();
    const area = page.locator('.react-flow__node[data-id="a:auroraair:Booking"]');
    await expect(area).toBeVisible();
    await area.click();
    await expect(page.locator('.react-flow__node[data-id="f:AuroraAir!11"]')).toBeVisible();
    await expect(page.getByLabel("Graph breadcrumb")).toContainText("Booking");
  });

  test("falls back to a tree on small screens @mobile", async ({ page, isMobile }) => {
    test.skip(!isMobile, "mobile only");
    await page.goto("/graph");
    await expect(page.getByRole("tree", { name: "NDC supplier hierarchy" })).toBeVisible();
    await noHorizontalOverflow(page);
  });
});

test.describe("comparison, gaps and sync pages", () => {
  test("compares suppliers and exports CSV", async ({ page }) => {
    await page.goto("/compare?s=auroraair|cirrusv2");
    await expect(page.getByRole("table")).toContainText("Air shopping");
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: /Export CSV/ }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(/^ndc-supplier-comparison-\d{4}-\d{2}-\d{2}\.csv$/);
    const text = readFileSync(await file.path(), "utf8");
    expect(text).toContain("AuroraAir – NDC status");
    expect(text).toContain("CirrusV2!7");
  });

  test("gap analysis lists the workbook's supported gaps @mobile", async ({ page }) => {
    await page.goto("/gaps");
    await expect(page.getByText("Hold booking").first()).toBeVisible();
    await noHorizontalOverflow(page);
  });

  test("data synchronization shows sources, tabs and a clean reconciliation", async ({ page }) => {
    await page.goto("/sync");
    await expect(page.getByText("Fixture file").first()).toBeVisible();
    await expect(page.getByText("DracoLegacy").first()).toBeVisible();
    await expect(page.getByLabel("Mismatch")).toHaveCount(0);
  });
});

test.describe("excel export", () => {
  async function downloadFrom(page: Page, card: string) {
    const [download] = await Promise.all([page.waitForEvent("download"), page.getByTestId(card).getByRole("button", { name: "Download Excel" }).click()]);
    const bytes = readFileSync((await download.path())!);
    expect(bytes.subarray(0, 2).toString("latin1"), "an .xlsx file is a ZIP").toBe("PK");
    expect(bytes.length).toBeGreaterThan(2000);
    return download.suggestedFilename();
  }

  test("downloads items to update, all data and statistics for all suppliers", async ({ page }) => {
    await page.goto("/export");
    await expect(page.getByRole("heading", { name: "Reports & Excel export" })).toBeVisible();
    await expect(page.getByTestId("report-items")).toContainText("26 items across 4 suppliers");
    expect(await downloadFrom(page, "report-items")).toMatch(/^ndc-items-to-update-all-suppliers-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(await downloadFrom(page, "report-all")).toMatch(/^ndc-all-data-all-suppliers-/);
    expect(await downloadFrom(page, "report-stats")).toMatch(/^ndc-statistics-all-suppliers-/);
    await expect(page.getByRole("status").filter({ hasText: "Downloaded" })).toBeVisible();
    expect(await seriousA11yViolations(page)).toEqual([]);
  });

  test("exports a chosen supplier from its page, and a multi-supplier selection", async ({ page }) => {
    await page.goto("/suppliers/auroraair");
    await page.getByRole("link", { name: "Excel", exact: true }).click();
    await expect(page).toHaveURL(/\/export\?s=auroraair/);
    await expect(page.getByTestId("export-selection")).toHaveText("AuroraAir");
    expect(await downloadFrom(page, "report-stats")).toMatch(/^ndc-statistics-auroraair-/);
    await page.goto("/export?s=auroraair|cirrusv2");
    await expect(page.getByTestId("export-selection")).toHaveText("AuroraAir, Cirrus V2");
    expect(await downloadFrom(page, "report-items")).toMatch(/^ndc-items-to-update-2-suppliers-/);
  });

  test("shows the copyright notice", async ({ page }) => {
    await page.goto("/export");
    await expect(page.getByRole("contentinfo")).toHaveText("© 2026 Ahmed Soliman. All rights reserved.");
  });
});

test.describe("real-time updates", () => {
  test("a change in the source workbook appears without reloading", async ({ page }) => {
    test.setTimeout(90_000);
    const original = readFileSync(E2E_FIXTURE, "utf8");
    await page.goto("/suppliers/auroraair");
    const implemented = page.locator('a[href="/suppliers/auroraair?ndc=implemented"]');
    const notImplemented = page.locator('a[href="/suppliers/auroraair?ndc=not_implemented"]');
    await expect(implemented).toHaveText(/Implemented\s*7$/);
    await expect(notImplemented).toHaveText(/Not implemented\s*2$/);
    try {
      const wb = JSON.parse(original);
      const sheet = wb.sheets.find((s: { title: string }) => s.title === "AuroraAir");
      expect(sheet.rows[10][2]).toBe("Hold booking");
      sheet.rows[10][4] = "Implemented";
      writeFileSync(E2E_FIXTURE, JSON.stringify(wb));
      // The server re-reads every 2s; the client polls the sync status and re-downloads on a new version.
      await expect(implemented).toHaveText(/Implemented\s*8$/, { timeout: 45_000 });
      await expect(notImplemented).toHaveText(/Not implemented\s*1$/);
    } finally {
      writeFileSync(E2E_FIXTURE, original);
    }
    // Wait until the server has re-read the restored file, so later tests see the original data.
    await expect(implemented).toHaveText(/Implemented\s*7$/, { timeout: 45_000 });
  });
});
