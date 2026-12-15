import { apiWorkspace } from "@/lib/server/workspace";
import { crossSite } from "@/lib/server/app-settings";
import { json } from "@/lib/server/db";
import { options, reportSettings } from "@/lib/server/report-settings";
import { putSetting } from "@/lib/server/settings";
export async function GET() {
  const ws = await apiWorkspace(["owner", "admin"]);
  if (ws instanceof Response) return ws;
  return json(await reportSettings(ws.db, ws.id));
}
export async function PATCH(req: Request) {
  const ws = await apiWorkspace(["owner", "admin"]);
  if (ws instanceof Response) return ws;
  if (crossSite(req)) return json({ error: "Cross-site request" }, 403);
  const input = options.partial().safeParse(await req.json().catch(() => null));
  if (!input.success) return json({ error: "Check report limits and grid size." }, 400);
  await ws.db.batch(Object.entries(input.data).map(([key, n]) => putSetting(ws.db, ws.id, key, String(Number(n)))));
  return json(await reportSettings(ws.db, ws.id));
}
