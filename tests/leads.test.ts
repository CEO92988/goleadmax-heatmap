import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryDb } from "./d1.mjs";
import { canReadLeads, createReport, listLeads, leadReport, ipHash } from "../lib/server/leads";
import { sha256Hex } from "../lib/server/secrets";
import { putSetting } from "../lib/server/settings";
import { leadInput } from "../lib/lead-input";
import { emailSnippet } from "../lib/branding/report-links";
import type { AgentCtx } from "../lib/server/mcp/tool";
const input = leadInput.parse({
  business: "Demo Drain",
  name: "Sample",
  city: "Austin",
  state: "TX",
  email: "Test@EXAMPLE.COM",
  keyword: "plumber",
  phone: "512-555-0100",
  consent: true,
  utm_source: "test",
});
const context = (): AgentCtx => ({
  db: memoryDb(),
  org: "o",
  demo: true,
  payer: { id: "o", plan: "selfhost" },
  creds: { source: "demo" },
  origin: "https://example.test",
});
test("form validation, consent, honeypot and private IP hashing", async () => {
  for (const invalid of [
    { email: "bad" },
    { phone: "123" },
    { state: "" },
    { consent: false },
    { website: "spam" },
    { name: " " },
    { keyword: "" },
  ])
    assert.ok(!leadInput.safeParse({ ...input, ...invalid }).success);
  assert.equal(input.email, "test@example.com");
  const ip = "192.0.2.1";
  assert.notEqual(await ipHash(ip, "a"), await ipHash(ip, "b"));
  assert.ok(!(await ipHash(ip, "a")).includes(ip));
  assert.ok(canReadLeads("owner", false) && canReadLeads("member", true) && !canReadLeads("member", false));
});
test("D1 enforces public IP and total limits independently of unverified email", async () => {
  const ctx = context();
  const make = (i: number, hash = "hash") => createReport(ctx, { ...input, email: i + "@example.test" }, hash);
  assert.ok(await make(0));
  assert.equal((await make(0, "other"))?.status, "complete");
  assert.ok(await make(1));
  assert.ok(await make(2));
  assert.equal(await make(3), null);
  await putSetting(ctx.db, "o", "dailyCap", "4").run();
  assert.equal(await make(3, "new"), null);
});
test("demo scan, snippet, token isolation, revocation, configured grid and status synchronization", async () => {
  const ctx = context(),
    { db, org, origin } = ctx;
  const lead = await createReport(ctx, input, "hash");
  assert.ok(lead && "shareUrl" in lead);
  const report = await leadReport(db, lead.leadToken, lead.ownerSecret);
  assert.equal(JSON.parse(report!.data!).points.length, 49);
  assert.equal(await leadReport(db, report!.share_token!, lead.ownerSecret), null);
  assert.deepEqual(await listLeads(db, "another", origin), []);
  const links = (await listLeads(db, org, origin))[0].links!;
  const snippet = emailSnippet(links);
  assert.ok(snippet.html.includes(links.emailPreviewUrl) && snippet.text.includes(links.shareUrl));
  await db.prepare("UPDATE scans SET share_token=NULL,status='running'").run();
  await db.prepare("UPDATE scans SET status='partial'").run();
  assert.deepEqual({ ...(await leadReport(db, lead.leadToken, lead.ownerSecret)) }, { status: "partial", share_token: null, data: null });
  assert.equal((await listLeads(db, org, origin))[0].links, null);
  await putSetting(db, org, "gridSize", "3").run();
  const next = await createReport(ctx, { ...input, email: "other@example.test" }, "hash");
  assert.equal(JSON.parse((await leadReport(db, next!.leadToken, next!.ownerSecret))!.data!).points.length, 9);
});
test("a zero spend cap retains a pending lead before a paid lookup", async () => {
  const ctx = context();
  await putSetting(ctx.db, ctx.org, "spend_cap_usd", "0").run();
  const lead = await createReport({ ...ctx, demo: false }, input, "hash");
  assert.equal(lead?.status, "pending_budget");
  assert.deepEqual(lead?.scanIds, []);
});
import { POST } from "../app/api/public/leads/route";
import { GET as sitemap } from "../app/sitemap.xml/route";
import { GET as robotsFile } from "../app/robots.txt/route";
import { GET as llms } from "../app/llms.txt/route";
import { setIndexing } from "../lib/server/indexing";
import { POST as verify } from "../app/api/public/verify-report/route";
import { claimVerification, requestVerification, verificationConfig, VERIFY_TTL } from "../lib/server/report-verification";
test("public requests verify email before creating a report and keep receipts private", async () => {
  const db = memoryDb(), key = Symbol.for("__cloudflare-context__");
  db.raw.exec("INSERT INTO organization(id,name,slug,createdAt) VALUES('o','o','o',1)");
  const messages: { to: string[]; text: string }[] = [];
  const env = {
    DB: db, LEAD_WORKSPACE_ID: "o", HEATMAPSEO_PROVIDER: "mock",
    HEATMAPSEO_SECRET: crypto.randomUUID(), PUBLIC_SITE_URL: "https://site.example",
    EMAIL_FROM: "CEO929 <reports@site.example>",
    EMAIL: { async send(message: { to: string[]; text: string }) { messages.push(message); return { messageId: "test" }; } },
  };
  const previous = process.env;
  process.env = { ...previous, HEATMAPSEO_PROVIDER: "mock", LEAD_WORKSPACE_ID: "o",
    PUBLIC_SITE_URL: env.PUBLIC_SITE_URL, HEATMAPSEO_SECRET: env.HEATMAPSEO_SECRET, EMAIL_FROM: env.EMAIL_FROM };
  Reflect.set(globalThis, key, { env });
  try {
    const make = (data: object, origin = "https://test.example") =>
      new Request("https://test.example/api/public/leads", {
        method: "POST", headers: { "content-type": "application/json", "cf-connecting-ip": "192.0.2.2", origin, accept: "application/json" },
        body: JSON.stringify(data),
      });
    const confirm = (token: string, origin = "https://test.example") =>
      new Request("https://test.example/api/public/verify-report", { method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", origin }, body: new URLSearchParams({ token }) });
    const tokenFrom = (i: number) => new URL(messages[i].text.match(/https:\/\/[^\s]+\/verify-report\?token=[\w-]+/)![0]).searchParams.get("token")!;
    assert.equal((await POST(make(input, "https://other.example"))).status, 403);
    assert.equal((await POST(make({ ...input, website: "spam" }))).status, 400);
    const response = await POST(make(input));
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), { location: "/verify-report?sent=1" });
    assert.equal(response.headers.get("set-cookie"), null);
    assert.equal(messages.length, 1);
    assert.deepEqual(messages[0].to, ["test@example.com"]);
    assert.equal(await db.prepare("SELECT 1 FROM leads").first(), null);
    assert.equal(await db.prepare("SELECT 1 FROM scans").first(), null);
    const token = tokenFrom(0);
    const pending = await db.prepare("SELECT * FROM report_verifications").first<{ token_hash: string; payload: string }>();
    assert.equal(pending?.token_hash, await sha256Hex(token));
    assert.ok(!pending?.payload.includes(input.email));
    assert.equal(await claimVerification(db, "another", token, env.HEATMAPSEO_SECRET), null);
    assert.equal((await verify(confirm(token, "https://other.example"))).status, 403);
    const confirmed = await verify(confirm(token));
    const location = confirmed.headers.get("location")!;
    assert.match(location, /^\/free-report\/r\/[\w-]{32}$/);
    const cookie = confirmed.headers.get("set-cookie")!;
    const match = cookie.match(/^__Secure-lead-([\w-]{32})=([\w-]{32}); Path=\/free-report; Max-Age=86400; HttpOnly; Secure; SameSite=Lax$/)!;
    assert.equal(match[1], location.split("/").pop());
    assert.ok((await leadReport(db, match[1], match[2]))?.data);
    assert.equal(await leadReport(db, match[1]), null);
    assert.equal((await verify(confirm(token))).headers.get("location"), "/verify-report?error=invalid");
    const lead = await db.prepare("SELECT * FROM leads").first<{ email_verified_at: string; business_review_status: string; ip_hash: string; utm_source: string; share_token: string }>();
    assert.ok(lead?.email_verified_at);
    assert.equal(lead?.business_review_status, "unreviewed");
    assert.equal(lead?.ip_hash, await ipHash("192.0.2.2", env.HEATMAPSEO_SECRET));
    assert.equal(lead?.utm_source, "test");
    assert.equal((await POST(make(input))).status, 202);
    assert.equal(messages.length, 1, "duplicate requests do not send another email");
    await POST(make({ ...input, email: "second@example.test" }));
    const expired = tokenFrom(1);
    assert.equal(await claimVerification(db, "o", expired, env.HEATMAPSEO_SECRET, Date.now() + VERIFY_TTL + 1000), null);
    await POST(make({ ...input, email: "third@example.test" }));
    await POST(make({ ...input, email: "fourth@example.test" }));
    assert.equal(messages.length, 3, "IP cap bounds verification messages");
    for (const enabled of [false, true]) {
      await setIndexing(db, "o", enabled);
      for (const route of [sitemap, robotsFile]) {
        const text = await (await route(make(input))).text();
        assert.equal(text.includes(lead!.share_token), enabled);
        assert.ok(!text.includes(match[1]));
        assert.ok(text.includes("/local-rank-heatmap") && text.includes("/free-report"));
      }
    }
    assert.match(await llms(make(input)).text(), /https:\/\/site.example\/free-report/);
  } finally {
    Reflect.deleteProperty(globalThis, key);
    process.env = previous;
  }
});
test("verification requires a configured sender and trusted HTTPS origin", () => {
  const env = { EMAIL: { async send() {} }, EMAIL_FROM: "reports@example.test", HEATMAPSEO_SECRET: "s".repeat(32) };
  assert.ok(verificationConfig(env, "https://site.example"));
  for (const origin of [undefined, "http://site.example", "https://site.example/path", "https://evil@site.example"]) {
    assert.equal(verificationConfig(env, origin), null);
  }
  assert.equal(verificationConfig({ ...env, EMAIL: undefined }, "https://site.example"), null);
  assert.equal(verificationConfig({ ...env, EMAIL_FROM: "" }, "https://site.example"), null);
});

test("verification limits concurrent sends and never retains failed messages", async () => {
  const db = memoryDb(), messages: string[] = [];
  const env = { HEATMAPSEO_SECRET: "s".repeat(32), EMAIL_FROM: "reports@example.test",
    EMAIL: { async send(message: { text: string }) { messages.push(message.text); } } };
  const config = verificationConfig(env, "https://site.example")!;
  await Promise.all(Array.from({ length: 5 }, () => requestVerification(db, "o", input, "192.0.2.1", config)));
  assert.equal(messages.length, 1);
  const token = new URL(messages[0].match(/https:\/\/[^\s]+\/verify-report\?token=[\w-]+/)![0]).searchParams.get("token")!;
  const claims = await Promise.all(Array.from({ length: 5 }, () => claimVerification(db, "o", token, env.HEATMAPSEO_SECRET)));
  assert.equal(claims.filter(Boolean).length, 1);
  const broken = verificationConfig({ ...env, EMAIL: { async send() { throw new Error("not configured"); } } }, "https://site.example")!;
  await assert.rejects(requestVerification(db, "o", { ...input, email: "other@example.test" }, "192.0.2.2", broken));
  const failed = await db.prepare("SELECT state,payload FROM report_verifications WHERE state='failed'").first<{ state: string; payload: string | null }>();
  assert.equal(failed?.payload, null);
  assert.equal(await db.prepare("SELECT 1 FROM leads").first(), null);
});

test("a live-shaped scan queues tasks with a local stand-in and makes no external calls", async () => {
  const ctx = context();
  const result = await createReport(
    { ...ctx, demo: false, keys: { demo: false, own: { login: "fixture", password: "fixture" } } },
    input,
    "hash",
  );
  assert.ok(result);
  assert.equal(result.status, "running");
  const count = await ctx.db
    .prepare("SELECT COUNT(*) AS n FROM scan_tasks WHERE org_id=?1 AND scan_id=?2")
    .bind(ctx.org, result.scanIds[0])
    .first<{ n: number }>();
  assert.equal(count?.n, 49);
});

import { mockProvider } from "../tools/geogrid/providers/mock-provider";
import { lookupUsd, readBudget, reserveLead, spendByDay, spendSummary } from "../lib/server/spend";

const originalSearch = mockProvider.searchBusinesses;
const paidSearch: typeof originalSearch = async (query, near, onCharge) => {
  onCharge?.(0.002);
  return originalSearch(query, near);
};

function paidContext(): AgentCtx {
  return { ...context(), demo: false, keys: { demo: false, own: { login: "fixture", password: "fixture" } } };
}

test("concurrent paid reports reserve the last available lookup and grid before calling the provider", async (t) => {
  const ctx = paidContext();
  const search = t.mock.method(mockProvider, "searchBusinesses", paidSearch);
  await putSetting(ctx.db, ctx.org, "spend_cap_usd", "0.0314").run();
  const submit = (i: number) => createReport(ctx, { ...input, email: i + "@example.test" }, String(i));
  const reports = await Promise.all(Array.from({ length: 6 }, (_, i) => submit(i)));
  assert.equal(reports.filter(r => r?.status === "running").length, 1);
  assert.equal(reports.filter(r => r?.status === "pending_budget").length, 5);
  assert.equal((await submit(7))?.status, "pending_budget");
  assert.equal(search.mock.callCount(), 1);
  const budget = await readBudget(ctx.db, ctx.payer);
  assert.equal(budget.spentUsd, 0.002);
  assert.equal(budget.pendingUsd, 49 * 0.0006);
});

test("concurrent lead scans stop at the default daily maximum", async (t) => {
  const ctx = paidContext();
  const search = t.mock.method(mockProvider, "searchBusinesses", paidSearch);
  const results = await Promise.all(Array.from({ length: 27 }, (_, i) =>
    createReport(ctx, { ...input, email: i + "@example.test" }, String(i))));
  assert.equal(results.filter(r => r?.status === "running").length, 25);
  assert.equal(results.filter(r => !r).length, 2);
  assert.equal(search.mock.callCount(), 25);
});

test("failed lookup releases the reservation and a failed queue retains only the lookup", async (t) => {
  const ctx = paidContext();
  await putSetting(ctx.db, ctx.org, "spend_cap_usd", "0.0314").run();
  const search = t.mock.method(mockProvider, "searchBusinesses", async () => { throw Error("offline"); });
  assert.equal((await createReport(ctx, input, "a"))?.status, "failed");
  assert.equal((await readBudget(ctx.db, ctx.payer)).spentUsd, 0);
  search.mock.mockImplementation(paidSearch);
  await ctx.db.prepare("CREATE TRIGGER fail_queue BEFORE INSERT ON scans BEGIN SELECT RAISE(ABORT,'failed'); END").run();
  assert.equal((await createReport(ctx, { ...input, email: "next@example.test" }, "b"))?.status, "failed");
  const budget = await readBudget(ctx.db, ctx.payer);
  assert.equal(budget.spentUsd, 0.002);
  assert.equal(budget.pendingUsd, 0);
});

test("JSON and form streams stop on byte 16385 even without an accurate length", async () => {
  for (const type of ["application/json", "application/x-www-form-urlencoded"]) {
    for (const extra of [false, true]) {
      let cancelled = false;
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode("é".repeat(8192)));
          if (extra) controller.enqueue(new Uint8Array(1));
          else controller.close();
        },
        cancel() { cancelled = true; },
      });
      const headers = new Headers({ "content-type": type, origin: "https://test.example" });
      if (type === "application/json") headers.set("content-length", "1");
      const req = new Request("https://test.example/api/public/leads", {
        method: "POST", headers, body, duplex: "half",
      } as RequestInit);
      assert.equal((await POST(req)).status, extra ? 413 : 400);
      assert.equal(cancelled, extra);
    }
  }
});

test("even short link resolution waits for a reservation", async (t) => {
  const ctx = paidContext();
  const request = t.mock.method(globalThis, "fetch", async () => { throw Error("unexpected fetch"); });
  await putSetting(ctx.db, ctx.org, "spend_cap_usd", "0.0314").run();
  const lead = await createReport(ctx, { ...input, business: "https://maps.app.goo.gl/test" }, "a");
  assert.equal(lead?.status, "pending_budget");
  assert.equal(request.mock.callCount(), 0);
});

test("the reservation itself counts concurrent holds against the daily scan limit", async () => {
  const { db, payer } = paidContext();
  const now = Date.UTC(2026, 11, 15);
  const ids = ["first", "second"];
  for (const id of ids) {
    await db.prepare(
      `INSERT INTO leads(id,org_id,created_at,lead_token,business,city,keyword,source,status)
       VALUES(?1,?2,?3,?1,'Drain','Austin','plumber','public','resolving')`,
    ).bind(id, payer.id, new Date(now).toISOString()).run();
  }
  const reserved = await Promise.all(ids.map(id => reserveLead(db, payer, id, 0.01, 1, now)));
  assert.equal(reserved.filter(Boolean).length, 1);
  const expiry = now + 15 * 60_000;
  assert.equal((await readBudget(db, payer, expiry - 1)).spentUsd, 0.01);
  assert.equal((await readBudget(db, payer, expiry)).spentUsd, 0);
  assert.equal((await spendSummary(db, payer.id, expiry)).monthUsd, 0);
  assert.deepEqual(await spendByDay(db, payer.id, expiry), []);
  await putSetting(db, payer.id, "spend_cap_usd", "0.01").run();
  assert.ok(await reserveLead(db, payer, ids[reserved.indexOf(false)], 0.01, 1, expiry));
});

test("an expired hold cannot queue a scan, but its lookup is settled", async (t) => {
  const ctx = paidContext();
  let now = Date.UTC(2026, 11, 15);
  t.mock.method(Date, "now", () => now);
  t.mock.method(mockProvider, "searchBusinesses", async (...args: Parameters<typeof paidSearch>) => {
    now += 15 * 60_000;
    return paidSearch(...args);
  });
  const result = await createReport(ctx, input, "hash");
  assert.equal(result?.status, "pending_budget");
  assert.equal(await ctx.db.prepare("SELECT 1 FROM scans").first(), null);
  const budget = await readBudget(ctx.db, ctx.payer, now);
  assert.equal(budget.spentUsd, 0.002);
  assert.equal(budget.pendingUsd, 0);
});

test("identifiers and short links reserve Business Info plus Maps, then settle each call", async (t) => {
  const place = "place_id:ChIJ1234567890123456";
  const cid = "cid:1234567890123456789";
  const short = "https://maps.app.goo.gl/test";
  const item = { type: "maps_search", title: "Drain", latitude: 30, longitude: -97 };
  const calls: string[] = [];
  let tasks: object[] = [];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    calls.push(url);
    if (url === short) return Response.redirect("https://www.google.com/maps?cid=1234567890123456789");
    const task = tasks.shift();
    if (!task) throw Error("connection dropped");
    return Response.json({ status_code: 20000, tasks: [task] });
  });
  const found = { status_code: 20000, result: [{ items: [item] }] };
  const empty = { status_code: 40102 };
  async function run(business: string, cap: number, responses: object[], status: string, usd: number) {
    const ctx = paidContext();
    ctx.creds = { source: "own", dataforseo: ctx.keys!.own };
    await putSetting(ctx.db, ctx.org, "spend_cap_usd", String(cap)).run();
    calls.length = 0;
    tasks = responses;
    const result = await createReport(ctx, { ...input, business }, "hash");
    assert.equal(result?.status, status);
    assert.equal((await readBudget(ctx.db, ctx.payer)).spentUsd, usd);
  }
  for (const business of [place, cid, short]) {
    assert.equal(lookupUsd(business), 0.0074);
    await run(business, 0.0367, [], "pending_budget", 0);
    assert.equal(calls.length, 0);
  }
  await run(place, 0.0368, [found], "running", 0.0054);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /my_business_info/);
  await run(short, 0.0368, [empty, found], "running", 0.0074);
  assert.match(calls[1], /my_business_info/);
  assert.match(calls[2], /maps\/live/);
  await run(cid, 0.0368, [empty, { status_code: 40000, cost: 0 }], "failed", 0.0054);
  await run(cid, 0.0368, [empty], "failed", 0.0074);
  await run(place, 0.0368, [{ ...found, cost: 0.004 }], "running", 0.004);
});
