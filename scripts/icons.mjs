/** Draws every icon from the logo. Run it again when the logo changes: node scripts/icons.mjs */
import { mkdirSync, writeFileSync } from "node:fs";
import { launchBrowser } from "../tests/e2e/helpers.mjs";

const dots = (ink, signal) =>
  [6, 12, 18]
    .flatMap((x) => [x === 12 ? "" : `<circle cx="${x}" cy="8.5" r="2.3" fill="${ink}"/>`, `<circle cx="${x}" cy="14.2" r="2.3" fill="${ink}"/>`, `<circle cx="${x}" cy="19.9" r="2.3" fill="${ink}"/>`])
    .join("") + `<circle cx="12" cy="4" r="2.7" fill="${signal}"/>`;
const svg = ({ size, scale, back = "", radius = 0, ink = "#fff", signal = "#ff6b2c" }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24">${back && `<rect width="24" height="24" rx="${radius}" fill="${back}"/>`}<g transform="translate(12 12) scale(${scale}) translate(-12 -11.75)">${dots(ink, signal)}</g></svg>`;

const INK = "#1a1c21";
mkdirSync("public", { recursive: true });
writeFileSync("app/icon.svg", svg({ size: 32, scale: 0.74, back: INK, radius: 6 }));
const files = [
  ["public/icon-192.png", { size: 192, scale: 0.66, back: INK, radius: 5.4 }],
  ["public/icon-512.png", { size: 512, scale: 0.66, back: INK, radius: 5.4 }],
  ["public/icon-maskable.png", { size: 512, scale: 0.56, back: INK }],
  ["app/apple-icon.png", { size: 180, scale: 0.62, back: INK }],
  // Android shows only the shape of this one.
  ["public/badge.png", { size: 96, scale: 1, signal: "#fff" }],
  ["desktop/icon.png", { size: 1024, scale: 0.54, back: INK, radius: 0, pad: true }],
];
const browser = await launchBrowser();
const page = await browser.newPage();
for (const [path, look] of files) {
  await page.setViewportSize({ width: look.size, height: look.size });
  // Mac icons sit in a grid: the plate is 824 of 1024 pixels.
  const inner = look.pad ? `<div style="padding:100px">${svg({ ...look, size: 824, scale: 0.66, radius: 5.4 })}</div>` : svg(look);
  await page.setContent(`<style>*{margin:0}svg{display:block}</style>${inner}`);
  await page.screenshot({ path, omitBackground: true });
}
await browser.close();
