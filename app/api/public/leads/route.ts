import { leadInput } from "@/lib/lead-input";
import { getDb, json } from "@/lib/server/db";
import { crossSite } from "@/lib/server/app-settings";
import { createReport, ipHash, ownerCookie, RECEIPT_TTL_SECONDS } from "@/lib/server/leads";
import { appEnv } from "@/lib/server/workspace";
import { loadOrg, workspaceCreds, isDemo } from "@/lib/server/tenant";
import { envOnly } from "@/tools/geogrid/providers";
import { siteOrigin } from "@/lib/server/public-site";

const BODY_LIMIT = 16 * 1024;

async function readBody(req: Request, native: boolean) {
  const reader = req.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(BODY_LIMIT);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.byteLength > BODY_LIMIT) {
        void reader.cancel().catch(() => {});
        return undefined;
      }
      bytes.set(value, length);
      length += value.byteLength;
    }
    const text = new TextDecoder().decode(bytes.subarray(0, length));
    if (!native) return JSON.parse(text);
    const data = new URLSearchParams(text);
    return { ...Object.fromEntries(data), consent: data.get("consent") === "yes" };
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(req: Request) {
  const type = req.headers.get("content-type")?.split(";")[0];
  const native = type === "application/x-www-form-urlencoded";
  if (crossSite(req) || (!native && type !== "application/json")) return json({ error: "Submit from the report form." }, 403);
  const body = Number(req.headers.get("content-length")) > BODY_LIMIT ? undefined : await readBody(req, native);
  if (body === undefined) return json({ error: "Please shorten your entries." }, 413);
  const parsed = leadInput.safeParse(body);
  if (!parsed.success) return json({ error: "Check the highlighted fields.", fields: parsed.error.flatten().fieldErrors }, 400);
  const unavailable = () => json({ error: "We’re not accepting requests right now." }, 503);
  try {
    const db = await getDb(),
      env = appEnv();
    if (!db || !env.HEATMAPSEO_SECRET) return unavailable();
    const id = envOnly("LEAD_WORKSPACE_ID");
    const org = id && (await loadOrg(db, id));
    if (!org) return unavailable();
    const { creds, keys } = await workspaceCreds(db, env, org.id, org.plan);
    const hash = await ipHash(req.headers.get("cf-connecting-ip") || "local", env.HEATMAPSEO_SECRET);
    const result = await createReport(
      { db, org: org.id, payer: { ...org, creds }, creds, keys, demo: isDemo(creds), origin: siteOrigin(req.headers, req.url) },
      parsed.data,
      hash,
    );
    if (!result) return json({ error: "Daily report limit reached. Please try again tomorrow." }, 429);
    const location = "/free-report/r/" + result.leadToken;
    const response = req.headers.get("accept") === "application/json"
      ? json({ location }, 201)
      : new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
    response.headers.set("Set-Cookie",
      `${ownerCookie(result.leadToken)}=${result.ownerSecret}; Path=/free-report; Max-Age=${RECEIPT_TTL_SECONDS}; HttpOnly; Secure; SameSite=Lax`);
    return response;
  } catch {
    return unavailable();
  }
}
