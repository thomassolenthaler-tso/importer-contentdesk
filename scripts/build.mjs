import { build } from "esbuild";
import { mkdir, copyFile } from "node:fs/promises";

await mkdir("dist", { recursive: true });
await Promise.all([
  build({
    entryPoints: {
      main: "src/main/index.ts",
      preload: "src/preload/index.ts",
      worker: "src/processing/worker.ts",
    },
    outdir: "dist",
    outExtension: { ".js": ".cjs" },
    bundle: true,
    platform: "node",
    target: "node22",
    format: "cjs",
    packages: "external",
    sourcemap: true,
  }),
  build({
    entryPoints: ["src/renderer/index.ts"],
    outfile: "dist/renderer.js",
    bundle: true,
    platform: "browser",
    target: "chrome130",
    sourcemap: true,
  }),
  copyFile("src/renderer/index.html", "dist/index.html"),
  copyFile("src/renderer/styles.css", "dist/styles.css"),
]);
