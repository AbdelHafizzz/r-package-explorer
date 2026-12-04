// Capture the actual React client after the evidence run. Files are local to the container.
import { chromium } from "playwright-core";
import { mkdir, readFile } from "node:fs/promises";
const dir = "/tmp/apparel-capture";
await mkdir(dir, {
  recursive: true
});
const browser = await chromium.launch({
  executablePath: "/usr/bin/chromium",
  args: ["--no-sandbox", "--disable-dev-shm-usage"]
});
try {
  const page = await browser.newPage({
    viewport: {
      width: 1280,
      height: 800
    }
  });
  await page.goto("http://127.0.0.1:3000");
  await page.getByRole("heading", {
    name: "Sign in"
  }).waitFor();
  await page.screenshot({
    path: dir + "/login.png"
  });
  await page.getByLabel("Role").selectOption("admin");
  await page.getByLabel("Password").fill((await readFile("/run/app-secrets/admin", "utf8")).trim());
  await page.getByRole("button", {
    name: "Sign in"
  }).click();
  await page.getByRole("heading", {
    name: "Crawl dashboard"
  }).waitFor();
  await page.getByRole("button", {
    name: "Details"
  }).first().waitFor();
  await page.screenshot({
    path: dir + "/dashboard.png"
  });
  await page.getByRole("button", {
    name: "Catalog",
    exact: true
  }).click();
  await page.getByLabel("Keywords").fill("a11yShiny");
  await page.getByRole("button", {
    name: "Search",
    exact: true
  }).click();
  await page.locator("article h3 button").first().waitFor();
  await page.screenshot({
    path: dir + "/search.png"
  });
  await page.locator("article h3 button").first().click();
  await page.getByLabel("Version history").waitFor();
  await page.screenshot({
    path: dir + "/document.png"
  });
} finally {
  await browser.close();
}
