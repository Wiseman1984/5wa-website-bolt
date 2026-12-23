import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const projectRoot = process.cwd();
const requiredPackages = [
  "node_modules/esbuild/package.json",
  "node_modules/@tailwindcss/node/package.json",
];

if (requiredPackages.some((relativePath) => !fs.existsSync(path.join(projectRoot, relativePath)))) {
  const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
  const result = spawnSync(
    npmCommand,
    ["install", "--omit=dev", "--ignore-scripts", "--no-audit", "--no-fund", "--no-progress"],
    { cwd: projectRoot, stdio: "inherit" },
  );
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

await import("./build-client.mjs");
await import("./build-server.mjs");
