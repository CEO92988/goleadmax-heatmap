"use server";

import { revalidatePath } from "next/cache";
import { canReadLeads } from "@/lib/server/leads";
import { isAdminEmail, pageWorkspace } from "@/lib/server/workspace";

export async function reviewLead(data: FormData) {
  const ws = await pageWorkspace();
  if (!canReadLeads(ws.role, isAdminEmail(ws.user.email))) throw new Error("Not authorized.");
  const id = String(data.get("id") || ""), status = String(data.get("status") || "");
  const source = String(data.get("source") || "").trim();
  if (!/^[a-f0-9-]{36}$/i.test(id) || !["matched", "needs_review"].includes(status)) throw new Error("Invalid review.");
  if (status === "matched") {
    let url: URL;
    try { url = new URL(source); } catch { throw new Error("Add a public business source URL."); }
    if (source.length > 2048 || url.protocol !== "https:" || url.username || url.password) throw new Error("Use a public HTTPS source URL.");
  }
  await ws.db.prepare(`UPDATE leads SET business_review_status=?1,business_review_source=?2,business_reviewed_by=?3,business_reviewed_at=?4
    WHERE id=?5 AND org_id=?6`)
    .bind(status, status === "matched" ? source : null, ws.user.id, new Date().toISOString(), id, ws.id).run();
  revalidatePath("/leads");
}
