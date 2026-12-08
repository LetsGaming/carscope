import { spawn, execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

// usage: npm run a11y [-- <screenshot-dir>]
const root = resolve(import.meta.dirname, "..");
const shots = process.argv[2] ? resolve(process.argv[2]) : null;
const work = mkdtempSync(join(tmpdir(), "carscope-a11y-"));
const PORT = 8400 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const WIDTHS = [360, 544, 1024, 1440];
const SCENARIOS = ["few", "empty", "many"];
const ROLES = ["visitor", "owner"];
// docs/design.md, "Budgets (12 results)". FEW holds 4 active cars; "twelve" adds 8.
const BUDGET = { firstCar: { 1440: 280, 360: 420 }, pageHeight: { 1440: 1600 }, tabs: 2 };
const OWNER_PASSWORD = randomBytes(32).toString("base64url");
if (shots) mkdirSync(shots, { recursive: true });

execSync(`npx vite build --outDir "${join(work, "web")}" --emptyOutDir`, { cwd: join(root, "apps/web"), stdio: "pipe" });

async function serve(scenario, role) {
  const data = join(work, `${scenario}-${role}`);
  execSync(`node --experimental-strip-types scripts/states.ts "${data}" ${scenario}`, {
    cwd: root, stdio: "pipe",
  });
  const server = spawn(process.execPath, ["--experimental-strip-types", "apps/api/src/server.ts"], {
    cwd: root,
    stdio: "ignore",
    env: {
      ...process.env, ENV_FILE: join(work, "none"), DATA_DIR: data, WEB_ROOT: join(work, "web"),
      PORT: String(PORT), HOST: "127.0.0.1", COLLECT_ENABLED_SOURCES: "mock", COLLECT_INTERVAL_MINUTES: "0",
      COLLECT_BROWSER: "never", OWNER_PASSWORD,
    },
  });
  for (let i = 0; i < 100; i += 1) {
    if (await fetch(`${BASE}/api/sources`).then((r) => r.ok, () => false)) return server;
    await new Promise((done) => setTimeout(done, 100));
  }
  server.kill();
  throw new Error("the server did not start");
}

/** One login per server: the tries are limited. */
async function ownerCookie() {
  const res = await fetch(`${BASE}/api/session`, {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ password: OWNER_PASSWORD }),
  });
  const [name, value] = (res.headers.get("set-cookie") ?? "").split(";")[0].split("=");
  if (!res.ok || !value) throw new Error("the login failed");
  return { name, value, url: BASE };
}

const inspect = () => {
  const parse = (c) => (c.match(/[\d.]+/g) ?? []).map(Number);
  const lum = (rgb) => rgb.map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const mix = (top, under) => [0, 1, 2].map((i) => top[i] * (top[3] ?? 1) + under[i] * (1 - (top[3] ?? 1)));
  const background = (el) => {
    const chain = [];
    for (let e = el; e; e = e.parentElement) chain.unshift(parse(getComputedStyle(e).backgroundColor));
    return chain.reduce((acc, c) => (c.length ? mix(c, acc) : acc), [255, 255, 255]);
  };
  const shown = (el) => el.checkVisibility() && el.getBoundingClientRect().width > 1;
  const found = new Set();

  for (const el of document.querySelectorAll("body *:not(svg *)")) {
    if (!shown(el) || el.tagName === "OPTION" || el.closest("[disabled]")) continue;
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const style = getComputedStyle(el);
    const px = parseFloat(style.fontSize);
    const bg = background(el);
    const [hi, lo] = [lum(mix(parse(style.color), bg)), lum(bg)].sort((a, b) => b - a);
    const ratio = (hi + 0.05) / (lo + 0.05);
    const need = px >= 24 || (px >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5;
    if (ratio < need) found.add(`contrast ${el.tagName.toLowerCase()}.${el.className} ${ratio.toFixed(2)}`);
    if (px < 13) found.add(`text-size ${el.tagName.toLowerCase()}.${el.className} ${px}px`);
  }
  for (const el of document.querySelectorAll("a,button,input,select,summary")) {
    if (!shown(el)) continue;
    const box = (el.matches("input[type=checkbox]") ? el.closest("label") ?? el : el).getBoundingClientRect();
    if (box.width < 24 || box.height < 24) {
      found.add(`target ${el.tagName.toLowerCase()}.${el.className} ${Math.round(box.width)}x${Math.round(box.height)}`);
    }
  }
  for (const svg of document.querySelectorAll("svg[role=img]")) {
    const text = svg.querySelector("text");
    if (!text || !shown(svg)) continue;
    const scale = svg.viewBox.baseVal.width ? svg.getBoundingClientRect().width / svg.viewBox.baseVal.width : 1;
    const px = parseFloat(getComputedStyle(text).fontSize) * scale;
    if (px < 12.9) found.add(`chart-text ${px.toFixed(1)}px`);
  }
  if (document.documentElement.scrollWidth > innerWidth) found.add("overflow-x");
  if (document.querySelectorAll("main").length !== 1) found.add("landmark main");
  const levels = [...document.querySelectorAll("h1,h2,h3,h4")].filter(shown).map((h) => Number(h.tagName[1]));
  if (levels.filter((l) => l === 1).length !== 1) found.add("heading h1 count");
  if (levels.some((l, i) => i > 0 && l - levels[i - 1] > 1)) found.add("heading level skipped");
  return [...found];
};

async function budgets(browser, role, cookie) {
  for (const width of [1440, 360]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    if (cookie) await page.context().addCookies([cookie]);
    const where = `budget ${role} ${width}`;
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const measured = await page.evaluate(() => ({
      cars: document.querySelectorAll("article").length,
      firstCar: Math.round((document.querySelector("article")?.getBoundingClientRect().top ?? Infinity) + scrollY),
      pageHeight: document.documentElement.scrollHeight,
    }));
    if (shots) await page.screenshot({ path: join(shots, `twelve-${role}-${width}.png`), fullPage: true });
    // Tab to the skip link, follow it, then Tab until the focus is in the first car.
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    let tabs = 1;
    while (tabs <= BUDGET.tabs) {
      await page.keyboard.press("Tab");
      tabs += 1;
      if (await page.evaluate(() => document.querySelector("article")?.contains(document.activeElement))) break;
    }
    console.log(`${where}: ${measured.cars} cars, first at y=${measured.firstCar}, height ${measured.pageHeight}, ${tabs} tabs`);
    if (measured.cars !== 12) note("budget run does not show 12 cars", where);
    if (measured.firstCar > BUDGET.firstCar[width]) note(`budget first car over ${BUDGET.firstCar[width]}px`, where);
    if (measured.pageHeight > (BUDGET.pageHeight[width] ?? Infinity)) note(`budget page height over ${BUDGET.pageHeight[width]}px`, where);
    if (tabs > BUDGET.tabs) note(`budget over ${BUDGET.tabs} tabs to the first car`, where);
    await page.close();
  }
}

const failures = new Map();
const note = (finding, where) => failures.set(finding, [...(failures.get(finding) ?? []), where]);
const browser = await chromium.launch();
try {
  for (const role of ROLES) {
    const server = await serve("twelve", role);
    try {
      await budgets(browser, role, role === "owner" ? await ownerCookie() : null);
    } finally {
      server.kill();
      await new Promise((done) => server.once("exit", done));
    }
  }
  for (const scenario of SCENARIOS) {
    for (const role of ROLES) {
      // A server per role: a visitor's reads are limited per minute.
      const server = await serve(scenario, role);
      try {
        const cookie = role === "owner" ? await ownerCookie() : null;
        for (const colorScheme of ["light", "dark"]) {
          for (const width of WIDTHS) {
            const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme });
            if (cookie) await page.context().addCookies([cookie]);
            page.on("response", (res) => {
              if (res.status() >= 400) note(`status ${res.status()} ${new URL(res.url()).pathname}`, `${scenario} ${role}`);
            });
            const routes = scenario === "empty" ? ["/"] : ["/", "/fahrzeug/car-1", "/fahrzeug/car-2?suche=s1", "/fahrzeug/car-4"];
            const titles = new Set();
            for (const route of routes) {
              const where = `${scenario} ${role} ${route} ${width} ${colorScheme}`;
              const check = async (suffix) => {
                for (const finding of await page.evaluate(inspect)) note(finding, where + suffix);
                if (shots) {
                  const name = `${scenario}-${role}${route.replaceAll(/[/?=]/g, "-")}${suffix}-${width}-${colorScheme}.png`;
                  await page.screenshot({ path: join(shots, name), fullPage: true });
                }
              };
              await page.goto(BASE + route, { waitUntil: "networkidle" });
              if (route === "/") {
                // The first Tab is judged before anything has been clicked.
                await page.keyboard.press("Tab");
                const first = await page.evaluate(() => document.activeElement?.getAttribute("href"));
                if (first !== "#inhalt") note("first focus is not the skip link", where);
                const pick = page.locator("button.pick", { hasText: "Skyline R34" });
                if (await pick.isVisible()) await pick.click();
                await page.waitForLoadState("networkidle");
              }
              titles.add(await page.title());
              // Charts and their tables are checked open.
              const trend = page.getByRole("button", { name: "Marktverlauf zeigen" });
              if (await trend.isVisible()) await trend.click();
              for (const summary of await page.getByText(/als Tabelle$/).all()) await summary.click();
              await check("");
              if (route === "/") {
                await page.getByRole("button", { name: /^Quellen:/ }).click();
                await page.getByRole("button", { name: role === "owner" ? /^Zur Prüfung \(/ : /^Anmelden$/ }).click();
                // The disclosures a narrow screen has.
                for (const toggle of await page.locator(".toggle, .view-toggle").all()) {
                  if (await toggle.isVisible()) await toggle.click();
                }
                await check("-panels");
                // A narrow screen names the open search on its toggle.
                const long = page.locator("button.pick", { hasText: /^Zw{20}/ });
                await long.click();
                await page.waitForLoadState("networkidle");
                await check("-long-name");
              }
            }
            if (titles.size !== routes.length) note("routes share a page title", `${scenario} ${width}`);
            await page.close();
          }
        }
      } finally {
        server.kill();
        await new Promise((done) => server.once("exit", done));
      }
    }
  }
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}

for (const [finding, where] of [...failures].sort()) console.log(`${finding}  (${where.length}x, e.g. ${where[0]})`);
console.log(`${failures.size} distinct findings`);
process.exitCode = failures.size === 0 ? 0 : 1;
