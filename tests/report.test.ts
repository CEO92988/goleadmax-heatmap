import assert from "node:assert/strict";
import { test } from "node:test";
import { reportTheme, shareAsset } from "../lib/branding/assets";
import { gate } from "../lib/server/gate";
import { iconSvg, reportAsset } from "../lib/server/report-assets";
import { reportDescription } from "../lib/server/shared-report";
import { staticDots } from "../tools/geogrid/static-grid";
import { rankPin } from "../tools/geogrid/scale";
import { parseBusinessInput } from "../tools/geogrid/parse";
import { mockProvider } from "../tools/geogrid/providers/mock-provider";

test("report default theme is separate from the dashboard", () => {
  for (const path of ["/share/abc", "/tools/prospects/id"]) assert.ok(reportTheme(path));
  for (const path of ["/", "/tools/prospects", "/tools/prospects/new"]) assert.ok(!reportTheme(path));
});

test("public asset links retain token checks and noindex", async () => {
  for (const format of ["pdf", "story", "icon", "og"] as const) {
    const path = shareAsset("A".repeat(32), format);
    const req = new Request("https://example.test" + path);
    assert.equal(gate(req, "test"), "share");
    const res = await reportAsset(req, "bad", format);
    assert.equal(res.status, 404);
    assert.match(res.headers.get("X-Robots-Tag")!, /noindex/);
  }
  const logo = "data:image/png;base64,AAAA";
  assert.ok(iconSvg(logo, null).includes(logo));
  assert.match(iconSvg(null, null), /#2bff6b/);
  assert.match(reportDescription({ name: "Acme", date: "", demo: true, scans: [] }), /Demo data.*No map results/);
});

test("fallback preserves disabled holes and distinguishes pending from missing", () => {
  const points = [0, 2, 8].map((i) => ({ i, row: Math.floor(i / 3), col: i % 3, lat: 0, lng: 0 }));
  const dots = staticDots(
    points,
    new Map([
      [0, rankPin(2)],
      [2, rankPin(null)],
    ]),
  );
  assert.deepEqual(
    dots.map((d) => [d.x, d.y, d.label]),
    [
      [0.5, 0.5, "2"],
      [2.5, 0.5, "–"],
      [2.5, 2.5, ""],
    ],
  );
  assert.equal(dots[1].fill, "var(--rank-none)");
  assert.ok(dots[2].r < dots[1].r);
});

test("prospect picker supports names, Maps queries, profile IDs and location links", async () => {
  for (const query of [
    "Acme Boiler",
    "https://www.google.com/maps/search/?api=1&query=Acme+Boiler",
    "https://www.google.com/maps/place/Acme+Boiler/@30.00,-97.00",
  ]) {
    const [item] = await mockProvider.searchBusinesses(query);
    assert.equal(item.name, "Acme Boiler");
  }
  assert.equal(parseBusinessInput("https://maps.google.com/?q=place_id%3AChIJ12345").placeId, "ChIJ12345");
});

test("short profile links use only one Google request and never follow arbitrary redirects", async () => {
  const { mapsQuery } = await import("../lib/server/maps-query");
  const short = "https://maps.app.goo.gl/abc";
  const full = "https://www.google.com/maps/place/Acme";
  let calls = 0;
  const redirect: typeof fetch = async (url, init) => {
    calls++;
    assert.equal(url, short);
    assert.equal(init?.redirect, "manual");
    return Response.redirect(full);
  };
  assert.equal(await mapsQuery(short, redirect), full);
  assert.equal(await mapsQuery("Acme", redirect), "Acme");
  const outside = "https://maps.app.goo.gl.example.org/abc";
  assert.equal(await mapsQuery(outside, redirect), outside);
  assert.equal(calls, 1);
  await assert.rejects(
    mapsQuery(short, async () => Response.redirect(outside)),
    /full Maps address/,
  );
  assert.equal(
    await mapsQuery("https://share.google/abc", async () => Response.redirect("https://www.google.com/search?q=Acme+Plumbing")),
    "Acme Plumbing",
  );
});
