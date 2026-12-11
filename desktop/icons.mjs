// Renders the menu bar template icon and the app icon from SVG. Run once; the PNGs are committed.
import puppeteer from "puppeteer";
import { readFileSync, writeFileSync } from "node:fs";
const tray = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 18">
  <rect x="1.5" y="3.2" width="11" height="2.5" rx="1.25"/><rect x="1.5" y="7.75" width="7.5" height="2.5" rx="1.25"/><rect x="1.5" y="12.3" width="5.2" height="2.5" rx="1.25"/>
  <path d="M13.2 8.2c.35 2.35 1 3.05 3.3 3.4-2.3.35-2.95 1.05-3.3 3.4-.35-2.35-1-3.05-3.3-3.4 2.3-.35 2.95-1.05 3.3-3.4z"/></svg>`;
const app = readFileSync(new URL("../static/icons/icon.svg", import.meta.url), "utf8");
const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
async function render(svg, size, out, pad = 0) {
  await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;background:transparent"><div style="width:${size}px;height:${size}px;padding:${pad}px;box-sizing:border-box">${svg.replace("<svg ", `<svg width="${size - 2 * pad}" height="${size - 2 * pad}" `)}</div></body></html>`);
  writeFileSync(new URL(out, import.meta.url), await page.screenshot({ omitBackground: true, type: "png" }));
}
await render(tray, 18, "./static/trayTemplate.png");
await render(tray, 36, "./static/trayTemplate@2x.png");
// macOS icons sit inside a margin of about a tenth of the canvas.
await render(app, 1024, "./resources/icon.png", 100);
await browser.close();
// The macOS app icon, made with the system's own tools so packaging needs no converter.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
const set = mkdtempSync(`${tmpdir()}/zhihuman-icon-`) + "/icon.iconset";
execFileSync("mkdir", ["-p", set]);
const png = new URL("./resources/icon.png", import.meta.url).pathname;
for (const s of [16, 32, 128, 256, 512]) {
  execFileSync("sips", ["-z", String(s), String(s), png, "--out", `${set}/icon_${s}x${s}.png`]);
  execFileSync("sips", ["-z", String(2 * s), String(2 * s), png, "--out", `${set}/icon_${s}x${s}@2x.png`]);
}
execFileSync("iconutil", ["-c", "icns", "-o", new URL("./resources/icon.icns", import.meta.url).pathname, set]);
rmSync(set, { recursive: true, force: true });
