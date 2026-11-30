// Evaluates .railway/railway.ts with the Railway SDK and checks the settings
// the template depends on. This runs offline; it does not replace
// `railway config plan` against a real project.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { createRailwayContext, project } from "railway/iac";

process.env.OPENCLAW_RAILWAY_REPOSITORY = "example/openclaw-railway";
const { default: program } = await import("../.railway/railway.ts");

type Resource = {
  type: string;
  name: string;
  build?: Record<string, unknown>;
  deploy?: Record<string, unknown>;
  variables?: Record<string, { type: string; value?: string }>;
  volumeAttachments?: Record<string, { mountPath: string }>;
  [key: string]: unknown;
};

const definition = await program(createRailwayContext({ environment: "production" }), project);
const resources = JSON.parse(JSON.stringify(definition)).resources as Resource[];

function findService(name: string): Resource {
  const service = resources.find((resource) => resource.type === "service" && resource.name === name);
  assert.ok(service, `service ${name} is defined`);
  return service;
}

// Total instances across regions; OpenClaw must run as exactly one Gateway.
function instanceCount(service: Resource): number {
  const regions = (service.deploy?.multiRegionConfig ?? {}) as Record<string, { numReplicas?: number }>;
  return Object.values(regions).reduce((total, region) => total + (region.numReplicas ?? 0), 0);
}

function mountPaths(service: Resource): string[] {
  return Object.values(service.volumeAttachments ?? {}).map((attachment) => attachment.mountPath);
}

test("defines exactly one service and one volume", () => {
  const summary = resources.map((resource) => `${resource.type}:${resource.name}`).sort();
  assert.deepEqual(summary, ["service:openclaw", "volume:openclaw-state"]);
});

test("openclaw runs one volume-backed, health-checked Gateway", () => {
  const openclaw = findService("openclaw");
  assert.equal(openclaw.build?.dockerfilePath, "Dockerfile");
  assert.equal(instanceCount(openclaw), 1);
  const startCommand = String(openclaw.deploy?.startCommand ?? "");
  assert.match(startCommand, /^\/usr\/local\/bin\/openclaw-railway-entrypoint \/usr\/bin\/tini -s -- \/usr\/local\/bin\/node \/app\/docker-entrypoint\.mjs \/usr\/local\/bin\/node \/app\/openclaw\.mjs /);
  assert.deepEqual(
    [...startCommand.matchAll(/--select-bundled-plugin ([a-z-]+)/g)].map((match) => match[1]),
    ["acpx", "slack", "lobster", "firecrawl", "exa", "typesafe"],
    "The service command must preserve the image's complete bundled-plugin selection.",
  );
  assert.match(startCommand, / gateway --bind loopback --tailscale serve --auth token$/);
  assert.equal(openclaw.deploy?.requiredMountPath, "/data");
  assert.equal(openclaw.deploy?.healthcheckPath, "/startupz");
  assert.equal(openclaw.deploy?.healthcheckTimeout, 600, "startup performance must fit the existing window");
  assert.equal(openclaw.deploy?.restartPolicyType, "ALWAYS");
  assert.equal(openclaw.variables?.RAILWAY_HEALTHCHECK_TIMEOUT_SEC?.value, String(openclaw.deploy?.healthcheckTimeout));
  assert.equal(openclaw.variables?.PORT, undefined, "no PORT: Railway's default 8080 is the health relay");
  assert.deepEqual(mountPaths(openclaw), ["/data"]);
});

test("volumes declare region and size, and services run in the same region", () => {
  for (const name of ["openclaw-state"]) {
    const volume = resources.find((resource) => resource.type === "volume" && resource.name === name);
    const config = volume?.config as { region?: string; sizeMB?: number } | undefined;
    assert.ok(config?.region, `${name} declares a region`);
    assert.ok(config?.sizeMB, `${name} declares a size`);
    assert.equal(config?.sizeMB, 5000, `${name} keeps the template's new-install default`);
    for (const serviceName of ["openclaw"]) {
      const regions = Object.keys((findService(serviceName).deploy?.multiRegionConfig ?? {}) as object);
      assert.deepEqual(regions, [config.region], `${serviceName} runs in the volume region`);
    }
  }
});

test("existing projects can preserve an enlarged volume during config apply", async () => {
  const previousSize = process.env.OPENCLAW_RAILWAY_VOLUME_SIZE_MB;
  process.env.OPENCLAW_RAILWAY_VOLUME_SIZE_MB = "20000";
  try {
    const configurationFile = new URL("../.railway/railway.ts", import.meta.url).href;
    const { default: configuredProgram } = await import(`${configurationFile}?existing-volume-size`);
    const configured = await configuredProgram(createRailwayContext({ environment: "production" }), project);
    const volume = (JSON.parse(JSON.stringify(configured)).resources as Resource[]).find(
      (resource) => resource.type === "volume" && resource.name === "openclaw-state",
    );
    assert.equal((volume?.config as { sizeMB?: number } | undefined)?.sizeMB, 20000);
  } finally {
    if (previousSize === undefined) delete process.env.OPENCLAW_RAILWAY_VOLUME_SIZE_MB;
    else process.env.OPENCLAW_RAILWAY_VOLUME_SIZE_MB = previousSize;
  }
});

test("deployment instructions read back the live volume size before config apply", async () => {
  const deployment = await readFile(new URL("../documentation/DEPLOYMENT.md", import.meta.url), "utf8");
  assert.match(deployment, /export OPENCLAW_RAILWAY_VOLUME_SIZE_MB=/);
  assert.match(deployment, /railway status \\\s*--project[\s\S]*--json/);
  assert.match(deployment, /select\(\.volume\.name == "openclaw-state"\).*\.sizeMB/s);
  assert.match(deployment, /railway config plan[\s\S]*For an existing project, it must not show a change to `openclaw-state config\.sizeMB`[\s\S]*railway config apply/);
});

test("disposable SQLite inspection snapshots use container storage", () => {
  assert.equal(findService("openclaw").variables?.XDG_CACHE_HOME?.value, "/tmp");
});

test("npm download caches use container storage in both deployment definitions", async () => {
  assert.equal(findService("openclaw").variables?.NPM_CONFIG_CACHE?.value, "/tmp/npm");
  const dockerfile = await readFile(new URL("../Dockerfile", import.meta.url), "utf8");
  const environmentInstructions = dockerfile.replace(/\\\r?\n/g, " ").split("\n").filter((line) => line.startsWith("ENV ")).join("\n");
  assert.match(environmentInstructions, /(?:^|\s)NPM_CONFIG_CACHE=\/tmp\/npm(?:\s|$)/);
});

test("the baseline carries no heartbeat configuration, which OpenClaw 2026.11 retired", async () => {
  const seed = JSON.parse(await readFile(new URL("../config/openclaw.seed.json", import.meta.url), "utf8"));
  // Doctor refuses startup until retired heartbeat keys become an automation.
  assert.equal(seed.agents?.defaults?.heartbeat, undefined);
  assert.equal(JSON.stringify(seed).includes("heartbeat"), false);
});

test("no service is exposed publicly", () => {
  for (const name of ["openclaw"]) {
    const service = findService(name);
    for (const key of ["domains", "networking", "tcp", "tcpProxies"]) {
      assert.equal(service[key], undefined, `${name} must not set ${key}`);
    }
  }
});

test("secrets come from Railway and are never written in the file", () => {
  assert.deepEqual(findService("openclaw").variables?.OPENCLAW_GATEWAY_TOKEN, { type: "preserve" });
  assert.deepEqual(findService("openclaw").variables?.OPENCLAW_GATEWAY_STARTUP_TRACE, { type: "preserve" });
  assert.deepEqual(findService("openclaw").variables?.OPENCLAW_PLUGIN_LIFECYCLE_TRACE, { type: "preserve" });
  assert.deepEqual(findService("openclaw").variables?.TS_AUTHKEY, { type: "preserve" });
  assert.deepEqual(findService("openclaw").variables?.TS_HOSTNAME, { type: "preserve" });
});

// Railway's builder accepts cache mounts only; ordinary Docker also accepts bind mounts.
test("Docker build mounts use Railway-supported cache mounts", async () => {
  const dockerfile = await readFile(new URL("../Dockerfile", import.meta.url), "utf8");
  const instructions = dockerfile.replace(/\\\r?\n/g, " ");
  for (const [, instruction] of instructions.matchAll(/^RUN\s+(.+)$/gm)) {
    for (const [, mount] of instruction.matchAll(/(?:^|\s)--mount=([^\s]+)/g)) {
      assert.ok(mount.split(",").includes("type=cache"), `Railway does not support build mount ${mount}`);
    }
  }
});
