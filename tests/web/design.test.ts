import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SRC = fileURLToPath(new URL("../../apps/web/src/", import.meta.url));
const TOKEN_FILE = "styles/tokens.css";

/** The rules of docs/design.md that a text search can decide. */
const RULES = {
  rawColor: /#[0-9a-fA-F]{3,8}\b(?![-\w])|\b(?:rgba?|hsla?)\(/g,
  rawSize: /(?:font-size|padding[\w-]*|margin[\w-]*|gap|border-radius)\s*:[^;{}]*?(?<![\w-])\d*\.?\d+(?:px|rem|em)/g,
  decoration: /box-shadow|(?:linear|radial|conic)-gradient\(|backdrop-filter|text-transform:\s*uppercase|letter-spacing:\s*\.?[0-9]/g,
  emDash: /\u2014/g,
  arrow: /[\u2190-\u2193]|&[lr]arr;/g,
  informal: /\b[Dd]ein(?:e[mnrs]?)?\b/g,
} as const;

type Rule = keyof typeof RULES | "unknownToken";
type Counts = Partial<Record<Rule, number>>;

function lint(source: string, defined: ReadonlySet<string>, isTokenFile: boolean): Counts {
  const counts: Counts = {};
  const styles = isTokenFile ? source : [...source.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join("\n");
  for (const [rule, pattern] of Object.entries(RULES) as [keyof typeof RULES, RegExp][]) {
    if (isTokenFile && (rule === "rawColor" || rule === "rawSize")) continue;
    const text = rule === "rawColor" || rule === "rawSize" || rule === "decoration" ? styles : source;
    const found = text.match(pattern)?.length ?? 0;
    if (found > 0) counts[rule] = found;
  }
  // `--tone-${n}-back` is built at run time, so a name ending in "-" is not checkable.
  const unknown = [...source.matchAll(/var\((--[\w-]+)/g)]
    .map((m) => m[1] ?? "")
    .filter((name) => !name.endsWith("-") && !defined.has(name));
  if (unknown.length > 0) counts.unknownToken = unknown.length;
  return counts;
}

const definitions = (source: string): string[] => [...source.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1] ?? "");

/** What was already there. A count may fall and must never rise. */
const BASELINE: Readonly<Record<string, Counts>> = {
  "components/ApiKeyField.vue": { rawSize: 6 },
  "components/FilterBar.vue": { rawSize: 10, emDash: 1 },
  "components/HeldList.vue": { rawSize: 5 },
  "components/MarketPane.vue": { rawSize: 22, informal: 1 },
  "components/PhotoFrame.vue": { rawSize: 3 },
  "components/PhotoGallery.vue": { rawSize: 6 },
  "components/ResultRow.vue": { rawSize: 16, emDash: 1 },
  "components/SearchRail.vue": { rawSize: 7 },
  "components/SourcePanel.vue": { rawSize: 7, emDash: 2 },
  "views/VehicleView.vue": { rawSize: 10, arrow: 1 },
  "views/WorkspaceView.vue": { rawSize: 16, emDash: 1 },
};

const files = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((f) => f.endsWith(".vue") || f.endsWith(".css"))
  .map((f) => ({ name: relative(SRC, join(SRC, f)).replaceAll("\\", "/"), source: readFileSync(join(SRC, f), "utf8") }));

test("no file breaks a design rule more often than its baseline", () => {
  const tokens = files.find((f) => f.name === TOKEN_FILE);
  assert.ok(tokens, "tokens.css exists");
  const worse: string[] = [];
  for (const file of files) {
    const defined = new Set([...definitions(tokens.source), ...definitions(file.source)]);
    const counts = lint(file.source, defined, file.name === TOKEN_FILE);
    for (const [rule, n] of Object.entries(counts) as [Rule, number][]) {
      const allowed = BASELINE[file.name]?.[rule] ?? 0;
      if (n > allowed) worse.push(`${file.name}: ${rule} ${String(n)} (allowed ${String(allowed)})`);
    }
  }
  assert.deepEqual(worse, []);
});

test("every rule catches a bad component", () => {
  const bad = [
    "<template><p>\u2190 Zurück \u2014 dein Ziel</p></template>",
    "<style scoped>",
    ".a { color: #fff; padding: 7px; box-shadow: none; gap: var(--nope); }",
    "</style>",
  ].join("\n");
  assert.deepEqual(Object.keys(lint(bad, new Set(), false)).sort(), [...Object.keys(RULES), "unknownToken"].sort());
});

test("a clean component passes", () => {
  const good = "<template><p>Zurück</p></template>\n<style scoped>.a { color: var(--ink); border: 1px solid; gap: var(--s2); }</style>";
  assert.deepEqual(lint(good, new Set(["--ink", "--s2"]), false), {});
});
