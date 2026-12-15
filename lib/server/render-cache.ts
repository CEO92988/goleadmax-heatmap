import { getCloudflareContext } from "@opennextjs/cloudflare";
import { HEATMAP_RENDER_VERSION } from "@/tools/geogrid/heatmap-image";

export async function renderKey(origin: string, token: string, format: string, version: unknown, brand: unknown) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify([token, version, brand])));
  const hex = Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, "0")).join("");
  return new URL("/_cache/reports/v" + HEATMAP_RENDER_VERSION + "/" + format + "/" + hex, origin).href;
}
export function renderStore() {
  return typeof caches !== "undefined" ? (caches as unknown as { default?: Cache }).default : null;
}
// Call only once the share, portal settings and domain have been checked.
export async function cachedRender(key: Promise<string>, draw: () => Promise<Response>, store = renderStore()) {
  if (!store) return draw();
  const url = await key;
  const hit = await store.match(url).catch(() => undefined);
  if (hit) {
    const response = new Response(hit.body, hit);
    response.headers.set("Cache-Control", "no-store");
    response.headers.set("X-Heatmap-Cache", "hit");
    return response;
  }
  const response = await draw();
  if (response.ok) {
    const copy = response.clone();
    const entry = new Response(copy.body, copy);
    entry.headers.set("Cache-Control", "public, max-age=600");
    const put = store.put(url, entry).catch(() => undefined);
    try {
      getCloudflareContext().ctx.waitUntil(put);
    } catch {
      await put;
    }
  }
  return response;
}
