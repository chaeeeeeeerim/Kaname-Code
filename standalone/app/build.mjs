import tailwind from "bun-plugin-tailwind";
import { cpSync, mkdirSync, writeFileSync, rmSync } from "node:fs";

rmSync("dist", { recursive: true, force: true });
mkdirSync("dist", { recursive: true });

const result = await Bun.build({
  entrypoints: ["client/src/main.tsx"],
  outdir: "dist",
  target: "browser",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [tailwind],
  naming: { entry: "main.[ext]", asset: "[name]-[hash].[ext]" },
});
if (!result.success) {
  for (const log of result.logs) console.error(log);
  process.exit(1);
}
for (const out of result.outputs) console.log(out.kind, out.path, out.size);

// runtime do Magically embutido (offline, sem CDN)
cpSync("node_modules/@wllama/wllama/esm/index.js", "dist/wllama/index.js");
cpSync("node_modules/@wllama/wllama/esm/single-thread", "dist/wllama/single-thread", { recursive: true });
cpSync("node_modules/@wllama/wllama/esm/multi-thread", "dist/wllama/multi-thread", { recursive: true });

writeFileSync("dist/index.html", `<!doctype html>
<html lang="pt-BR">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no" />
    <meta name="color-scheme" content="dark" />
    <link rel="icon" href="data:," />
    <title>Kaname Code</title>
    <link rel="stylesheet" href="./main.css" />
  </head>
  <body>
    <div data-generated-space-root=""></div>
    <script src="./main.js" type="module"></script>
  </body>
</html>
`);
console.log("dist pronto");
