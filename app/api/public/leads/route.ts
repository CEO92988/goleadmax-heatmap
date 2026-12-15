import { leadInput } from "@/lib/lead-input";
import { getDb, json } from "@/lib/server/db";
import { crossSite } from "@/lib/server/app-settings";
import { createReport, leadWorkspace, ipHash } from "@/lib/server/leads";
import { appEnv } from "@/lib/server/workspace";
import { loadOrg, workspaceCreds, isDemo } from "@/lib/server/tenant";
import { envOnly } from "@/tools/geogrid/providers";
import { siteOrigin } from "@/lib/server/public-site";

export async function POST(req: Request) {
  const type = req.headers.get("content-type")?.split(";")[0];
  const native = type === "application/x-www-form-urlencoded";
  if (crossSite(req) || (!native && type !== "application/json")) return json({ error: "Submit from the report form." }, 403);
  if (Number(req.headers.get("content-length")) > 16384) return json({ error: "Please shorten your entries." }, 413);
  const body = native
    ? await req
        .formData()
        .then((data) => ({ ...Object.fromEntries(data), consent: data.get("consent") === "yes" }))
        .catch(() => null)
    : await req.json().catch(() => null);
  const parsed = leadInput.safeParse(body);
  if (!parsed.success) return json({ error: "Check the highlighted fields.", fields: parsed.error.flatten().fieldErrors }, 400);
  const unavailable = () => json({ error: "Reports are temporarily unavailable. Please try again later." }, 503);
  try {
    const db = await getDb(),
      env = appEnv();
    if (!db || !env.HEATMAPSEO_SECRET) return unavailable();
    const id = await leadWorkspace(db, envOnly("LEAD_WORKSPACE_ID"), env.ADMIN_EMAILS);
    const org = id && (await loadOrg(db, id));
    if (!org) return unavailable();
    const { creds, keys } = await workspaceCreds(db, env, org.id, org.plan);
    const hash = await ipHash(req.headers.get("cf-connecting-ip") || "local", env.HEATMAPSEO_SECRET);
    const result = await createReport(
      { db, org: org.id, payer: { ...org, creds }, creds, keys, demo: isDemo(creds), origin: siteOrigin(req.headers, req.url) },
      parsed.data,
      hash,
    );
    if (!result)
      return json(
        { error: "We’ve reached a daily report limit. If you already requested one, reopen your report or try again tomorrow." },
        429,
      );
    const location = "/free-report/r/" + result.leadToken;
    return req.headers.get("accept") === "application/json"
      ? json({ location }, 201)
      : new Response(null, { status: 303, headers: { Location: location, "Cache-Control": "no-store" } });
  } catch {
    return unavailable();
  }
}
