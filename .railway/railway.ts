// Railway Infrastructure as Code for this template: one service, one volume.
//
// Railway evaluates this file only when you run `railway config plan` or
// `railway config apply`; deploys never read it. See documentation/DEPLOYMENT.md.
//
// Secrets never appear here. Variables marked preserve() keep whatever value
// is already set in Railway, so set them with `railway variable set` (or the
// dashboard) and list every variable you add to a service in this file.
import { defineRailway, github, preserve, project, service, volume } from "railway/iac";

// The GitHub repository and branch Railway builds: your fork. Edit these, or
// export OPENCLAW_RAILWAY_REPOSITORY / OPENCLAW_RAILWAY_BRANCH before running
// the CLI. (globalThis.process may not exist in the CLI's evaluator.)
const environment = globalThis.process?.env ?? {};
const sourceRepository = environment.OPENCLAW_RAILWAY_REPOSITORY ?? "<github-owner>/<repository>";
const sourceBranch = environment.OPENCLAW_RAILWAY_BRANCH ?? "main";

// Where the service and its volume run. Declare the volume region and size
// explicitly: Railway fills them in when it creates a volume, and an undeclared
// value shows up in every later plan as a destructive change back to "unset".
const region = environment.OPENCLAW_RAILWAY_REGION ?? "us-west2";
// Existing deployments can preserve a deliberately enlarged volume when
// applying this file; new template installs keep the smaller default.
const volumeSizeMB = Number(environment.OPENCLAW_RAILWAY_VOLUME_SIZE_MB ?? 5000);
if (!Number.isSafeInteger(volumeSizeMB) || volumeSizeMB < 5000) {
  throw new Error("OPENCLAW_RAILWAY_VOLUME_SIZE_MB must be an integer of at least 5000.");
}
const bundledPlugins = ["acpx", "slack", "lobster", "firecrawl", "exa", "typesafe"];
// Absolute paths, like the image's ENTRYPOINT and CMD: after the entrypoint
// drops to node, a bare name would be looked up on node's PATH, which includes
// tools the agent can install on the volume.
const startCommand = [
  "/usr/local/bin/openclaw-railway-entrypoint",
  "/usr/bin/tini",
  "-s",
  "--",
  "/usr/local/bin/node",
  "/app/docker-entrypoint.mjs",
  "/usr/local/bin/node",
  "/app/openclaw.mjs",
  ...bundledPlugins.flatMap((plugin) => ["--select-bundled-plugin", plugin]),
  "gateway",
  "--bind",
  "loopback",
  "--tailscale",
  "serve",
  "--auth",
  "token",
].join(" ");

export default defineRailway(() => {
  if (sourceRepository.startsWith("<")) {
    throw new Error(
      "Set sourceRepository in .railway/railway.ts to your fork (owner/repository), or export OPENCLAW_RAILWAY_REPOSITORY.",
    );
  }

  const openclawState = volume("openclaw-state", { region, sizeMB: volumeSizeMB });
  // The Gateway and Tailscale share this container; Tailscale Serve, managed
  // by OpenClaw, is the only way in. No Railway domain or TCP proxy.
  const openclaw = service("openclaw", {
    source: github(sourceRepository, { branch: sourceBranch }),
    build: {
      builder: "DOCKERFILE",
      dockerfilePath: "Dockerfile",
      watchPatterns: ["Dockerfile", "config/**", "scripts/**", "tools/**"],
    },
    // OpenClaw runs one Gateway per state directory, and Railway cannot share a
    // volume between replicas: exactly one instance, in the volume's region.
    replicas: { [region]: 1 },
    deploy: {
      // Service-level commands replace the image CMD, so keep its full plugin
      // selection and startup wrappers explicit in Railway-managed projects.
      startCommand,
      requiredMountPath: "/data",
      // /startupz is 200 once the Gateway admits traffic, which includes
      // Tailscale Serve being up. It ignores channel health, so a revoked
      // Telegram token cannot fail every deploy. The sidecar relays it from
      // PORT to the loopback-only Gateway.
      healthcheckPath: "/startupz",
      // Full Doctor repair runs on image activation; routine boots admit state.
      healthcheckTimeout: 600,
      // External supervisor mode restarts by exiting cleanly, so Railway must
      // restart on every exit, not only on failures.
      restartPolicyType: "ALWAYS",
      // Matches OpenClaw's own stop budget (315s drain + reserve + margin).
      drainingSeconds: 330,
    },
    volumeMounts: { "/data": openclawState },
    // No PORT variable: Railway then injects PORT=8080, where the sidecar
    // relays health checks.
    env: {
      // Doctor's disposable SQLite read snapshots belong on fast container
      // storage; HOME is on the slower persistent volume for credentials.
      XDG_CACHE_HOME: "/tmp",
      NPM_CONFIG_CACHE: "/tmp/npm",
      // The marketplace template uses this supported variable because its
      // editor exposes the health path without a timeout field.
      RAILWAY_HEALTHCHECK_TIMEOUT_SEC: "600",
      OPENCLAW_GATEWAY_TOKEN: preserve(),
      OPENCLAW_GATEWAY_STARTUP_TRACE: preserve(),
      OPENCLAW_PLUGIN_LIFECYCLE_TRACE: preserve(),
      // Used once, to log the container in to your tailnet on first boot.
      TS_AUTHKEY: preserve(),
      TS_HOSTNAME: preserve(),
      ANTHROPIC_API_KEY: preserve(),
      // The Gateway's name in OpenClaw's machine picker. The Tailscale machine
      // name, and so the tailnet address, is derived from it at first login
      // ("My Gateway" -> my-gateway); without it, both are openclaw.
      OPENCLAW_MACHINE_DISPLAY_NAME: preserve(),
      // Password for gog's token file; see documentation/TOOLS.md.
      GOG_KEYRING_PASSWORD: preserve(),
      // Opt-in webhooks; see documentation/WEBHOOKS.md.
      OPENCLAW_RAILWAY_WEBHOOKS: preserve(),
      OPENCLAW_HOOKS_TOKEN: preserve(),
      OPENCLAW_GMAIL_PUSH_TOKEN: preserve(),
    },
  });

  // Must match the project name given to `railway init --name`.
  return project("openclaw", {
    resources: [openclaw, openclawState],
  });
});
