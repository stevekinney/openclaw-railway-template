// OpenClaw uses os.hostname() for the Gateway picker label on Linux.
// Railway assigns a deployment-specific container hostname. Patch only this
// display-name fallback; fail the image build if an upgrade changes its shape.
// Search every built module outside dependency and plugin trees.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const root = "/app/dist";
// Minified 2026.11 builds inline the function body, so inject the override at the
// start of fallbackHostName itself. The main bundle and its worker copy both define it.
const definition = /function fallbackHostName\(\)\s*\{/g;
const override = "function fallbackHostName(){if(process.env.OPENCLAW_MACHINE_DISPLAY_NAME)return process.env.OPENCLAW_MACHINE_DISPLAY_NAME;";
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
const patched = [];
for (const { path, source } of candidates) {
  const occurrences = [...source.matchAll(definition)];
  if (occurrences.length !== 1) throw new Error(`Unexpected machine-name shape: ${path} (${occurrences.length} definitions)`);
  writeFileSync(path, source.replace(definition, override));
  console.log(`Patched machine display name fallback: ${path}`);
  patched.push(path);
}
if (!patched.some((path) => /^\/app\/dist\/machine-name-[^/]+\.m?js$/.test(path))) {
  for (const { path, source } of candidates) {
    console.error(`${path}:`);
    for (const line of source.split("\n").filter((text) => text.includes("fallbackHostName"))) console.error(`  ${line.trim()}`);
  }
  throw new Error(`Expected the OpenClaw machine-name module among patched files; patched ${patched.length}`);
}
