import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import dotenv from "dotenv";

const projectRoot = process.cwd();
const clientRoot = path.join(projectRoot, "client");
const sourceRoot = path.join(clientRoot, "src");
const publicRoot = path.join(clientRoot, "public");
const outputRoot = path.join(projectRoot, "dist", "public");
const assetsRoot = path.join(outputRoot, "assets");
const previousCssPath = path.join(assetsRoot, "index.css");
const previousCss = fs.existsSync(previousCssPath) ? fs.readFileSync(previousCssPath, "utf8") : null;

dotenv.config({ path: path.join(projectRoot, ".env") });

const clientEnvKeys = [
  "VITE_SUPABASE_URL",
  "VITE_SUPABASE_ANON_KEY",
  "VITE_GUARDIAN_URL",
  "VITE_GUARDIAN_ANON_KEY",
  "VITE_FRONTEND_FORGE_API_KEY",
  "VITE_FRONTEND_FORGE_API_URL",
  "VITE_MAPBOX_TOKEN",
  "VITE_SOLANA_RPC",
  "VITE_FIVE_WA_MINT",
  "VITE_OAUTH_PORTAL_URL",
  "VITE_APP_ID",
];

const clientEnv = Object.fromEntries(
  clientEnvKeys.map((key) => [`import.meta.env.${key}`, JSON.stringify(process.env[key] ?? "")]),
);

Object.assign(clientEnv, {
  "import.meta.env.MODE": JSON.stringify(process.env.NODE_ENV === "production" ? "production" : "development"),
  "import.meta.env.PROD": JSON.stringify(process.env.NODE_ENV === "production"),
  "import.meta.env.DEV": JSON.stringify(process.env.NODE_ENV !== "production"),
  "import.meta.env.SSR": "false",
});

fs.rmSync(outputRoot, { recursive: true, force: true });
fs.mkdirSync(assetsRoot, { recursive: true });
fs.cpSync(publicRoot, outputRoot, { recursive: true });

let cssOutput = previousCss;
if (cssOutput === null) {
  const { compile } = await import("@tailwindcss/node");
  const { Scanner } = await import("@tailwindcss/oxide");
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
  cssOutput = compiler.build(scanner.scan());
}
fs.writeFileSync(path.join(assetsRoot, "index.css"), cssOutput, "utf8");

await build({
  entryPoints: [path.join(sourceRoot, "main.tsx")],
  outdir: assetsRoot,
  bundle: true,
  splitting: true,
  entryNames: "main-[hash]",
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
  define: clientEnv,
  external: ["mapbox-gl", "globe.gl", "react-globe.gl"],
  logLevel: "info",
});

const mainAsset = fs.readdirSync(assetsRoot).find((fileName) => /^main-[A-Z0-9]+\.js$/.test(fileName));
if (!mainAsset) {
  throw new Error("Client entry asset was not generated");
}
const buildVersion = mainAsset.slice("main-".length, -".js".length);
fs.writeFileSync(path.join(assetsRoot, "main.js"), `import "./${mainAsset}";\n`, "utf8");

const htmlPath = path.join(clientRoot, "index.html");
const html = fs.readFileSync(htmlPath, "utf8")
  .replace('src="/src/main.tsx"', `src="/assets/${mainAsset}"`)
  .replace("</head>", `  <link rel="stylesheet" href="/assets/index.css?v=${buildVersion}" />\n  </head>`);
fs.writeFileSync(path.join(outputRoot, "index.html"), html, "utf8");
