// Local demo only. Pass additional local paths for a finished result, a scan and a portal.
import { mkdir } from "node:fs/promises";
const pw = await import(process.env.PLAYWRIGHT_MODULE || "playwright").catch(() => null);
if (!pw) {
  console.log("Playwright unavailable, skipping screenshots.");
  process.exit(0);
}
const base = new URL(process.env.SHOTS_ORIGIN || "http://localhost:3000");
if (!["localhost", "127.0.0.1"].includes(base.hostname)) throw Error("Use a local demo server.");
const dir = process.env.SHOTS_DIR || "/tmp/goleadmax-shots";
await mkdir(dir, { recursive: true });
const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH });
try {
  const page = await browser.newPage({ colorScheme: "dark", reducedMotion: "reduce" });
  const paths = ["/local-rank-heatmap", "/free-report", ...process.argv.slice(2)];
  for (const [i, path] of paths.entries()) {
    const url = new URL(path, base);
    if (url.origin !== base.origin) throw Error("Only local paths supported.");
    for (const width of [375, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      const res = await page.goto(url.href);
      if (!res?.ok() || new URL(page.url()).pathname !== url.pathname) throw Error("Unexpected response on page " + i);
      await page.locator("h1").first().waitFor();
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: dir + "/" + i + "-" + width + ".png", fullPage: true });
      if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth))
        throw Error("Overflow on page " + i + " at " + width);
    }
  }
} finally {
  await browser.close();
}
