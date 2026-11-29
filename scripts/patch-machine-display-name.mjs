// OpenClaw uses os.hostname() for the Gateway picker label on Linux.
// Railway assigns a deployment-specific container hostname. Patch only this
// display-name fallback; fail the image build if an upgrade changes its shape.
// OpenClaw 2026.11 no longer emits it as a top-level machine-name-*.mjs chunk,
// so search every built module outside dependency and plugin trees.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = "/app/dist";
const marker = /^[ \t]*return fallbackHostName\(\);$/gm;
const replacement = "return process.env.OPENCLAW_MACHINE_DISPLAY_NAME || fallbackHostName();";
const candidates = [];
const walk = (directory) => {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== "node_modules" && !(directory === root && entry.name === "extensions")) walk(path);
    } else if (entry.isFile() && /\.(?:m?js)$/.test(entry.name)) {
      const source = readFileSync(path, "utf8");
      if (source.includes("function fallbackHostName(")) candidates.push({ path, source });
    }
  }
};
walk(root);
let patched = 0;
for (const { path, source } of candidates) {
  const occurrences = [...source.matchAll(marker)];
  if (occurrences.length === 0) continue;
  if (occurrences.length !== 1) throw new Error(`Unexpected machine-name shape: ${path}`);
  writeFileSync(path, source.replace(marker, (line) => line.replace(/return fallbackHostName\(\);$/, replacement)));
  console.log(`Patched machine display name fallback: ${path}`);
  patched += 1;
}
if (patched !== 1) {
  for (const { path, source } of candidates) {
    console.error(`${path}:`);
    for (const line of source.split("\n").filter((text) => text.includes("fallbackHostName"))) console.error(`  ${line.trim()}`);
  }
  throw new Error(`Expected one OpenClaw machine-name implementation; patched ${patched}`);
}
