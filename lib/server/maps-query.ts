import { parseBusinessInput } from "../../tools/geogrid/parse";

export const isShortMapsLink = (value: string) => /^https:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps|share\.google|g\.page)\//i.test(value.trim());

/** Short profile links have no listing information in the path. Resolve only
 * Google's shortener, never fetch the destination, and reject opaque links
 * before sending them to the paid listings provider. */
export async function mapsQuery(raw: string, request: typeof fetch = fetch) {
  const value = raw.trim();
  if (!isShortMapsLink(value)) return value;
  const message = "Open the Google link and paste the full Maps address, or enter the business name and city.";
  let destination: URL;
  try {
    const res = await request(value, { redirect: "manual", signal: AbortSignal.timeout(4000) });
    const location = res.headers.get("location");
    await res.body?.cancel();
    if (!location) throw new Error(message);
    destination = new URL(location);
  } catch {
    throw new Error(message);
  }
  if (destination.protocol !== "https:" || !["google.com", "www.google.com", "maps.google.com"].includes(destination.hostname))
    throw new Error(message);
  const parsed = parseBusinessInput(destination.href);
  if (parsed.kind === "maps_url" && (parsed.name || parsed.placeId || parsed.cid)) return destination.href;
  if (destination.pathname === "/search" && destination.searchParams.get("q")) return destination.searchParams.get("q")!;
  throw new Error(message);
}
