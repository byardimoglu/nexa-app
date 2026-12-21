import fs from "node:fs/promises";
import path from "node:path";

import pngToIco from "png-to-ico";
import { Resvg } from "@resvg/resvg-js";

const ROOT = path.resolve(import.meta.dirname, "..");

const svgPath = path.join(ROOT, "public", "nexa-icon.svg");
const outDir = path.join(ROOT, "dist");
const outIcoPath = path.join(outDir, "nexa-icon.ico");

await fs.mkdir(outDir, { recursive: true });

const svg = await fs.readFile(svgPath, "utf8");

// Render to a 256x256 PNG.
const resvg = new Resvg(svg, {
  fitTo: { mode: "width", value: 256 },
  background: "rgba(0,0,0,0)",
});

const pngData = resvg.render().asPng();

// Create a multi-size ICO (Windows-friendly). png-to-ico will downscale.
const ico = await pngToIco([pngData], {
  sizes: [16, 24, 32, 48, 64, 128, 256],
});

await fs.writeFile(outIcoPath, ico);

process.stdout.write(`OK ${path.relative(ROOT, outIcoPath)}\n`);
