import { leadInput } from "@/lib/lead-input";
import { getDb, json } from "@/lib/server/db";
import { crossSite } from "@/lib/server/app-settings";
import { appEnv } from "@/lib/server/workspace";
import { loadOrg } from "@/lib/server/tenant";
import { envOnly } from "@/tools/geogrid/providers";
import { requestVerification, verificationConfig } from "@/lib/server/report-verification";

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
    const config = verificationConfig(env, envOnly("PUBLIC_SITE_URL"));
    if (!db || !config) return unavailable();
    const id = envOnly("LEAD_WORKSPACE_ID");
    const org = id && (await loadOrg(db, id));
    if (!org) return unavailable();
    await requestVerification(db, org.id, parsed.data, req.headers.get("cf-connecting-ip") || "local", config);
    // The same response is used for throttled requests, so an address cannot be checked for prior use.
    const location = "/verify-report?sent=1";
    return req.headers.get("accept") === "application/json"
      ? json({ location }, 202)
      : new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
  } catch {
    return unavailable();
  }
}

