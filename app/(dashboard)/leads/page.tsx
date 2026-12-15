import { notFound } from "next/navigation";
import { headers } from "next/headers";
import Link from "next/link";
import { isAdminEmail, pageWorkspace } from "@/lib/server/workspace";
import { canReadLeads, listLeads } from "@/lib/server/leads";
import { emailSnippet } from "@/lib/branding/report-links";
import { siteOrigin } from "@/lib/server/public-site";
import { Copy } from "@/components/public/actions";
export default async function Leads({ searchParams }: PageProps<"/leads">) {
  const ws = await pageWorkspace();
  if (!canReadLeads(ws.role, isAdminEmail(ws.user.email))) notFound();
  const page = Math.max(0, Math.floor(Number((await searchParams).page) || 0));
  const rows = await listLeads(ws.db, ws.id, siteOrigin(await headers()), 26, page * 25);
  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="text-3xl font-semibold">Leads</h1>
      {!rows.length && <p className="py-6">No report requests on this page.</p>}
      {rows.slice(0, 25).map(({ id, business, city, state, name, email, phone, status, links, keyword }) => {
        const snippet = links && emailSnippet(links);
        return (
          <article className="border-b border-line py-6 space-y-3 [overflow-wrap:anywhere]" key={id}>
            <div className="flex flex-wrap justify-between gap-2">
              <h2 className="text-xl font-semibold">{business}</h2>
              <span>{status.replaceAll("_", " ")}</span>
            </div>
            <p>{[city, state, keyword].filter(Boolean).join(" · ")}</p>
            <p>{[name, email, phone].filter(Boolean).join(" · ")}</p>
            {links && snippet && (
              <>
                <div className="flex flex-wrap gap-5 underline">
                  <a href={links.shareUrl}>Report</a>
                  <a href={links.pdfUrl}>PDF</a>
                  <a href={links.emailPreviewUrl}>Preview image</a>
                  <a href={links.gifUrl}>Animated preview</a>
                </div>
                <details>
                  <summary className="cursor-pointer">Email assets</summary>
                  <textarea
                    className="my-3 block w-full border border-line p-3"
                    aria-label="HTML snippet"
                    readOnly
                    rows={4}
                    value={snippet.html}
                  />
                  <Copy value={snippet.html} label="Copy HTML" />
                  <p>{snippet.text}</p>
                  <Copy value={snippet.text} label="Copy plain text" />
                </details>
              </>
            )}
          </article>
        );
      })}
      <nav className="flex gap-6 py-6">
        {page > 0 && <Link href={"/leads?page=" + (page - 1)}>Previous</Link>}
        {rows.length > 25 && <Link href={"/leads?page=" + (page + 1)}>Next</Link>}
      </nav>
    </div>
  );
}
