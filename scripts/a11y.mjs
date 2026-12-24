import { spawn, execSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtempSync, mkdirSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";

// usage: npm run a11y [-- <screenshot-dir>]
const root = resolve(import.meta.dirname, "..");
const shots = process.argv[2] ? resolve(process.argv[2]) : null;
const work = mkdtempSync(join(tmpdir(), "carscope-a11y-"));
const PORT = 8400 + Math.floor(Math.random() * 400);
const BASE = `http://127.0.0.1:${PORT}`;
const WIDTHS = [360, 544, 768, 1024, 1440];
const SCENARIOS = ["few", "empty", "many"];
const ROLES = ["visitor", "owner"];
// docs/design.md, "Budgets (12 results)": the first car stays 8px inside its budget.
const BUDGET = { firstCar: { 1440: 520, 360: 540 }, pageHeight: { 1440: 1600 }, tabs: 2, scriptBytes: 182_000 };
// A visit 20 days old, so the saved search "s1" shows change marks.
const LAST_VISIT = JSON.stringify({ visitAt: new Date(Date.now() - 20 * 86_400_000).toISOString(), since: null });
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
  // Beside the pane the two columns scroll, never the page.
  if (location.pathname === "/" && matchMedia("(min-width: 75rem)").matches && document.documentElement.scrollHeight > innerHeight + 1) {
    found.add("page scrolls beside the columns");
  }
  if (document.querySelectorAll("main").length !== 1) found.add("landmark main");
  const levels = [...document.querySelectorAll("h1,h2,h3,h4")].filter(shown).map((h) => Number(h.tagName[1]));
  if (levels.filter((l) => l === 1).length !== 1) found.add("heading h1 count");
  if (levels.some((l, i) => i > 0 && l - levels[i - 1] > 1)) found.add("heading level skipped");
  return [...found];
};

/** "twelve" is a first visit; "notices" a return to a search that leaves cars out for two reasons. */
async function budgets(browser, scenario, role, cookie) {
  for (const width of [1440, 360]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    if (cookie) await page.context().addCookies([cookie]);
    const returning = scenario === "notices";
    if (returning) await page.addInitScript((visit) => localStorage.setItem("carscope.visit.s1", visit), LAST_VISIT);
    const where = `budget ${scenario} ${role} ${width}`;
    await page.goto(BASE, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    const measured = await page.evaluate(() => ({
      cars: document.querySelectorAll("article").length,
      notices: document.querySelectorAll(".left-out > p").length,
      changes: document.querySelector(".changes") !== null,
      about: document.querySelector("header .about") !== null,
      warning: document.querySelector(".market .over") !== null,
      firstCar: Math.round((document.querySelector("article")?.getBoundingClientRect().top ?? Infinity) + scrollY),
      pageHeight: document.documentElement.scrollHeight,
    }));
    if (shots) await page.screenshot({ path: join(shots, `${scenario}-${role}-${width}.png`), fullPage: true });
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
    if (measured.notices !== (returning ? 2 : 1) || measured.changes !== returning
      || measured.about !== (role === "visitor") || !measured.warning) {
      note("budget run does not show the state it measures", where);
    }
    if (measured.firstCar > BUDGET.firstCar[width]) note(`budget first car over ${BUDGET.firstCar[width]}px`, where);
    if (measured.pageHeight > (BUDGET.pageHeight[width] ?? Infinity)) note(`budget page height over ${BUDGET.pageHeight[width]}px`, where);
    if (tabs > BUDGET.tabs) note(`budget over ${BUDGET.tabs} tabs to the first car`, where);
    await page.close();
  }
}

/** Drives every action that removes or replaces a control, by keyboard. */
async function focusRun(browser, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  const settle = () => page.waitForTimeout(500);
  const button = (name, scope = "body") => page.locator(scope).getByRole("button", { name }).first();
  const press = async (target, key = "Enter") => {
    await target.focus({ timeout: 5000 });
    await page.keyboard.press(key);
    await settle();
  };
  const check = async (action) => {
    const lost = await page.evaluate(() => {
      const el = document.activeElement;
      return el === null || el === document.body || !el.checkVisibility();
    });
    if (lost) note(`focus lost after ${action}`, `focus ${width}`);
  };
  const act = async (action, target, key) => {
    await press(target, key);
    await check(action);
  };
  const closed = async (action, selector) => {
    await check(action);
    if (await page.locator(selector).count()) note(`still open after ${action}`, `focus ${width}`);
  };
  const reveal = async (toggle, panel) => {
    if (await page.locator(panel).count() === 0) await press(toggle);
  };
  const rail = async () => {
    const toggle = page.locator(".searches .toggle");
    if (await toggle.isVisible() && await toggle.getAttribute("aria-expanded") === "false") await press(toggle);
  };
  const naming = () => button(/^(Suche sichern|Umbenennen|Zur Prüfung senden)$/, ".searches .actions");
  const account = (name) => button(name, "header.app");
  const field = page.getByLabel("Name der Suche");

  /** With a pane the title chooses the car, and the pane leads to its page. */
  const openCar = async (action) => {
    await press(page.locator("article h3 a").first());
    const more = page.getByRole("link", { name: "Daten und Beschreibung ansehen" });
    if (await more.count()) await press(more);
    await check(action);
  };

  await page.goto(BASE, { waitUntil: "networkidle" });
  // A narrow screen keeps the search field inside the filter form.
  if (!await page.locator("form.filters button[type=submit]").isVisible()) await press(button("Filter ändern", "form.filters"));
  await act("search", page.locator("form.filters button[type=submit]"));

  await rail();
  await press(naming());
  await act("naming escape", field, "Escape");
  await press(naming());
  await act("naming cancel", button("Abbrechen", ".searches"));
  await press(naming());
  await field.fill("Vorschlag");
  await act("naming send", field);

  await reveal(account(/^Quellen:/), "section.sources");
  await press(account(/^Quellen:/), "Escape");
  await closed("sources escape on the toggle", "section.sources");

  await reveal(account("Anmelden"), "form.login");
  await press(page.locator("#password"), "Escape");
  await closed("login escape", "form.login");
  await reveal(account("Anmelden"), "form.login");
  await page.locator("#password").fill("falsch");
  await act("wrong password", page.locator("#password"));
  if (await page.locator("#password[aria-invalid=true][aria-describedby]").count() === 0) {
    note("wrong password is not marked", `focus ${width}`);
  }
  await page.locator("#password").fill(OWNER_PASSWORD);
  await act("login", page.locator("#password"));

  await reveal(account(/^Quellen:/), "section.sources");
  await press(page.locator("section.sources input").first(), "Escape");
  await closed("sources escape", "section.sources");

  const next = button("Weiter", ".pager");
  for (let i = 0; i < 20; i += 1) {
    if (await next.isDisabled()) break;
    await press(next);
  }
  await check("pager on the last page");

  await openCar("opening a car");
  await act("back link", page.getByRole("link", { name: "Alle Angebote" }));
  await openCar("opening a car again");
  await page.goBack();
  await settle();
  await check("history back");

  await act("car remove", page.locator("article .remove").first());
  await act("car undo", button("Rückgängig", "#inhalt"));

  await press(button("Ansehen", ".left-out"));
  await act("held release", button(/^Freigeben/, ".left-out, main"));

  await reveal(account(/^Zur Prüfung \(/), "section.queue");
  await act("queue accept", button(/annehmen$/, "section.queue"));
  await act("queue reject", button(/ablehnen$/, "section.queue"));
  await press(button(/annehmen$/, "section.queue"), "Escape");
  await closed("queue escape", "section.queue");
  await reveal(account(/^Zur Prüfung \(/), "section.queue");
  await act("last queue item", button(/annehmen$/, "section.queue"));

  await rail();
  await press(page.locator("button.pick", { hasText: "Skyline R34" }));
  await rail();
  await press(naming());
  await act("naming save", button("Sichern", ".searches"));

  await rail();
  await act("new search", button("Neue Suche", ".searches"));

  await rail();
  await press(page.locator("button.pick", { hasText: "Skyline R34" }));
  await rail();
  await act("search delete", button("Löschen", ".searches"));
  await act("search delete undo", button("Rückgängig", ".searches"));
  await rail();
  await act("search delete again", button("Löschen", ".searches"));
  await page.waitForTimeout(9000);
  await check("search delete undo expiring");

  await act("logout", account("Abmelden"));
  await page.close();
}

/** The undo line takes the removed row's place, with the focus, inside the viewport. */
async function undoRun(browser, width, cookie) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.context().addCookies([cookie]);
  const where = `undo ${width}`;
  await page.goto(BASE, { waitUntil: "networkidle" });
  const last = page.locator(".list article").last();
  const before = await page.locator(".list article").nth(-2).getAttribute("data-car");
  await last.locator(".remove").click();
  await page.waitForTimeout(500);
  const undo = await page.evaluate(() => {
    const button = document.querySelector('[data-focus="undo-car"]');
    const box = button?.getBoundingClientRect();
    const line = button?.closest(".undo");
    return {
      focused: button !== null && document.activeElement === button,
      inView: box !== undefined && box.top >= 0 && box.bottom <= innerHeight,
      after: line?.previousElementSibling?.getAttribute("data-car") ?? null,
      last: line !== null && line?.nextElementSibling === null,
    };
  });
  if (!undo.focused) note("undo line has no focus", where);
  if (!undo.inView) note("undo line is out of view", where);
  if (undo.after !== before || !undo.last) note("undo line is not where the car was", where);
  await page.close();
}

/** The list comes back from a car page, and a new page starts at its top. */
async function listRun(browser, width, cookie) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.context().addCookies([cookie]);
  const where = `list ${width}`;
  const settle = async () => {
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(500);
  };
  const state = () => page.evaluate(() => ({
    sort: document.querySelector("#view select")?.value,
    below: document.querySelector("#view input[type=checkbox]")?.checked,
    all: document.querySelectorAll("#view .segmented button")[1]?.getAttribute("aria-pressed") === "true",
    pager: document.querySelector(".pager span")?.textContent ?? "",
    y: Math.round(scrollY),
  }));
  /** With a pane the title only chooses the car; the pane leads to its page. */
  const toPage = async () => {
    const more = page.getByRole("link", { name: "Daten und Beschreibung ansehen" });
    if (await more.count()) {
      await more.click();
      await settle();
    }
  };
  const view = async () => {
    const toggle = page.locator(".view-toggle");
    if (await toggle.isVisible() && await toggle.getAttribute("aria-expanded") === "false") await toggle.click();
  };
  await page.goto(BASE, { waitUntil: "networkidle" });
  await view();
  await page.locator("#view select").selectOption("price");
  await settle();
  await page.locator(".pager").getByRole("button", { name: "Weiter" }).click();
  await settle();
  const top = await page.evaluate(() => {
    const heading = document.querySelector('[data-focus="list"]');
    // Beside a pane the list column scrolls by itself, so its top is the start.
    const column = document.querySelector("main");
    const start = column !== null && getComputedStyle(column).overflowY === "auto" ? column.getBoundingClientRect().top : 0;
    return { focused: document.activeElement === heading, y: (heading?.getBoundingClientRect().top ?? -1) - start };
  });
  if (!top.focused || top.y < -1 || top.y > 50) note("pager does not go to the list start", where);

  for (const [way, back] of [
    ["history back", () => page.goBack()],
    ["the back link", () => page.getByRole("link", { name: "Alle Angebote" }).click()],
  ]) {
    const link = page.locator(".list article h3 a").nth(9);
    await link.evaluate((el) => el.scrollIntoView({ block: "center" }));
    const before = await state();
    const car = await link.evaluate((el) => el.closest("[data-car]").dataset.car);
    await link.click();
    await settle();
    await toPage();
    if ((await state()).y !== 0) note("car page does not start at the top", where);
    await back();
    await settle();
    const after = await state();
    if (after.sort !== "price") note(`sort lost after ${way}`, where);
    if (!after.pager.startsWith("Seite 2 ")) note(`page lost after ${way}`, where);
    if (Math.abs(after.y - before.y) > 2) note(`scroll lost after ${way}`, where);
    const focused = await page.evaluate((id) =>
      document.activeElement?.matches(`[data-car="${id}"] h3 a`) ?? false, car);
    if (!focused) note(`the car that was open has no focus after ${way}`, where);
  }

  const gone = page.locator(".list article").nth(3);
  const goneId = await gone.getAttribute("data-car");
  const change = (method, path) => page.evaluate(([m, p]) =>
    fetch(p, { method: m, headers: { "x-carscope-request": "1" } }).then((r) => r.ok), [method, path]);
  await gone.locator("h3 a").click();
  await settle();
  await toPage();
  if (!await change("DELETE", `/api/vehicles/${goneId}`)) note("the car could not be removed", where);
  await page.goBack();
  await settle();
  if (!await page.evaluate(() => document.activeElement?.tagName === "H1")) {
    note("no focus on the heading when the open car is gone", where);
  }
  await change("POST", `/api/vehicles/${goneId}/restore`);

  await view();
  await page.getByRole("button", { name: "Auch beendete" }).click();
  await page.getByLabel("Nur unter Median").check();
  await settle();
  if (!(await state()).pager.startsWith("Seite 1 ")) note("a filter change keeps the old page", where);
  await page.locator(".pager").getByRole("button", { name: "Weiter" }).click();
  await settle();
  await page.reload();
  await settle();
  const reloaded = await state();
  if (!reloaded.below || !reloaded.all || !reloaded.pager.startsWith("Seite 2 ")) note("a reload loses the list state", where);

  await page.goto(`${BASE}/?sort=toString&seite=999&suche=nope&zeitraum=x`, { waitUntil: "networkidle" });
  await settle();
  const junk = await state();
  const [, shown, count] = junk.pager.match(/Seite (\d+) von (\d+)/) ?? [];
  if (junk.sort !== "vsMedian" || junk.all || shown === undefined || shown !== count) {
    note("unknown values in the address are not replaced", where);
  }
  await page.close();
}

/** A slow or failed request, a stale link and an undo line that no longer fits the list. */
async function edgeRun(browser, width, cookie) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.context().addCookies([cookie]);
  const where = `edge ${width}`;
  const results = (url) => url.pathname === "/api/vehicles";
  const undo = page.locator(".list .undo");
  const settle = async () => {
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(500);
  };
  const hide = async () => {
    await page.locator(".list article .remove").nth(3).click();
    await settle();
  };
  await page.goto(BASE, { waitUntil: "networkidle" });

  await page.route(results, async (route) => {
    await new Promise((done) => setTimeout(done, 3000));
    await route.continue();
  });
  const before = await page.locator(".list article").nth(2).getAttribute("data-car");
  await page.locator(".list article .remove").nth(3).click();
  await page.waitForTimeout(800);
  const slow = await page.evaluate(() => {
    const line = document.querySelector(".list .undo");
    return {
      after: line?.previousElementSibling?.getAttribute("data-car") ?? null,
      focused: document.activeElement?.getAttribute("data-focus") === "undo-car",
    };
  });
  if (slow.after !== before || !slow.focused) note("a slow refresh delays the undo line", where);
  await page.waitForTimeout(3000);
  await page.unroute(results);

  const toggle = page.locator(".view-toggle");
  if (await toggle.isVisible()) await toggle.click();
  await page.locator("#view select").selectOption("price");
  await settle();
  if (await undo.count()) note("a sort change keeps the undo line", where);
  await hide();
  await page.getByLabel("Nur unter Median").check();
  await settle();
  if (await undo.count()) note("a filter change keeps the undo line", where);
  await hide();
  if (!await page.locator("form.filters button[type=submit]").isVisible()) await page.locator("form.filters").getByRole("button", { name: "Filter ändern" }).click();
  await page.locator("form.filters button[type=submit]").click();
  await settle();
  if (await undo.count()) note("a new search keeps the undo line", where);

  await page.goto(`${BASE}/fahrzeug/car-2?suche=nope`, { waitUntil: "networkidle" });
  if (await page.locator(".chosen").count() === 0) note("a deleted comparison search is not replaced", where);

  const address = "/?suche=s1&sort=price&seite=2";
  for (const [what, matches] of [["results", results], ["searches", (url) => url.pathname === "/api/searches"]]) {
    await page.route(matches, (route) => route.abort());
    await page.goto(BASE + address, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    const url = new URL(page.url());
    if (url.pathname + url.search !== address) note(`a failed load of the ${what} rewrites the address`, where);
    await page.unroute(matches);
  }
  await page.close();
}

const failures = new Map();
const note = (finding, where) => failures.set(finding, [...(failures.get(finding) ?? []), where]);
const assets = join(work, "web", "assets");
const scriptBytes = readdirSync(assets).filter((f) => f.endsWith(".js")).reduce((sum, f) => sum + statSync(join(assets, f)).size, 0);
console.log(`script: ${scriptBytes} bytes`);
if (scriptBytes > BUDGET.scriptBytes) note(`budget script over ${BUDGET.scriptBytes} bytes`, "build");
const browser = await chromium.launch();
try {
  for (const scenario of ["twelve", "notices"]) {
    for (const role of ROLES) {
      const server = await serve(scenario, role);
      try {
        await budgets(browser, scenario, role, role === "owner" ? await ownerCookie() : null);
      } finally {
        server.kill();
        await new Promise((done) => server.once("exit", done));
      }
    }
  }
  for (const width of [1440, 360]) {
    const server = await serve("many", `focus-${width}`);
    try {
      await focusRun(browser, width);
    } finally {
      server.kill();
      await new Promise((done) => server.once("exit", done));
    }
  }
  for (const width of [1440, 360]) {
    const server = await serve("many", `list-${width}`);
    try {
      const cookie = await ownerCookie();
      await undoRun(browser, width, cookie);
      await listRun(browser, width, cookie);
      await edgeRun(browser, width, cookie);
    } finally {
      server.kill();
      await new Promise((done) => server.once("exit", done));
    }
  }
  for (const scenario of SCENARIOS) {
    for (const role of ROLES) {
      for (const colorScheme of ["light", "dark"]) {
      // A server per role and theme: a visitor's reads are limited per minute.
      const server = await serve(scenario, `${role}-${colorScheme}`);
      try {
        const cookie = role === "owner" ? await ownerCookie() : null;
        {
          for (const width of WIDTHS) {
            const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme });
            if (cookie) await page.context().addCookies([cookie]);
            await page.addInitScript((visit) => localStorage.setItem("carscope.visit.s1", visit), LAST_VISIT);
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
                if (scenario !== "empty" && (await page.locator(".changes").count() === 0
                  || await page.locator("article .mark").count() === 0)) {
                  note("a returning visit shows no change marks", where);
                }
              }
              titles.add(await page.title());
              // Charts and their tables are checked open.
              const trend = page.getByRole("button", { name: "Marktdetails zeigen" });
              if (await trend.isVisible()) await trend.click();
              // Each click takes its summary out of the set, so the set is asked again.
              // A phone keeps the monthly chart, and its table, in the market details.
              const closed = page.locator("details:not([open]) > summary:visible", { hasText: /als Tabelle$/ });
              while (await closed.count() > 0) await closed.first().click();
              await check("");
              if (route === "/" && scenario === "empty") {
                await page.locator("#inhalt").getByRole("button", { name: "Filter ändern" }).click();
                if (!await page.evaluate(() => document.activeElement?.closest("#criteria") !== null
                  && document.activeElement?.closest("#criteria") !== undefined)) {
                  note("the empty list does not lead into the filter form", where);
                }
                await check("-filters");
              }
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
  }
} finally {
  await browser.close();
  rmSync(work, { recursive: true, force: true });
}

for (const [finding, where] of [...failures].sort()) console.log(`${finding}  (${where.length}x, e.g. ${where[0]})`);
console.log(`${failures.size} distinct findings`);
process.exitCode = failures.size === 0 ? 0 : 1;
