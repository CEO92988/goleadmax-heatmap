import type { ReportInput } from "@/lib/lead-input";
import { newShareToken, type D1 } from "./db";
import { ipHash } from "./leads";
import { reportSettings } from "./report-settings";
import { seal, sha256Hex, unseal, usableSecret } from "./secrets";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const VERIFY_TTL = 20 * MINUTE;

type MailBinding = {
  send(message: { to: string[]; from: string; subject: string; text: string }): Promise<unknown>;
};
type VerificationEnv = { EMAIL?: unknown; EMAIL_FROM?: string; HEATMAPSEO_SECRET?: string };

// Verification must use a configured sender and an explicit, trusted HTTPS origin.
// The general account mailer can fall back to logging, which cannot verify ownership.
export function verificationConfig(env: VerificationEnv, publicUrl?: string) {
  if (!usableSecret(env.HEATMAPSEO_SECRET) || !env.EMAIL || typeof (env.EMAIL as MailBinding).send !== "function") return null;
  const from = env.EMAIL_FROM?.trim();
  if (!from || /[\r\n]/.test(from) || !/^(?:[^<>]+\s<)?[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+>?$/.test(from)) return null;
  try {
    const url = new URL(publicUrl || "");
    if (url.protocol !== "https:" || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    return { mail: env.EMAIL as MailBinding, from, secret: env.HEATMAPSEO_SECRET, origin: url.origin };
  } catch {
    return null;
  }
}

export async function requestVerification(db: D1, org: string, input: ReportInput & { email: string }, ip: string,
  config: NonNullable<ReturnType<typeof verificationConfig>>, now = Date.now()) {
  const { dailyCap, ipCap } = await reportSettings(db, org);
  const token = newShareToken();
  const tokenHash = await sha256Hex(token);
  const emailHash = await ipHash("report-email:" + input.email, config.secret);
  const ipDigest = await ipHash(ip, config.secret);
  const payload = await seal(config.secret, "report-verification:" + tokenHash, JSON.stringify(input));
  // Keep rate-limit metadata for a day and remove expired contact data on subsequent requests.
  await db.prepare("UPDATE report_verifications SET payload=NULL, state=CASE WHEN state='pending' THEN 'expired' ELSE state END WHERE expires_ms<=?1 AND payload IS NOT NULL").bind(now).run();
  await db.prepare("DELETE FROM report_verifications WHERE created_ms<?1").bind(now - DAY).run();
  // The limits and insert run in one statement, including under concurrent requests.
  const inserted = await db.prepare(`INSERT INTO report_verifications(token_hash,org_id,email_hash,ip_hash,created_ms,expires_ms,state,payload)
    SELECT ?1,?2,?3,?4,?5,?6,'pending',?7
    WHERE (SELECT count(*) FROM report_verifications WHERE org_id=?2 AND created_ms>?8) < ?9
    AND (SELECT count(*) FROM report_verifications WHERE org_id=?2 AND ip_hash=?4 AND created_ms>?8) < ?10
    AND NOT EXISTS(SELECT 1 FROM report_verifications WHERE org_id=?2 AND email_hash=?3 AND created_ms>?11)`)
    .bind(tokenHash, org, emailHash, ipDigest, now, now + VERIFY_TTL, payload, now - DAY, dailyCap, ipCap, now - 15 * MINUTE).run();
  if (!inserted.meta?.changes) return;
  try {
    await config.mail.send({ to: [input.email], from: config.from, subject: "Verify your local rank report request",
      text: "Confirm your email to open your requested report. This link expires in 20 minutes.\n\n" +
        config.origin + "/verify-report?token=" + token + "\n\nIf you did not request this report, you can ignore this message." });
  } catch {
    await db.prepare("UPDATE report_verifications SET state='failed',payload=NULL WHERE token_hash=?1").bind(tokenHash).run();
    throw new Error("Verification email could not be sent");
  }
}

export async function claimVerification(db: D1, org: string, token: string, secret: string, now = Date.now()) {
  if (!/^[A-Za-z0-9_-]{32}$/.test(token)) return null;
  const hash = await sha256Hex(token);
  const claimed = await db.prepare("UPDATE report_verifications SET state='claimed' WHERE token_hash=?1 AND org_id=?2 AND state='pending' AND expires_ms>?3")
    .bind(hash, org, now).run();
  if (!claimed.meta?.changes) return null;
  const row = await db.prepare("SELECT payload,ip_hash FROM report_verifications WHERE token_hash=?1 AND org_id=?2")
    .bind(hash, org).first<{ payload: string | null; ip_hash: string }>();
  await db.prepare("UPDATE report_verifications SET payload=NULL WHERE token_hash=?1 AND org_id=?2").bind(hash, org).run();
  const payload = row?.payload && await unseal(secret, "report-verification:" + hash, row.payload);
  return payload && row ? { payload, ipHash: row.ip_hash } : null;
}
