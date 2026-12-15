import { test } from "node:test";
import assert from "node:assert/strict";
import { portalScan } from "../lib/server/share";
import { memoryDb } from "./d1.mjs";
import { queuedScan } from "../lib/server/scheduler";
import { SAMPLE_BUSINESSES } from "../tools/geogrid/providers/mock";
import { ranksOf } from "../tools/geogrid/grid";
const business = SAMPLE_BUSINESSES[0];
const { scan } = queuedScan(memoryDb(), "org", {
  business,
  keyword: "plumber",
  id: "a",
  grid: {
    center: business,
    size: 7,
    shape: "square",
    unit: "mi",
    spacing: 1,
    disabled: [],
  },
  depth: 20,
  zoom: 14,
  mock: true,
  now: 0,
});
test("portal rival switch removes competitor listings but keeps actual target ranks", () => {
  assert.ok(scan.places.length > 1);
  assert.equal(portalScan(scan, true), scan);
  const hidden = portalScan(scan, false);
  assert.deepEqual(hidden.places, [scan.places[scan.targetIdx]]);
  assert.ok(hidden.points.every((p) => !p.ranked.length));
  assert.deepEqual(ranksOf(hidden, 0), ranksOf(scan, scan.targetIdx));
});
import { renderStore, renderKey, cachedRender } from "../lib/server/render-cache";
import { encodeGif } from "../lib/server/gif";
test("cache separates credentials, revision, format and branding and is optional", async () => {
  const key = (t = "a", f = "story", v = 1, b = "b") => renderKey("https://test.example", t, f, v, b);
  assert.equal(
    new Set(await Promise.all([key(), key("b"), key("a", "pdf"), key("a", "story", 2), key("a", "story", 1, "c")])).size,
    5,
  );
  assert.ok(!renderStore());
  let stored: Response | undefined;
  const store = {
    match: async () => stored,
    put: async (_: string, r: Response) => {
      stored = r;
    },
  } as unknown as Cache;
  await cachedRender(key(), async () => new Response("ok"), store);
  assert.match(stored!.headers.get("cache-control")!, /600/);
  const hit = await cachedRender(key(), async () => assert.fail(), store);
  assert.equal(await hit.text(), "ok");
  assert.equal(hit.headers.get("cache-control"), "no-store");
});
test("GIF89a uses a global palette and seven looping frames below the attachment limit", () => {
  const gif = encodeGif({ width: 600, height: 520, rgba: new Uint8Array(600 * 520 * 4).fill(255) }, new Uint8Array(600 * 520));
  assert.equal(Buffer.from(gif.slice(0, 6)).toString(), "GIF89a");
  assert.equal(Buffer.from(gif).toString("latin1").split("\x21\xf9\x04\x04").length - 1, 7);
  assert.ok(gif.length < 1200000);
  assert.equal(gif.at(-1), 59);
});
import { visibleTokens, shareHeaders, setIndexing } from "../lib/server/indexing";
import { reportSettings } from "../lib/server/report-settings";
import { robots } from "../lib/server/public-site";
test("indexing is explicit and excludes disabled portals and other workspaces", async () => {
  const db = memoryDb(),
    token = "A".repeat(32),
    path = "/share/" + token;
  await db
    .prepare("INSERT INTO business_shares VALUES ('o','b',?1,'today'),('other','b',?2,'today')")
    .bind(token, "B".repeat(32))
    .run();
  assert.deepEqual(await reportSettings(db, "o"), { indexShares: false, dailyCap: 25, ipCap: 3, gridSize: 7 });
  for (const enabled of [false, true, false]) {
    await setIndexing(db, "o", enabled);
    const response = new Response();
    await shareHeaders(response, path, db);
    assert.equal(response.headers.has("X-Robots-Tag"), !enabled);
    assert.deepEqual(await visibleTokens(db), enabled ? [token] : []);
    assert.equal(
      robots(
        "https://test",
        (await visibleTokens(db)).map((t) => "/share/" + t),
      ).includes("Allow: " + path),
      enabled,
    );
  }
  await setIndexing(db, "o", true);
  db.raw.exec("INSERT INTO client_portals(org_id,business_key,enabled,updated_at) VALUES('o','b',0,'now')");
  assert.deepEqual(await visibleTokens(db), []);
});

import { exampleScan, answers, copy, faq, schema } from "../lib/marketing";
import { siteOrigin } from "../lib/server/public-site";
import { readFileSync } from "node:fs";
import { reportAsset } from "../lib/server/report-assets";
import { scanUpsert } from "../lib/server/d1";
import { GET as getOg } from "../app/local-rank-heatmap/og.png/route";
test("metadata, deterministic fixture and visible FAQ source", () => {
  assert.deepEqual(exampleScan(), exampleScan());
  assert.equal(exampleScan().provider, "mock");
  assert.equal(siteOrigin(new Headers({ host: "localhost:3000", "x-forwarded-proto": "http" })), "http://localhost:3000");
  for (const [question, answer] of [...answers, ...faq]) {
    assert.ok(question.endsWith("?"));
    const n = answer.split(/\s+/).length;
    assert.ok(n >= 40 && n <= 60, question);
  }
  assert.equal(new Set(Object.values(copy).map((page) => page.title)).size, 2);
  for (const path of Object.keys(copy) as (keyof typeof copy)[]) {
    const { title, description } = copy[path];
    assert.ok(title.length <= 60 && description.length <= 155);
    const graph = schema("https://test.example", path)["@graph"];
    const entry = graph.find((o) => o["@type"] === "FAQPage");
    assert.ok(entry && "mainEntity" in entry);
    assert.deepEqual(
      entry.mainEntity?.map((q) => [q.name, q.acceptedAnswer.text]),
      faq,
    );
  }
});
test("authorized email assets and marketing OG render locally with bundled fonts", async (t) => {
  t.mock.method(globalThis, "fetch", async (url: string) => new Response(readFileSync("public" + new URL(url).pathname)));
  const db = memoryDb(),
    token = "z".repeat(32);
  await scanUpsert(db, "org", exampleScan()).run();
  await db.prepare("UPDATE scans SET share_token=?1").bind(token).run();
  const req = new Request("https://test.example/share/" + token + "/heatmap.png");
  for (const format of ["email-preview", "gif"]) {
    const res = await reportAsset(req, token, format, async () => db);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    const bytes = Buffer.from(await res.arrayBuffer());
    if (format === "gif") {
      assert.equal(bytes.readUInt16LE(6), 600);
      assert.ok(bytes.length < 1200000);
      assert.equal(bytes.toString("latin1").split("\x21\xf9\x04\x04").length - 1, 7);
    } else assert.equal(bytes.readUInt32BE(16), 600);
  }
  await db.prepare("UPDATE scans SET share_token=NULL").run();
  assert.equal((await reportAsset(req, token, "gif", async () => db)).status, 404);
  const og = await getOg(req);
  assert.equal(og.headers.get("cache-control"), "no-store");
  const bytes = Buffer.from(await og.arrayBuffer());
  assert.deepEqual([bytes.readUInt32BE(16), bytes.readUInt32BE(20)], [1200, 630]);
});

import { publicScan } from "../lib/server/share";
import { GET as shareApi } from "../app/api/share/[token]/route";
test("the actual portal JSON obeys the rival switch and does not disclose internal scan fields", async () => {
  const db = memoryDb(),
    key = Symbol.for("__cloudflare-context__"),
    token = "v".repeat(32);
  const stripped = publicScan({ ...scan, key: "own", cost: 1, shareToken: token });
  assert.equal(stripped.key, undefined);
  assert.equal(stripped.shareToken, undefined);
  assert.equal(stripped.cost, 0);
  assert.equal(stripped.id, "shared");
  await scanUpsert(db, "org", scan).run();
  await db.prepare("INSERT INTO business_shares VALUES('org',?1,?2,'now')").bind(scan.business.id, token).run();
  await db
    .prepare("INSERT INTO client_portals(org_id,business_key,show_rivals,updated_at) VALUES('org',?1,0,'now')")
    .bind(scan.business.id)
    .run();
  Reflect.set(globalThis, key, { env: { DB: db } });
  try {
    for (const rivals of [0, 1]) {
      await db.prepare("UPDATE client_portals SET show_rivals=?1").bind(rivals).run();
      const response = await shareApi(new Request("https://example.test/api/share/" + token), { params: Promise.resolve({ token }) });
      const { scans } = (await response.json()) as { scans: (typeof scan)[] };
      assert.equal(scans[0].places.length, rivals ? scan.places.length : 1);
      assert.equal(
        scans[0].points.some((p) => p.ranked.length > 0),
        !!rivals,
      );
    }
  } finally {
    Reflect.deleteProperty(globalThis, key);
  }
});

import { requestPath } from "../lib/marketing";
test("only campaign fields carry over from marketing to the form", () => {
  assert.equal(requestPath({ utm_source: "Local map", key: "ignored" }), "/free-report?utm_source=Local+map");
  assert.equal(requestPath({}), "/free-report");
});
