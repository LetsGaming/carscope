import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { EMPTY_CRITERIA, ok, type RawListing, type SourceAdapter } from "@carscope/core";
import { collect, mock, type HttpClient, type PhotoFetcher } from "@carscope/collector";
import { openDatabase } from "../../apps/api/src/db/index.ts";
import { VehicleRepository } from "../../apps/api/src/repositories/vehicles.ts";
import { RunRepository } from "../../apps/api/src/repositories/runs.ts";
import { SqliteCollectorStore } from "../../apps/api/src/services/store.ts";
import { build } from "../../apps/api/src/app.ts";
import { loadConfig } from "../../apps/api/src/config.ts";
import { finish, ownerHeaders } from "./helpers.ts";

function workspace(): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "carscope-"));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test("photos are downloaded once and served from local storage", async (t) => {
  const { dir, cleanup } = workspace();
  t.after(cleanup);

  const app = await build({
    config: loadConfig({
      DATABASE_FILE: ":memory:", LOG_LEVEL: "silent",
      COLLECT_ENABLED_SOURCES: "mock", DATA_DIR: dir,
    }),
    withScheduler: false,
  });
  t.after(() => app.close());

  const id = (await app.inject({
    method: "POST", headers: ownerHeaders(app), url: "/api/searches", payload: { name: "R34", criteria: EMPTY_CRITERIA },
  })).json<{ id: string }>().id;

  await app.inject({ method: "POST", headers: ownerHeaders(app), url: `/api/searches/${id}/collect` });
  const first = await finish(app);
  assert.equal(first[0]?.photos, 2, "two of three mock cars have photos");

  const results = await app.inject({ url: `/api/searches/${id}/vehicles` });
  const withPhoto = results.json<{ id: string; thumbnail: string | null; photoCount: number }[]>()
    .find((v) => v.photoCount > 0);
  assert.ok(withPhoto, "a vehicle carries a photo");
  const thumbnail = withPhoto.thumbnail ?? "";
  assert.ok(thumbnail.startsWith("/media/photos/"), "the thumbnail is served locally, not hot-linked");
  assert.ok(existsSync(join(dir, thumbnail.replace("/media/", ""))), "the file is on disk");

  const served = await app.inject({ url: thumbnail });
  assert.equal(served.statusCode, 200);
  assert.equal(String(served.headers["content-type"]), "image/png");

  await app.inject({ method: "POST", headers: ownerHeaders(app), url: `/api/searches/${id}/collect` });
  const second = await finish(app);
  assert.equal(second[0]?.photos, 0, "an unchanged image set is not downloaded again");
});

test("media serves photos and nothing else from the data directory", async (t) => {
  const { dir, cleanup } = workspace();
  t.after(cleanup);
  mkdirSync(join(dir, "browser-profile"));
  writeFileSync(join(dir, "browser-profile", "Cookies"), "secret");
  writeFileSync(join(dir, "carscope.sqlite"), "secret");
  writeFileSync(join(dir, "carscope.sqlite.bak"), "secret");
  const app = await build({
    config: loadConfig({ DATABASE_FILE: ":memory:", LOG_LEVEL: "silent", DATA_DIR: dir }),
    withScheduler: false,
  });
  t.after(() => app.close());

  for (const url of [
    "/media/carscope.sqlite",
    "/media/carscope.sqlite.bak",
    "/media/browser-profile/Cookies",
    "/media/../carscope.sqlite",
    "/media/photos/../carscope.sqlite",
    "/media/photos/..%2Fcarscope.sqlite",
    "/media/photos/%2e%2e/carscope.sqlite",
  ]) {
    const res = await app.inject({ url });
    assert.notEqual(res.statusCode, 200, url);
  }
});

test("a car left with only a cover photo is revisited", async (t) => {
  const { dir, cleanup } = workspace();
  t.after(cleanup);

  const app = await build({
    config: loadConfig({
      DATABASE_FILE: ":memory:", LOG_LEVEL: "silent",
      COLLECT_ENABLED_SOURCES: "mock", DATA_DIR: dir,
    }),
    withScheduler: false,
  });
  t.after(() => app.close());

  await app.inject({ method: "POST", headers: ownerHeaders(app), url: "/api/collect?force=true" });
  await finish(app);

  const withPhotos = app.db
    .prepare("SELECT vehicle_id FROM photos GROUP BY vehicle_id HAVING COUNT(*) >= 1")
    .all() as { vehicle_id: string }[];
  const id = withPhotos[0]?.vehicle_id ?? "";
  assert.ok(id !== "");

  // The state a gallery fix leaves behind: detail already marked read, one photo.
  app.db.prepare("DELETE FROM photos WHERE vehicle_id = ? AND position > 0").run(id);
  app.db.prepare("UPDATE vehicles SET detail_fetched_at = ? WHERE id = ?")
    .run(new Date().toISOString(), id);

  assert.equal(app.vehicles.needsDetail(id), true, "one picture is worth another look");
});

test("a fully illustrated car is left alone", async (t) => {
  const { dir, cleanup } = workspace();
  t.after(cleanup);
  const app = await build({
    config: loadConfig({
      DATABASE_FILE: ":memory:", LOG_LEVEL: "silent",
      COLLECT_ENABLED_SOURCES: "mock", DATA_DIR: dir,
    }),
    withScheduler: false,
  });
  t.after(() => app.close());

  await app.inject({ method: "POST", headers: ownerHeaders(app), url: "/api/collect?force=true" });
  await finish(app);

  const id = (app.db.prepare("SELECT id FROM vehicles LIMIT 1").get() as { id: string }).id;
  app.db.prepare("UPDATE vehicles SET detail_fetched_at = ? WHERE id = ?")
    .run(new Date().toISOString(), id);
  for (const position of [0, 1, 2]) {
    app.db.prepare("INSERT OR REPLACE INTO photos (vehicle_id, position, url, local_path) VALUES (?,?,?,?)")
      .run(id, position, `https://x/${String(position)}.jpg`, `photos/x/${String(position)}.jpg`);
  }
  assert.equal(app.vehicles.needsDetail(id), false, "no reason to fetch it again");
});

function twoPortals(t: { after: (fn: () => unknown) => void }) {
  const db = openDatabase(":memory:");
  t.after(() => db.close());
  const vehicles = new VehicleRepository(db);
  const now = () => new Date("2026-11-20T12:00:00.000Z");
  const store = new SqliteCollectorStore(vehicles, new RunRepository(db), now);
  const downloads: string[] = [];
  const net = { down: false };
  const photos: PhotoFetcher = {
    ensure(vehicleId, urls) {
      downloads.push(urls.join(","));
      return Promise.resolve(urls.map((url, position) => ({
        url, position, localPath: net.down ? null : `photos/${vehicleId}/${url.split("/").slice(-2).join("-")}`,
      })));
    },
  };
  const run = (source: string, names: readonly string[]) => {
    const listing: RawListing = {
      sourceListingId: `${source}-1`, url: `https://${source}.example/1`, title: "Nissan Skyline R34",
      price: 30_000, currency: "EUR",
      photoUrls: names.map((n) => `https://${source}.example/img/${n}.jpg`),
      attributes: {
        make: "Nissan", model: "Skyline", market: "DE", mileageKm: 100_000,
        firstRegistration: "1999-03", city: "Bonn", sellerName: "Haus",
      },
    };
    const adapter: SourceAdapter = { ...mock, id: source, parseList: () => ok({ listings: [listing], hasMore: false }) };
    const http = { getText: () => Promise.resolve(ok("")) } as unknown as HttpClient;
    return collect({
      http, store, photos, now,
      options: {
        maxPages: 1, sourceDeadlineMs: 30_000, maxDetails: 0, detailReserveMs: 1_000,
        enrichDetails: false, solverSources: [], rateToBase: () => 1,
      },
    }, adapter, { id: "s1", name: "R34", criteria: EMPTY_CRITERIA });
  };
  const gallery = () => {
    const [id, ...others] = vehicles.vehicleIds();
    assert.equal(others.length, 0, "both adverts are one car");
    return vehicles.findById(id ?? "")?.photos ?? [];
  };
  /** Adverts as stored before migration 011. */
  const upgrade = () => { db.exec("UPDATE listings SET image_hash = NULL"); };
  return { run, gallery, downloads, net, upgrade, vehicles };
}

test("two portals with different sets download once each over two runs", async (t) => {
  const s = twoPortals(t);
  for (let i = 0; i < 2; i += 1) {
    await s.run("alpha", ["a1", "a2"]);
    await s.run("beta", ["b1", "b2", "b3"]);
  }
  assert.equal(s.downloads.length, 2);
  assert.equal(s.gallery().length, 3);
});

test("a portal with one photo does not shrink a gallery of six", async (t) => {
  const s = twoPortals(t);
  const six = ["a1", "a2", "a3", "a4", "a5", "a6"];
  await s.run("alpha", six);
  await s.run("beta", ["b1"]);
  await s.run("alpha", six);
  assert.equal(s.gallery().length, 6);
  assert.equal(s.downloads.length, 1);
});

test("a changed set of equal length replaces the gallery only from the portal that supplied it", async (t) => {
  const s = twoPortals(t);
  await s.run("alpha", ["a1", "a2"]);
  await s.run("beta", ["b1", "b2"]);
  await s.run("beta", ["b3", "b4"]);
  assert.equal(s.downloads.length, 1);
  await s.run("alpha", ["a3", "a4"]);
  assert.match(s.gallery()[0]?.url ?? "", /a3/);
  assert.equal(s.downloads.length, 2);
});

test("a failed fetch keeps the files that are stored", async (t) => {
  const s = twoPortals(t);
  await s.run("alpha", ["a1", "a2"]);
  const before = s.gallery();
  s.net.down = true;

  await s.run("alpha", ["a3", "a4"]);
  assert.deepEqual(s.gallery(), before, "a changed set that fails to download");

  await s.run("beta", ["b1", "b2", "b3"]);
  assert.deepEqual(s.gallery().slice(0, 2), before, "a longer set that fails to download");
});

test("an advert stored without a hash still updates the gallery it alone supplied", async (t) => {
  const s = twoPortals(t);
  await s.run("alpha", ["a1", "a2"]);
  s.upgrade();
  await s.run("alpha", ["a3", "a4"]);
  assert.match(s.gallery()[0]?.url ?? "", /a3/);
  await s.run("alpha", ["a5", "a6"]);
  assert.match(s.gallery()[0]?.url ?? "", /a5/);
});

test("an advert stored without a hash updates a gallery it shares pictures with", async (t) => {
  const s = twoPortals(t);
  await s.run("alpha", ["a1", "a2"]);
  await s.run("beta", ["b1", "b2"]);
  s.upgrade();
  await s.run("beta", ["b3", "b4"]);
  assert.match(s.gallery()[0]?.url ?? "", /a1/, "another advert's set of equal length");
  await s.run("alpha", ["a1", "a3"]);
  assert.match(s.gallery()[1]?.url ?? "", /a3/);
});

test("a merge keeps the gallery with more stored files, then with more rows", (t) => {
  const { vehicles } = twoPortals(t);
  const car = (id: string, files: number, rows: number): string => {
    const { vehicle } = vehicles.resolve({
      sourceListingId: id, url: `https://alpha.example/${id}`, title: id, price: 30_000, currency: "EUR",
      photoUrls: [], attributes: { make: id, model: id, market: "DE" },
    }, { ...mock, id: "alpha" }, null, "2026-11-20T12:00:00.000Z", "DE");
    vehicles.savePhotos(vehicle.id, Array.from({ length: rows }, (_, position) => ({
      url: `${id}${String(position)}`, position, localPath: position < files ? `photos/${id}${String(position)}` : null,
    })));
    return vehicle.id;
  };
  const merged = (keep: string, drop: string): string => {
    vehicles.mergeInto(keep, drop);
    return vehicles.findById(keep)?.photos[0]?.url ?? "";
  };

  assert.equal(merged(car("bare", 0, 6), car("filed", 2, 2)), "filed0");
  assert.equal(merged(car("kept", 2, 2), car("urls", 0, 6)), "kept0");
  assert.equal(merged(car("short", 1, 1), car("long", 1, 3)), "long0");
});
