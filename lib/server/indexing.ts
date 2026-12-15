import type { D1 } from "./d1";
import { TABLES } from "./share";
import { putSetting } from "./settings";

export const setIndexing = (db: D1, org: string, on: boolean) => putSetting(db, org, "indexShares", on ? "1" : "0").run();

export async function indexShares(db: D1, org: string) {
  return !!(await db.prepare("SELECT 1 FROM settings WHERE org_id=?1 AND key='indexShares' AND value='1'").bind(org).first());
}

const links = [
  ...TABLES.map(({ table }) => "SELECT org_id, share_token FROM " + table + " WHERE share_token IS NOT NULL"),
  "SELECT b.org_id,b.share_token FROM business_shares b LEFT JOIN client_portals p USING(org_id,business_key) WHERE COALESCE(p.enabled,1)=1",
];
export async function visibleTokens(db: D1, token?: string) {
  // One query per table: D1 allows only a few terms in a compound SELECT, and there are more tables than that.
  const rows = await Promise.all(
    links.map(async (query) => {
      const stmt = db.prepare(query + " AND org_id IN (SELECT org_id FROM settings WHERE key='indexShares' AND value='1')" + (token ? " AND share_token=?1" : ""));
      const { results } = await (token ? stmt.bind(token) : stmt).all<{ share_token: string }>();
      return results.map((r) => r.share_token);
    }),
  );
  return rows.flat().filter((t) => /^[\w-]{32}$/.test(t));
}

export async function shareHeaders(response: Response, path: string, db?: D1) {
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  const token = /^\/share\/([\w-]{32})\/?$/.exec(path)?.[1];
  if (db && token && response.ok && (await visibleTokens(db, token).catch(() => [])).length) response.headers.delete("X-Robots-Tag");
}
