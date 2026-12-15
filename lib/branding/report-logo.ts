import { MAX_LOGO } from "./types";

function fits(width: number, height: number) {
  return width > 0 && width <= 1024 && height > 0 && height <= 1024;
}

function jpegFits(bytes: DataView) {
  if (bytes.getUint16(0) !== 0xffd8) return false;
  let pos = 2;
  while (pos < bytes.byteLength) {
    if (bytes.getUint8(pos++) !== 0xff) return false;
    while (bytes.getUint8(pos) === 0xff) pos++;
    const marker = bytes.getUint8(pos++);
    if (marker === 0xda || marker === 0xd9) return false;
    const length = bytes.getUint16(pos);
    if (length < 2 || pos + length > bytes.byteLength) return false;
    // Baseline, extended sequential and progressive start-of-frame segments.
    if (marker >= 0xc0 && marker <= 0xc2)
      return length >= 11 && fits(bytes.getUint16(pos + 5), bytes.getUint16(pos + 3));
    pos += length;
  }
  return false;
}

/** Inspect the encoded file before handing it to the image renderer. */
export function reportLogo(src: string | null): string | null {
  if (!src || src.length > MAX_LOGO) return null;
  const match = /^data:image\/(png|jpeg|svg\+xml);base64,([a-z0-9+/]+={0,2})$/i.exec(src);
  if (!match) return null;
  try {
    const raw = atob(match[2]);
    const type = match[1].toLowerCase();
    if (type === "svg+xml") {
      if (raw.length > 30 * 1024 || !/<svg\b/i.test(raw)) return null;
      // Permit local fragments only, including in paint servers and CSS.
      if (/<\s*(?:[\w.-]+:)?(?:image|foreignObject|script)\b|@import|<!DOCTYPE|<!ENTITY|<\?xml-stylesheet|\\|&#/i.test(raw)) return null;
      if (/\bhref\s*=(?!\s*["']#)|url\s*\((?!\s*["']?#)/i.test(raw)) return null;
      return src;
    }
    const bytes = new DataView(Uint8Array.from(raw, c => c.charCodeAt(0)).buffer);
    if (type === "jpeg") return jpegFits(bytes) ? src : null;
    if (!raw.startsWith("\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR")) return null;
    return fits(bytes.getUint32(16), bytes.getUint32(20)) ? src : null;
  } catch {
    return null;
  }
}
