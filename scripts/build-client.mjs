import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { compile } from "@tailwindcss/node";
import { Scanner } from "@tailwindcss/oxide";

const projectRoot = process.cwd();
const clientRoot = path.join(projectRoot, "client");
const sourceRoot = path.join(clientRoot, "src");
const publicRoot = path.join(clientRoot, "public");
const outputRoot = path.join(projectRoot, "dist", "public");
const assetsRoot = path.join(outputRoot, "assets");

fs.rmSync(outputRoot, { recursive: true, force: true });
fs.mkdirSync(assetsRoot, { recursive: true });
fs.cpSync(publicRoot, outputRoot, { recursive: true });

const cssPath = path.join(sourceRoot, "index.css");
const cssSource = fs.readFileSync(cssPath, "utf8");
const compiler = await compile(cssSource, {
  base: clientRoot,
  from: cssPath,
  onDependency: () => undefined,
  shouldRewriteUrls: true,
});
const scanSources = compiler.root === "none"
  ? []
  : compiler.root === null
    ? [{ base: clientRoot, pattern: "**/*", negated: false }]
    : [{ ...compiler.root, negated: false }];
const scanner = new Scanner({ sources: [...scanSources, ...compiler.sources] });
const cssOutput = compiler.build(scanner.scan());
fs.writeFileSync(path.join(assetsRoot, "index.css"), cssOutput, "utf8");

await build({
  entryPoints: [path.join(sourceRoot, "main.tsx")],
  outdir: assetsRoot,
  bundle: true,
  splitting: true,
  format: "esm",
  platform: "browser",
  target: "es2020",
  jsx: "automatic",
  sourcemap: false,
  minify: false,
  loader: {
    ".css": "empty",
    ".png": "file",
    ".jpg": "file",
    ".webp": "file",
  },
  alias: {
    "@": sourceRoot,
    "@shared": path.join(projectRoot, "shared"),
    "lucide-react": path.join(sourceRoot, "lib", "lucide.ts"),
  },
  external: ["mapbox-gl", "globe.gl", "react-globe.gl"],
  logLevel: "info",
});

const htmlPath = path.join(clientRoot, "index.html");
const html = fs.readFileSync(htmlPath, "utf8")
  .replace('src="/src/main.tsx"', 'src="/assets/main.js"')
  .replace("</head>", '  <link rel="stylesheet" href="/assets/index.css" />\n  </head>');
fs.writeFileSync(path.join(outputRoot, "index.html"), html, "utf8");
