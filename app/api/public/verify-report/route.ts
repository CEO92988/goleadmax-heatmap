import { leadInput } from "@/lib/lead-input";
import { crossSite } from "@/lib/server/app-settings";
import { getDb, json } from "@/lib/server/db";
import { createReport, ownerCookie, RECEIPT_TTL_SECONDS } from "@/lib/server/leads";
import { claimVerification, verificationConfig } from "@/lib/server/report-verification";
import { isDemo, loadOrg, workspaceCreds } from "@/lib/server/tenant";
import { appEnv } from "@/lib/server/workspace";
import { envOnly } from "@/tools/geogrid/providers";

const redirect = (location: string) => new Response(null, {
  status: 303, headers: { Location: location, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
});

// Only the short token is accepted. Bound the stream even without Content-Length.
async function readToken(req: Request) {
  const reader = req.body?.getReader();
  if (!reader) return null;
  const bytes = new Uint8Array(512);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > bytes.length) {
        void reader.cancel().catch(() => {});
        return null;
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    return new URLSearchParams(new TextDecoder().decode(bytes.subarray(0, size))).get("token");
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function POST(req: Request) {
  if (crossSite(req) || req.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded") {
    return json({ error: "Confirm from the verification page." }, 403);
  }
  const token = await readToken(req);
  if (!token || !/^[A-Za-z0-9_-]{32}$/.test(token)) return redirect("/verify-report?error=invalid");
  try {
    const db = await getDb(), env = appEnv(), config = verificationConfig(env, envOnly("PUBLIC_SITE_URL"));
    const id = envOnly("LEAD_WORKSPACE_ID");
    const org = db && id && (await loadOrg(db, id));
    if (!db || !config || !org) return redirect("/verify-report?error=unavailable");
    const { creds, keys } = await workspaceCreds(db, env, org.id, org.plan);
    const verified = await claimVerification(db, org.id, token, config.secret);
    if (!verified) return redirect("/verify-report?error=invalid");
    const input = leadInput.safeParse(JSON.parse(verified.payload));
    if (!input.success) return redirect("/verify-report?error=invalid");
    const result = await createReport(
      { db, org: org.id, payer: { ...org, creds }, creds, keys, demo: isDemo(creds), origin: config.origin },
      input.data, verified.ipHash,
    );
    if (!result) return redirect("/verify-report?error=limit");
    await db.prepare("UPDATE leads SET email_verified_at=?1 WHERE id=?2 AND org_id=?3")
      .bind(new Date().toISOString(), result.leadId, org.id).run();
    const response = redirect("/free-report/r/" + result.leadToken);
    response.headers.set("Set-Cookie", ownerCookie(result.leadToken) + "=" + result.ownerSecret +
      "; Path=/free-report; Max-Age=" + RECEIPT_TTL_SECONDS + "; HttpOnly; Secure; SameSite=Lax");
    return response;
  } catch {
    return redirect("/verify-report?error=unavailable");
  }
}
