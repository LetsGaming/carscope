import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../../scripts/states.ts", import.meta.url));

test("the state generator leaves a directory with a database alone", () => {
  const dir = mkdtempSync(join(tmpdir(), "carscope-states-"));
  try {
    writeFileSync(join(dir, "carscope.sqlite"), "real data");
    const run = spawnSync(process.execPath, ["--experimental-strip-types", SCRIPT, dir], { encoding: "utf8" });
    assert.notEqual(run.status, 0);
    assert.match(run.stderr, /already holds a database/);
    assert.equal(existsSync(join(dir, "carscope.offline")), false);
    assert.equal(readFileSync(join(dir, "carscope.sqlite"), "utf8"), "real data");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
