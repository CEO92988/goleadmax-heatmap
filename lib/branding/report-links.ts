import { shareAsset } from "./assets";
export function reportLinks(origin: string, token: string) {
  const base = new URL(origin);
  if (!/^https?:$/.test(base.protocol) || !/^[-\w]{32}$/.test(token)) throw Error("Invalid report URL");
  const shareUrl = base.origin + "/share/" + token;
  const asset = (format: Parameters<typeof shareAsset>[1]) => base.origin + shareAsset(token, format);
  return {
    shareUrl,
    pdfUrl: asset("pdf"),
    pngUrl: shareUrl + "/heatmap.png",
    storyUrl: asset("story"),
    ogUrl: asset("og"),
    emailPreviewUrl: asset("email-preview"),
    gifUrl: asset("gif"),
  };
}
export function emailSnippet(links: ReturnType<typeof reportLinks>) {
  const escape = (s: string) =>
    s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const href = escape(links.shareUrl);
  return {
    html: `<a href="${href}"><img src="${escape(links.emailPreviewUrl)}" alt="View your local rank heatmap" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0"></a>\n<a href="${href}">See your full report</a>`,
    text: "See your full report at " + links.shareUrl,
  };
}
