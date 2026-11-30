import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

const repository = new URL("..", import.meta.url).pathname;
const inputs = ["Dockerfile", "tests/image.test.sh", "tests/source-regression-key.sh", "scripts/check-slack-routing.ts", "scripts/openclaw-plugin-capture.patch"];

// A copy of just the files the key reads, so each test can change one of them.
function withCopy(change: (root: string) => void = () => {}) {
  const root = mkdtempSync(path.join(tmpdir(), "source-regression-key-"));
  try {
    for (const input of inputs) {
      mkdirSync(path.dirname(path.join(root, input)), { recursive: true });
      cpSync(path.join(repository, input), path.join(root, input));
    }
    change(root);
    const result = spawnSync("sh", [path.join(root, "tests/source-regression-key.sh")], { encoding: "utf8" });
    return { status: result.status, key: result.stdout.trim(), error: result.stderr };
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
}

const baseline = withCopy();

function editDockerfile(root: string, edit: (source: string) => string) {
  const file = path.join(root, "Dockerfile");
  writeFileSync(file, edit(readFileSync(file, "utf8")));
}

test("the key is a stable SHA-256 of the current tree", () => {
  assert.equal(baseline.status, 0, baseline.error);
  assert.match(baseline.key, /^[0-9a-f]{64}$/);
  assert.equal(withCopy().key, baseline.key);
});

test("the key changes with the source patch", () => {
  assert.notEqual(withCopy((root) => appendFileSync(path.join(root, "scripts/openclaw-plugin-capture.patch"), "\n")).key, baseline.key);
});

test("the key changes with a script copied into the source stage", () => {
  assert.notEqual(withCopy((root) => appendFileSync(path.join(root, "scripts/check-slack-routing.ts"), "\n")).key, baseline.key);
});

test("the key changes with the source stages of the Dockerfile", () => {
  const key = withCopy((root) => editDockerfile(root, (source) => source.replace(/^ENV GIT_COMMIT=/m, "ENV OPENCLAW_KEY_TEST=1 \\\n    GIT_COMMIT="))).key;
  assert.notEqual(key, baseline.key);
});

test("the key changes with the source regression build command", () => {
  const file = (root: string) => path.join(root, "tests/image.test.sh");
  const key = withCopy((root) => writeFileSync(file(root), readFileSync(file(root), "utf8").replace("--shm-size=1g", "--shm-size=2g"))).key;
  assert.notEqual(key, baseline.key);
});

test("the key ignores Dockerfile changes after the source test stage", () => {
  assert.equal(withCopy((root) => editDockerfile(root, (source) => `${source}\n# a later comment\n`)).key, baseline.key);
});

test("the key fails loudly when the stage boundary disappears", () => {
  const result = withCopy((root) => editDockerfile(root, (source) => source.replace("FROM openclaw-source AS openclaw-build", "FROM openclaw-source AS renamed-build")));
  assert.notEqual(result.status, 0);
  assert.equal(result.key, "");
});
