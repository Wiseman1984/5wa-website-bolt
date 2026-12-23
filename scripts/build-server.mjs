import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const projectRoot = process.cwd();
const outputRoot = path.join(projectRoot, "dist");

await build({
  entryPoints: [path.join(projectRoot, "server", "_core", "index.ts")],
  outdir: outputRoot,
  platform: "node",
  packages: "external",
  bundle: true,
  format: "esm",
  logLevel: "info",
});

const fontsRoot = path.join(outputRoot, "fonts");
fs.mkdirSync(fontsRoot, { recursive: true });
for (const fontName of ["Inter-Bold.ttf", "Inter-Regular.ttf"]) {
  fs.copyFileSync(
    path.join(projectRoot, "server", "fonts", fontName),
    path.join(fontsRoot, fontName),
  );
}
