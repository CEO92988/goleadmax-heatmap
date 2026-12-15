import { z } from "zod";
import type { D1 } from "./d1";
import { GRID_SIZES } from "@/tools/geogrid/grid";
export const options = z
  .object({
    indexShares: z.boolean(),
    dailyCap: z.number().int().min(0).max(10000),
    ipCap: z.number().int().min(0).max(10000),
    gridSize: z.number().refine((n) => GRID_SIZES.includes(n)),
  })
  .strict();
export async function reportSettings(db: D1, org: string) {
  const { results } = await db
    .prepare("SELECT key,value FROM settings WHERE org_id=?1 AND key IN ('indexShares','dailyCap','ipCap','gridSize')")
    .bind(org)
    .all<{ key: string; value: string }>();
  const rows = Object.fromEntries(results.map(({ key, value }) => [key, Number(value)]));
  return options.parse({ dailyCap: 25, ipCap: 3, gridSize: 7, ...rows, indexShares: rows.indexShares === 1 });
}
