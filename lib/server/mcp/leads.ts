import { z } from "zod";
import { reportInput } from "@/lib/lead-input";
import { reportLinks } from "@/lib/branding/report-links";
import { createReport, listLeads } from "../leads";
import { setIndexing } from "../indexing";
import { tool, ToolError } from "./tool";

export const leadTools = [
  tool({
    name: "create_free_report",
    title: "Create free local report",
    description:
      "Creates a lead and queues a shareable Maps report for a business name or Google Maps URL. No messages are sent. Live runs require the approved maxCostUsd for lookup and scan. Demo runs are free.",
    shape: { ...reportInput, maxCostUsd: z.number().positive().max(1000).optional() },
    readOnly: false,
    destructive: false,
    idempotent: false,
    openWorld: true,
    handler: async (args, ctx) => {
      if (!ctx.demo && !args.maxCostUsd) throw new ToolError("Set maxCostUsd for a live report.");
      const result = await createReport(ctx, args, undefined, args.maxCostUsd);
      if (!result) throw new ToolError("Daily report limit reached.");
      // MCP has no submitting-browser cookie. Its active share link is the usable
      // status page; never advertise an unreadable public receipt or its secret.
      return JSON.stringify({
        ...result,
        leadToken: undefined,
        ownerSecret: undefined,
        statusUrl: "shareUrl" in result ? result.shareUrl : undefined,
      });
    },
  }),
  tool({
    name: "get_report_links",
    title: "Get report links",
    description: "Returns the currently active public share and asset URLs for a scan or lead ID in this workspace.",
    shape: { id: z.string().min(1).max(64) },
    handler: async ({ id }, ctx) => {
      const row = await ctx.db
        .prepare(
          "SELECT s.share_token FROM scans s LEFT JOIN leads l ON s.org_id=l.org_id AND s.id=l.scan_run_id WHERE s.org_id=?1 AND (s.id=?2 OR l.id=?2)",
        )
        .bind(ctx.org, id)
        .first<{ share_token: string }>();
      if (!row?.share_token) throw new ToolError("No active report link.");
      return JSON.stringify(reportLinks(ctx.origin, row.share_token));
    },
  }),
  tool({
    name: "list_leads",
    title: "List workspace leads",
    description: "Returns contact details, scan status and public links for this workspace, newest first.",
    shape: { limit: z.number().int().min(1).max(100).default(20), offset: z.number().int().nonnegative().default(0) },
    handler: async ({ limit, offset }, ctx) => JSON.stringify(await listLeads(ctx.db, ctx.org, ctx.origin, limit, offset)),
  }),
  tool({
    name: "set_share_indexing",
    title: "Set workspace share indexing",
    description:
      "Publish all current and future active workspace share links in the public sitemap and allow indexing, or withdraw them.",
    shape: { indexShares: z.boolean() },
    readOnly: false,
    destructive: true,
    idempotent: true,
    openWorld: true,
    handler: async ({ indexShares }, ctx) => {
      await setIndexing(ctx.db, ctx.org, indexShares);
      return JSON.stringify({ indexShares });
    },
  }),
];
