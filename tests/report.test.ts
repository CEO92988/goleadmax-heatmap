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
  for (const path of ["/share/abc"]) assert.ok(reportTheme(path));
  for (const path of ["/", "/tools/prospects", "/tools/prospects/new", "/tools/prospects/id", "/tools/prospects/id/"]) assert.ok(!reportTheme(path));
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
  assert.ok(!iconSvg(logo, null).includes(logo));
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

test("invalid formats and ambiguous queries never open D1", async () => {
  for (const [format, query] of [["xml", ""], ["pdf", "format="], ["pdf", "format=icon"], ["og", "format=og&format=og"], ["icon", "junk=1"]]) {
    const response = await reportAsset(new Request("https://example.test/?" + query), "A".repeat(32), format, async () => assert.fail("opened DB"));
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
});

test("map fallback ignores recoverable errors, times out without tiles and clears on a late tile", async () => {
  const { mapLoad } = await import("../components/geogrid/map-load");
  const changes: string[] = [];
  const attempt = () => mapLoad(() => changes.push("ready"), () => changes.push("failed"));
  const map = attempt();
  map.styleLoaded();
  map.styleError();
  map.source();
  map.source({ state: "errored" });
  assert.deepEqual(changes, []);
  map.load();
  assert.deepEqual(changes, [], "all tiles failed despite load");
  map.timeout();
  map.load();
  assert.deepEqual(changes, ["failed"]);
  map.source({ state: "loaded" });
  map.timeout();
  assert.deepEqual(changes, ["failed", "ready"]);
  const retry = attempt();
  retry.styleLoaded();
  retry.source({ state: "loaded" });
  retry.source({ state: "errored" });
  retry.timeout();
  assert.deepEqual(changes, ["failed", "ready", "ready"]);
  retry.fatal();
  retry.restored();
  retry.source({ state: "errored" });
  retry.load();
  assert.deepEqual(changes, ["failed", "ready", "ready", "failed"]);
  retry.source({ state: "loaded" });
  attempt().styleError();
  assert.deepEqual(changes, ["failed", "ready", "ready", "failed", "ready", "failed"]);
});

test("PNG and JPEG headers limit each axis before rendering", async () => {
  const { reportLogo } = await import("../lib/branding/report-logo");
  for (const type of ["png", "jpeg"]) {
    for (const [w, h] of [[1024, 1024], [0, 100], [16, 0], [1025, 1], [1, 65535]]) {
      const png = Buffer.from("89504e470d0a1a0a0000000d494844520000000000000000", "hex");
      png.writeUInt32BE(w, 16);
      png.writeUInt32BE(h, 20);
      const jpeg = Buffer.from("ffd8ffe000040000ffc2000b080000000001011100", "hex");
      jpeg.writeUInt16BE(w, 15);
      jpeg.writeUInt16BE(h, 13);
      const src = "data:image/" + type + ";base64," + (type === "png" ? png : jpeg).toString("base64");
      assert.equal(reportLogo(src), w === 1024 ? src : null);
      assert.equal(iconSvg(src, null).includes(src), w === 1024);
    }
    assert.equal(reportLogo("data:image/" + type + ";base64,/9j/"), null);
  }
});

test("SVG logos allow local fragments and reject oversized files, scripts and external resources", async () => {
  const { reportLogo } = await import("../lib/branding/report-logo");
  const svg = (body: string) => "data:image/svg+xml;base64," + btoa("<svg>" + body + "</svg>");
  const safe = svg('<use href="#mark" fill="url(#paint)"/>');
  assert.equal(reportLogo(safe), safe);
  for (const body of [
    " ".repeat(30 * 1024), '<use href="https://example.org"/>', "<use xlink:href = 'other.svg#id'/>",
    "<IMAGE/>", "<foreignObject/>", "<script/>", "<style>@import 'outside'</style>",
    '<path fill="url(http://example.org)"/>', "<style>path{fill:url( 'https://example.org' )}</style>",
  ]) assert.equal(reportLogo(svg(body)), null, body.slice(0, 50));
});

test("Retry map replaces a stalled style request", async (t) => {
  const { loadBaseStyle } = await import("../components/geogrid/basemap");
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    if (++calls === 1) return new Promise<Response>(() => {});
    return Response.json({ version: 8, layers: [], sources: {} });
  });
  const stalled = loadBaseStyle();
  assert.equal(loadBaseStyle(), stalled);
  const style = await loadBaseStyle(true);
  assert.equal(style.version, 8);
  assert.equal(calls, 2);
});

test("WebP icons validate VP8, VP8L and VP8X dimensions while raster exports use the wordmark", async () => {
  const { reportLogo, rasterReportLogo } = await import("../lib/branding/report-logo");
  for (const chunk of ["VP8 ", "VP8L", "VP8X"]) {
    for (const [w, h] of [[1, 1], [1024, 1024], [1025, 2], [2, 1025]]) {
      const bytes = Buffer.alloc(chunk === "VP8L" ? 26 : 30);
      bytes.write("RIFF");
      bytes.writeUInt32LE(bytes.length - 8, 4);
      bytes.write("WEBP" + chunk, 8);
      bytes.writeUInt32LE(chunk === "VP8L" ? 5 : 10, 16);
      if (chunk === "VP8 ") {
        bytes.write("9d012a", 23, "hex");
        bytes.writeUInt16LE(w, 26);
        bytes.writeUInt16LE(h, 28);
      } else if (chunk === "VP8L") {
        bytes[20] = 0x2f;
        bytes.writeUInt32LE((w - 1) | ((h - 1) << 14), 21);
      } else {
        bytes.writeUIntLE(w - 1, 24, 3);
        bytes.writeUIntLE(h - 1, 27, 3);
      }
      const url = (data: Buffer) => "data:image/webp;base64," + data.toString("base64");
      const src = url(bytes);
      const valid = w <= 1024 && h <= 1024;
      assert.equal(reportLogo(src), valid ? src : null);
      assert.equal(iconSvg(src, null).includes(src), valid);
      assert.equal(rasterReportLogo(src), null);
      assert.equal(reportLogo(url(bytes.subarray(0, 24))), null);
      bytes[8] = 0;
      assert.equal(reportLogo(url(bytes)), null);
    }
  }
});
