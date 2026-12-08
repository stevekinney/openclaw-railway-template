# Upgrading and rolling back

The runtime extends the pinned OpenClaw image with a source-built capture engine patch in `scripts/openclaw-plugin-capture.patch`. `Dockerfile` pins the upstream source commit, archive checksum, Node image, Bun image, and released runtime image. The `openclaw-source-tests` Docker stage runs the capture and companion regression suites. The image test script requires this stage to pass before building and verifying the runtime image. Production builds independently inherit the same prepared source, regenerate runtime bundles and the matching Control UI, and install production dependencies from the patched source lockfile. They retain dependency audits and runtime guards without repeating the CI suites or inheriting test-generated artifacts. The release supplies the baseline plugin selection. The template also composes ACPX, Slack, Lobster, Firecrawl, Exa, and TypeSafe from the pinned source into the image, including their production dependencies. The canonical package composition updates the host manifest and artifact inventories; an offline lockfile update may add only existing locked dependencies to the root importer. Changes to resolved packages, integrity records, other importers, overrides, patches, or existing dependency entries fail the build. The production install then validates the composed manifest with the frozen lockfile. The patch removes a duplicate cold-copy hashing pass and keeps disposable plugin execution copies in container temporary storage. Warm receipt comparison verifies ordinary copied files before deciding whether to replay native bytes, so unchanged native executables are not reread. Native admission custody is shared across compiled module graphs, preserving verified receipts and artifact ownership between startup phases. Published native plugin artifacts stay on the volume, and explicit inspection storage scopes remain honored. Receipt framing, original-source verification, native admission, and capture cleanup retain their existing checks.

The template also enables image activation receipts: a new OpenClaw build runs full Doctor repair before Gateway, while routine boots of that build use Gateway state admission. After an unclean container exit, admission waits within its existing budget for uncertain ownership to resolve; it never reads through a fresh foreign ownership record.

OpenClaw 2026.11 retired heartbeat configuration (`agents.defaults.heartbeat`, per-agent `heartbeat`, and channel `heartbeatVisibility`). The baseline seed no longer sets a heartbeat policy. On first activation of a 2026.11 image, Doctor converts an existing heartbeat configuration into an editable automation and refuses Gateway startup until that conversion succeeds. Plugin installation refuses a config that still has those keys, so activation runs `openclaw config validate` first and, when it fails, runs Doctor before installing the selected plugins; Doctor then runs again after the install as usual. `tests/image.test.sh` boots a volume with pre-2026.11 heartbeat and `skills.workshop` settings to cover this. After the upgrade, verify the converted automation's cadence, target, active hours, model, and scratch against the pre-upgrade configuration.

Doctor's settled preflight reuse ([#180576](https://github.com/openclaw/openclaw/pull/180576)), Gateway's per-plugin startup borrowing ([#184246](https://github.com/openclaw/openclaw/pull/184246)), and the plugin-generation preparation worker ([#188890](https://github.com/openclaw/openclaw/pull/188890)) are upstream since 2026.11, so the patch no longer carries them.

Upstream 2026.11 prepares up to four independent external plugins at once, bounded by available CPUs, with evaluation, registration, and diagnostics in manifest order; the patch keeps only regressions for joining and releasing pending captures when an inventory retires. The patch places disposable execution copies made by the preparation worker in container temporary storage, while native roots and explicit inspection storage keep their placement. Upstream's copy-time content hash is retained: it is what detects a destination replaced after its copy closed.

Codex declares the individual legacy sidecars and session indexes that its migration can modify, plus the shared SQLite database. Recovery inventory excludes read-only transcripts and unrelated session files, avoiding whole-directory captures. The source-test stage runs this inventory regression alongside the Codex worker checks.

Healthy shared-state maintenance leaves `PRAGMA user_version`, schema metadata, and SQLite bytes unchanged. Real version or ownership repairs still write their metadata and pass the existing admission checks. This removes writes that changed an otherwise healthy database during every maintenance pass.

Deferred legacy config repairs also preserve authored include identities when a configuration directory is addressed through a symlink. Canonical aliases used for file watching do not require duplicate write identities. Missing hashes or targets, source edits, and profile changes still refuse the prepared write.

Within each database backup, Doctor reuses the committed-content digest only when the exact raw generation and complete WAL header match. Each inspection still reads and verifies the source generation and WAL header before and after; a failed inspection does not seed that database’s cache. The cache ends with the backup operation. Database discovery and backup workers use the existing private SQLite staging owner under `XDG_CACHE_HOME`, so the template's `/tmp` setting also applies to their disposable copies. Verified backup output and its final directory sync remain on `/data`. Before a full integrity scan, prepared private database images are read sequentially with a bounded buffer. The early digest grants no admission and never replaces the later content hash or either full integrity check; live source files are not prefetched. Failed or interrupted Doctor runs never record activation. The receipt is private, atomically replaced, and bound to the build, applied patch, entrypoint, profile, and state selection.

Bundled workers resolve `openclaw/plugin-sdk/*` through a self-link to the exact packaged host. Keep `/app/node_modules/openclaw` linked to `/app` after pruning; parent-process SDK resolution hooks do not carry into worker threads. The image build runs a real Codex history-worker round trip and rejects missing or foreign host links, mismatched versions, and incomplete worker results.

Standalone Doctor recovery captures retain the newest three sealed copies for up to 30 days. The current repair capture stays protected. Incomplete captures, captures with recorded outcomes, and update-associated recovery copies are excluded from automatic retirement. Retirement runs after a new pre-repair capture is sealed, under Doctor maintenance custody, and rechecks each candidate before deletion. This bounds repeated activation snapshots without changing update rollback evidence.

A consistent backup restored with a matching activation receipt follows the same-image Gateway admission policy. Restoring state does not trigger a fresh Doctor recovery capture by itself. To require full Doctor repair and a new recovery capture after a restore, remove `/data/.openclaw/railway-image-activation.json` before starting the container.

An upgrade must update the runtime image and source revision together, revalidate or remove the patch against that release, and run the image tests. The build fails if the patch no longer applies or the rebuilt version differs from the runtime image. The Gateway never updates itself in place: `OPENCLAW_SUPERVISOR_MODE=external` refuses self-update, and `OPENCLAW_NO_AUTO_UPDATE=1` disables automatic update checks and applies.

### 2026.11.11 rebase

The patch was rebased from 2026.10.5 to 2026.11.11 (source `a257c0f4`). It shrank from 180 files to 50 because upstream now owns most of the earlier work: the duplicate-scan and borrowing fixes, the preparation worker, concurrent plugin preparation, digest reuse on exact database generations, guarded small-file copies, bounded Doctor recovery retention, and healthy-maintenance metadata stability. The patch still carries the image activation receipt and `--select-bundled-plugin` adapter in `docker-entrypoint.mjs` (layered on upstream's container capture marker), ordered multi-source `plugins install`, npm caches under `XDG_CACHE_HOME`, shared dependency links, disposable execution placement, native admission custody shared across module graphs, readonly admission waiting on namespace ownership, private SQLite staging and prefetch, the retention recheck before deletion, the include-identity repair, the Codex inventory declarations, and dependency overrides for Undici (mailauth), Zod (Copilot SDK), and hono 4.13.19 with `@hono/node-server` 2.1.11 (ACP adapters; without them the acpx `npm audit` gate fails). The release image and builders moved from Debian bookworm to trixie with it. The state database schema moves from 20 to 40 and agent databases from 25 to 42, so expect a long first activation.

### 2026.12.3 upgrade

OpenClaw 2026.12.3 uses state schema 41 and agent schema 43. When upgrading from 2026.11.11, Doctor advances the state database from 40 to 41 and agent databases from 42 to 43 on first activation. Take and verify both backups below before merging. See the [OpenClaw 2026.12.3 release](https://github.com/openclaw/openclaw/releases/tag/v2026.12.3).

Upstream 2026.12.3 removed `getCommandOptionsWithRootOptions` from `cli-root-options.mjs`, which the patched `docker-entrypoint.mjs` uses to separate root options from `gateway run` options. The capture patch restores that function and its type declaration, so it now touches 52 files. It also overrides `cross-spawn` to 7.1.2 in `pnpm-workspace.yaml` and `pnpm-lock.yaml`: the ACP adapters pulled in 7.0.6, which the image's `npm audit` gate rejects (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f).

The pinned source commit is `c690870c055d6fa0c7b421b5e95ed207b2f79704`; its codeload archive checksum is `123aed87aa59c79a70d410b5a9ea61fe5b69b32a305b37fc6b948d32126a892e`. The complete capture patch SHA-256 is `ca31c9cb1c10cb8756e9832a668bc74dc802ff29f596409fb6e1e278b6ddbbaa`. The companion routing patch is pinned to `stevekinney/openclaw-plugin-slack-workspace` commit `c957fdd99332f16c7e1e55eb4e2da66e391914a9` (66 paths, SHA-256 `4bd8de775ec5965acc2e4ea6b10f4f0911edfc6b3bd56a0ecb03ed32df0bdb4d`). The build applies the capture patch first, then the routing patch, and runs the changed source tests before building either image, including the regression that interaction routing events retain their Slack channel discriminator.

**Merging to `main` deploys.** Railway builds and deploys every push to the
branch it watches. Treat the merge of an upgrade PR as the deploy step below.

## Slack routing companion

Every image build also applies the complete Slack routing companion from `stevekinney/openclaw-plugin-slack-workspace`. `Dockerfile` pins an immutable Git commit and the patch’s SHA-256 checksum. The build verifies the upstream source commit and version against the selected release image, checks and applies both patches, runs the routing regressions and complete Slack suite, and rebuilds the selected bundled channels. Slack is selected explicitly because the upstream release excludes it. Its production dependencies use OpenClaw’s package-lock generator, which validates versions and integrity against the source pnpm lockfile, followed by `npm ci`. The image retains that production lockfile beside the Slack channel. A conflicting or incomplete upgrade fails before deployment. Never remove a gate or the routing patch to make an upgrade build pass.

The final image records `slackRoutingPatchDigest` and `slackRoutingContractVersion` in `/app/dist/build-info.json`. Its runtime check activates an isolated registry through the real OpenClaw plugin loader, registers the routing hook and interactive handler, and requires a registration receipt. All six selected stock plugins must complete full registration and activation with source paths and versions matching the host. Missing dependencies, shadowed bundles, and mismatched versions reject the image. The probe blocks network access and uses disposable state. Image tests repeat the check and compare the image's digest with the Dockerfile pin.

Shared runtime chunks under `/app/dist` resolve packages through `/app/dist/node_modules`. The build links each selected plugin's source-installed production packages there, while each plugin keeps its own audited dependency tree. Repeated links must resolve to the same canonical package; conflicting owners fail the build. A successful metadata inspection alone does not prove that full registration can resolve these shared imports.

Select the image’s matched Slack channel once with `openclaw plugins install slack` after deploying this companion image. The supported bundled installer persists `/app/dist/extensions/slack` as both source and install path. That stable path resolves to each new image’s rebuilt channel, so an older separately installed archive cannot shadow it. Preserve the Slack account settings and the `slack-workspace` routing configuration. Verify the selected source with `openclaw plugins info slack --runtime --json`; it must identify the image’s bundled path and current release version.

When upgrading OpenClaw, update the release image, source commit/archive checksum, and builder/runtime Node pins together as required by that release. Rebase the companion patch in the plugin repository, run its tests against the new source, commit and push it, then update the immutable patch URL and checksum here. Keep the image’s full test suite green before merging. A version upgrade is not complete until retained-state startup, both Slack connections, exact-session thread replies, Block Kit inputs, and archived-session fallback pass. Routing must stay enabled throughout these checks; disabling it does not satisfy the upgrade gate.

## Image-owned ACPX runtime

The image also builds [ACPX](https://docs.openclaw.ai/plugins/reference/acpx) from the pinned host source. Its production dependencies come from the same source lockfile, with the generated npm lockfile retained beside the plugin. The build replaces the dependency directory completely and verifies ACPX registration, source path, and version through the real host with network access blocked. Missing or mismatched ACPX bundles reject the image. The builder and final runtime verify their resolved Zod, qs through Express, DOMPurify, markdown-it, KaTeX, Undici, and Express body-parser versions. Each selected plugin dependency install must also pass `npm audit`; warnings cannot silently pass the image build.

For a volume with an older separately installed ACPX package, select the image-owned copy once with `openclaw plugins install acpx --no-enable`. This preserves existing enablement while the supported installer replaces the installation record and package. Preserve ACPX configuration and session state; do not delete its state directory. Read back `openclaw plugins info acpx --runtime --json`: the source and installation path must resolve under `/app/dist/extensions/acpx`, and its version must match the host. That stable path follows later image upgrades instead of leaving an older archive on the volume in charge.

The default image command selects all six matched stock plugins before Doctor starts. This replaces retained stock packages through the supported installer while preserving enablement and authored configuration. If Railway already has a custom start command, set it to the complete command below. Railway replaces the image entrypoint when a custom start command is set, so the privilege drop and `tini` must remain in the command. Name each program by its absolute path: after the entrypoint drops to `node`, a bare name is looked up on `node`'s `PATH`, which includes tools on the volume, and the activation adapter only accepts the image's own `/usr/local/bin/node`.

```sh
/usr/local/bin/openclaw-railway-entrypoint /usr/bin/tini -s -- /usr/local/bin/node /app/docker-entrypoint.mjs /usr/local/bin/node /app/openclaw.mjs --select-bundled-plugin acpx --select-bundled-plugin slack --select-bundled-plugin lobster --select-bundled-plugin firecrawl --select-bundled-plugin exa --select-bundled-plugin typesafe gateway --bind loopback --tailscale serve --auth token
```

The activation adapter validates every selected bundle's image path, manifest identity, and matching host version before starting one supported `plugins install <ids...> --no-enable` command. The installer processes sources in order, with a fresh configuration read, lifecycle lease, and persistence transaction for each source. A failed source stops the batch and preserves earlier successful commits. Selection then runs full Doctor and records activation only after success. Failed or interrupted installation prevents Doctor, Gateway, and receipt publication. The receipt includes the ordered selection list, so an identical image and command reuse the completed activation on routine restarts. Changing the image, selection list, or selection order requires a new activation. Keep the verified selection command for later restarts; Railway can replay a deployment's historical command even after the service setting changes.

Preserve Slack configuration and channel state. After readiness, inspect each selected plugin and verify that its source and installation path resolve under `/app/dist/extensions/<id>` and its version matches the host. The image tests also create old Lobster and Exa packages, select both image bundles in one command, and verify configuration preservation and retirement of the old recorded installation paths.

Both direct npm commands and OpenClaw-managed installs keep disposable download caches in `/tmp/npm`; the installer derives this path from `XDG_CACHE_HOME=/tmp` unless an operation supplies its own cache directory. Recovery captures, published native artifacts, and plugin state remain on `/data`.

## Review the release

- Release notes: <https://github.com/openclaw/openclaw/releases>. A GitHub
  release body only links to the notes; the text is in the repository at
  `CHANGELOG/<version>.md` (`gh api repos/openclaw/openclaw/contents/CHANGELOG/<version>.md -H 'Accept: application/vnd.github.raw'`).
  The npm package carries the same `CHANGELOG.md` and the docs for that exact version:
  `npm pack openclaw@<version> && tar xzf openclaw-<version>.tgz package/CHANGELOG.md package/docs`.
- Read every release between the pinned version and the new one, not only the
  newest; a skipped release's breaking change is still yours.
- Look for config migrations, retired keys, database schema changes, Node
  version changes, and anything under "Upgrading very old versions".
- Check what this template depends on: the `gateway` flags in the Dockerfile's
  `CMD` (`--bind`, `--tailscale`, `--auth`), the keys in
  `config/openclaw.seed.json`, `openclaw doctor --fix` and `docker-entrypoint.mjs`
  (the stock entrypoint), Tailscale Serve, and the `/app/dist/machine-name-*.mjs`
  file that `scripts/patch-machine-display-name.mjs` edits.
- Pick stable releases (`latest`). Avoid `-beta` tags. OpenClaw also publishes
  an `extended-stable` line if you prefer a slower cadence.

## Update the pins

Dependabot opens a PR for new image tags weekly (`.github/dependabot.yml`), and
updates tag and digest together. To do it by hand:

```bash
version=2026.12.3   # example; confirm the latest stable tag first
docker buildx imagetools inspect "ghcr.io/openclaw/openclaw:$version" --format '{{json .Manifest}}' | jq -r .digest
# edit Dockerfile: FROM ghcr.io/openclaw/openclaw:<version>@sha256:<digest>
```

Update the source revision and archive checksum in the build stage at the same time, then verify the capture patch against the new source. The Tailscale binaries have their own `FROM … AS tailscale` line; see [Tailscale upgrades](#tailscale-upgrades).

The image build runs `scripts/patch-machine-display-name.mjs` against OpenClaw's
compiled `machine-name-*.mjs` and fails if that code changed shape. When an
upgrade trips it, look at that one file in the new image, adapt the patch, and
keep `OPENCLAW_MACHINE_DISPLAY_NAME` working; if OpenClaw gained a setting for
the Gateway's display name, use that and delete the patch.

## Build and validate

CI (`.github/workflows/ci.yml`) runs the static checks first (type-check,
config tests, `node --check`, ShellCheck, Hadolint), then, only if they pass,
builds the image and runs `tests/image.test.sh` against it on every PR. A
separate job also builds the image for `linux/arm64` without running it: `gh`
and `gog` take different checksum branches there, and the tests only run on
amd64. The ShellCheck and Hadolint images are pinned by digest in the workflow,
so bump those by hand. Among other things, it checks that `openclaw --version`
inside the built image equals the `FROM` tag, that a fresh volume boots, that an
existing volume survives a restart, and that auth, proxy attribution, the health
relay, and the security audit still behave. With the optional
`TAILSCALE_TEST_AUTHKEY` repository secret (a reusable, ephemeral auth key), it
also logs a node in to your tailnet and checks Tailscale Serve end to end;
Dependabot pull requests don't receive secrets, so they run the core tier only.
Don't merge on red.

The `openclaw-source-tests` stage runs the OpenClaw test files that the capture patch and the Slack routing patch add or change, read from the patches themselves; OpenClaw's own CI runs the rest of its suites for each release. It is still the slowest part of that job, so CI runs it only when its inputs change. `tests/source-regression-key.sh` hashes the Dockerfile through the end of that stage (every base image digest, the source commit and archive checksum, the Slack routing patch checksum), the local files it copies in (the capture patch and `scripts/check-slack-routing.ts`), and the `docker build` command that runs it. A passing run records that key in the Actions cache; a later run with the same key skips the stage and says so in its log. A pin bump, a docs change, or a change to the runtime stages reuses the earlier pass; changing either patch, the source pin, or a source-stage base image reruns it. Running `tests/image.test.sh` locally always runs the stage.

To test an upgrade against a copy of real state, restore an OpenClaw backup
archive (step 4) into a local Docker volume and start the new image on it.

## Back up

Two complementary backups; take both before merging an upgrade.

**Railway volume backup** (restorable in place, whole volume): in the dashboard,
`openclaw` service → **Backups** → **Create backup**. Manual backups are limited
to 50% of the volume size; grow the volume first if needed. This was not
available on the Hobby plan, and Railway's backup docs don't name the plans that
include it. Without it, the OpenClaw archive below is your backup.

**OpenClaw archive** (portable, verified, off-platform):

```bash
railway ssh --service openclaw -- sh -c 'install -d -o node /tmp/openclaw-backup && openclaw backup create --verify --output /tmp/openclaw-backup && ls /tmp/openclaw-backup'
scp <service-instance-id>@ssh.railway.com:/tmp/openclaw-backup/<archive>.tar.gz .
```

(The service instance ID is in the dashboard: ⌘K → **Copy Service Instance
ID**.) `/tmp` is wiped on redeploy, so copy the archive off first. Always pass
`--output`: the default is the current directory, `/app`, which the `node` user
can't write. Archives contain credentials; store them like secrets. SQLite files
belonging to the bundled Codex runtime are archived as raw bytes with a warning.

## Deploy

Merge the PR. On first activation of the new build, OpenClaw's entrypoint runs `openclaw doctor --fix`
under exclusive state ownership before the Gateway starts, which applies config
and database migrations. Before changing a database schema, Doctor saves
`<database>.pre-startup-migration-<id>.bak` copies beside the originals. The
health check allows 600 seconds for Doctor and Gateway startup together.

Test upgrades against retained state before merging. On Railway, the 2026.10.5 upgrade spent over eight minutes in Doctor inspecting plugins and databases, then exceeded the previous 600-second health-check window during Gateway startup. A successful fresh-volume test does not verify this path. Check the full deployment's startup duration and require `/startupz` to return 200 within the configured window.

The initial recovery deployment took 10 minutes 9 seconds from container start to Gateway readiness: Doctor used 7 minutes 48 seconds and Gateway startup used about 99 seconds. `HOME=/data/home` put disposable SQLite inspection snapshots on the slow persistent volume. Setting `XDG_CACHE_HOME=/tmp` reduced the next full boot to 6 minutes 21 seconds; a diagnostic repeat took 7 minutes 34 seconds. Both passed `/startupz`, and the timeout returned to 600 seconds. A controlled five-snapshot test took 32.7 seconds on the persistent volume and 3.1 seconds in `/tmp`, with matching row counts and successful integrity checks.

The earlier hashing and image-activation changes reduced first activation to 6 minutes 37 seconds (including 4 minutes 7 seconds in Doctor) and a same-image restart to approximately 3 minutes 23 seconds. That restart still copied ordinary plugin dependencies onto the persistent volume. The current patch moves those disposable execution copies to temporary storage; published native artifacts retain durable storage. Measure the complete deployment against retained state after applying the patch, including a same-image restart. A passing fresh-volume test cannot establish production startup performance.

Earlier phase tracing identified repeated plugin dependency capture and hashing, tracked by [OpenClaw issue #166526](https://github.com/openclaw/openclaw/issues/166526). This work is separate from schema migrations. The template patch retains source verification, independent plugin instance ownership, and recovery capture before mutation. Do not describe the entire Doctor duration as migration work or treat a longer timeout as a performance fix.

If Doctor can't migrate safely, the container exits with code **78** and Railway
keeps restarting it. Don't delete state or lock files; see
[TROUBLESHOOTING.md](TROUBLESHOOTING.md#exit-code-78).

## Verify

```bash
railway ssh --service openclaw -- openclaw --version     # the new version
railway ssh --service openclaw -- openclaw health
railway ssh --service openclaw -- openclaw status        # channels, agents
railway ssh --service openclaw -- openclaw security audit --deep
```

- **Desktop:** Mac app → Connection → **Test**. If the dashboard reports a
  protocol mismatch, hard-refresh or clear its site data.
- **Tailscale:** the deploy log shows `[tailscale] serve enabled: https://…/`
  again, with no new `logged in to Tailscale` line.
- **Channels:** send a Telegram DM; check `openclaw status` shows Telegram OK.

## Rolling back

**Rolling back the image does not roll back state.** Doctor migrates schemas
forward, and older releases refuse newer database schemas. A rollback is
therefore "old image + the backup taken before the upgrade":

1. Revert the upgrade commit and push. The old image starts and will likely
   refuse the migrated state (exit 78). That's expected, and safer than
   proceeding.
2. **Backups** → choose the pre-upgrade backup → **Restore**. Railway mounts a
   new volume from the backup and keeps the current one unmounted for
   inspection.
3. Review the staged change and **Deploy**. The old image now starts on the old
   state.

Anything written after the backup (conversations, pairings, config changes) is
lost in a rollback; the unmounted volume still has it if you need to recover
something by hand.

Tools you installed or updated on the volume (`~/.local`, Homebrew in
`/data/linuxbrew`) and Tailscale's node state (`/data/tailscale`) are part of
that volume state: an image rollback leaves them
as they are, and a volume restore returns them to the backup's versions.

Railway's **Rollback** button (redeploy a previous image) is only safe for
releases that did not migrate state; read the release notes first.

## Tool upgrades

The image's skill tools are a baseline; you can also update them on the volume
without a deploy ([TOOLS.md](TOOLS.md#keeping-tools-current)). To move the
baseline itself:

- **`gh`, `gog`**: downloaded in `Dockerfile` `RUN` steps, which Dependabot
  doesn't track. Change the version and both checksums (amd64 and arm64),
  copied from the release's checksums file (for `gh`:
  `gh release download v<version> -R cli/cli -p 'gh_*_checksums.txt'`; for
  `gog`: `checksums.txt` on the release). The build fails if a checksum doesn't
  match.
- **Release watch**: since Dependabot can't see those pins, the weekly
  `.github/workflows/release-watch.yml` reads `gh_version`, `gog_version`, and
  `brew_version` out of the `Dockerfile` and compares them with each project's
  latest GitHub release. It opens one issue, "Pinned tool releases are out of
  date", listing what is stale, updates it on later runs, and closes it when
  everything is current. It only reports; run it from the Actions tab
  (**Run workflow**) to check on demand.
- **Claude Code**: Dependabot proposes updates to `tools/package-lock.json`;
  merging one redeploys. By hand, change the version in `tools/package.json`
  and run `npm install --package-lock-only` in `tools/`.
- **Codex**: follows OpenClaw's own pin, so it moves with OpenClaw upgrades.
- **Debian packages** (`jq`, `tmux`, ImageMagick): not pinned; every rebuild
  installs Debian's current security updates. Redeploy periodically to pick
  them up. Because the packages float, rebuilding the same commit later is not
  byte-reproducible: the pinned images and downloads are identical, the apt
  layer is not.
- **Homebrew**: the `Dockerfile` pins the seed copied onto a new volume. An
  existing volume's Homebrew updates itself and ignores the seed. It pins the
  tag (`brew_version`) and the commit that tag points to (`brew_commit`), and
  the build fails if the clone's `HEAD` isn't that commit, so a moved tag can't
  change the seed. Get the commit with
  `git ls-remote https://github.com/Homebrew/brew refs/tags/<tag>` and change
  both together.

`tests/image.test.sh` checks that each tool runs.

## Tailscale upgrades

Dependabot proposes new `tailscale/tailscale` tags for the `FROM … AS tailscale`
line in `Dockerfile` (tag and digest together). The image copies only the
`tailscale` and `tailscaled` binaries from it, and CI checks that
`tailscale version` matches the tag. Node state on the volume carries across
versions; roll back by reverting the commit.

## Migrating from the two-service layout

Deployments created before Tailscale moved into the `openclaw` container had a
separate `tailscale` service and volume, raw TCP forwarding, and
`OPENCLAW_PUBLIC_ORIGIN`. The new image refuses to start on such a volume, with
a message naming the config commands below. This was run on a production
deployment on 2026-10-08, in this order; the Gateway was unreachable for about
3 minutes (steps 3–5).

0. **Back up.** Railway volume snapshots weren't available on the Hobby plan, so
   take OpenClaw's archive plus your home directory, copy both off Railway, and
   check them:

   ```bash
   railway ssh --service openclaw
   install -d -m 700 -o node -g node /tmp/backup
   as-node sh -c 'cd /tmp/backup && openclaw backup create --verify --output /tmp/backup'
   tar -C /data -czf /tmp/backup/home.tar.gz home && cd /tmp/backup && sha256sum * > SHA256SUMS
   ```

   Then from your machine, using the deployment instance ID (dashboard, or
   `railway deployment list` plus the API's `deployment { instances { id } }`):
   `scp <instance-id>@ssh.railway.com:/tmp/backup/* ./backup/` and
   `shasum -a 256 -c SHA256SUMS`. The archive and tarball contain credentials;
   keep them private.
1. **Set the auth key** on the `openclaw` service without redeploying (a new
   key: single-use, not ephemeral):

   ```bash
   pbpaste | tr -d '\n' | railway variable set TS_AUTHKEY --stdin --service openclaw --skip-deploys
   ```

2. **Migrate the config** from a shell on the running deployment. Order matters:
   OpenClaw rejects `tailscale.mode serve` while `bind` is `lan`.

   ```bash
   railway ssh --service openclaw -- openclaw config set gateway.bind loopback
   railway ssh --service openclaw -- openclaw config set gateway.tailscale.mode serve
   railway ssh --service openclaw -- openclaw config unset gateway.publicOrigin
   railway ssh --service openclaw -- openclaw config unset plugins.entries.device-pair
   ```

   Do steps 2–4 in one sitting: if the old container restarts in between, it
   can't start with this config. Deploying the new image fixes that.
3. **Deploy** the new image (merge it, or redeploy if `main` already has it).
4. **While it builds, free the machine name.** Stop the old `tailscale`
   deployment (dashboard, or the API's `deploymentStop`; keep its volume until
   you've verified the result), then remove the old `openclaw` machine in the
   Tailscale admin console. Otherwise the new container registers as
   `openclaw-1` and clients configured for `openclaw.<tailnet>.ts.net` stop
   connecting. If you see `logged in to Tailscale as openclaw-1 (asked for openclaw)`, the old machine was still registered. Expect `logged in to Tailscale as openclaw` and
   `[tailscale] serve enabled: https://openclaw.<tailnet>.ts.net/` in the new
   deployment's logs. A config with many plugins took about 2 minutes to pass
   the health check on first boot.
5. **Verify.** The Mac app reconnected on its own (pairings live on the
   `openclaw` volume); the dashboard opened signed in through tailnet identity;
   `openclaw qr` showed the `wss://` address; paired devices, agents, auth
   profiles, channels, and tool logins were unchanged.
6. **Remove the old service.** With the new `.railway/railway.ts`,
   `railway config plan` shows the `tailscale` service and
   `OPENCLAW_PUBLIC_ORIGIN` as deletions; `railway config apply` removes them.
   Deleting the variable redeploys the Gateway once (Railway can't skip that).
   Deleting the service left its `tailscale-state` volume behind, detached;
   delete it in the dashboard or with the API's `volumeDelete`.
7. **Tidy up.** Disable key expiry on the new machine (or tag it).

## Migrating from the previous deployment

Moving data from the old `arjunkomath/openclaw-railway-template` deployment is a
separate, approved operation and not covered here. Don't point this template at
the old volume.
