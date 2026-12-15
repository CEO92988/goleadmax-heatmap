import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { bookingUrl, qrGraphic, qrMatrix } from "../lib/branding/qr";

test("byte QR matches independent Python qrcode level L mask 0 matrices including ECC", () => {
  for (const [length, hash] of [
    [26, "cbe38f50944e3fb5e5c18db8e10f0c977c48a177ef2ee2300535e6fd23b04623"],
    [300, "0ff5ed43923c4dfe2bf2196765aa57957f1be8a78d317f476abf5148c33090b7"],
    [900, "f56752d78a03fd5e1efac9564284a8b3bc7917f3caf10cc44d4540dd9e78627c"],
  ] as const) {
    const rows = qrMatrix("a".repeat(length));
    const format = Array.from({ length: 15 }, (_, i) => rows[i < 8 ? i + Number(i >= 6) : rows.length - 15 + i][8]);
    assert.equal(parseInt(format.reverse().join(""), 2), 0x77c4, "level L, mask zero");
    assert.equal(rows[3].slice(0, 8).join(""), "10111010");
    assert.equal(createHash("sha256").update(Buffer.from(rows.flat())).digest("hex"), hash);
  }
});

test("booking QR has four quiet modules and decodes to the configured URL", () => {
  assert.equal(bookingUrl(null), "https://ceo929.com/booking");
  assert.equal(bookingUrl("  "), "https://ceo929.com/booking");
  assert.equal(bookingUrl(" https://example.org/meet "), "https://example.org/meet");
  const url = bookingUrl("https://example.org/meet");
  const rows = qrMatrix(url),
    n = rows.length;
  assert.equal(qrGraphic(url).size, n + 8);
  let bits = "";
  for (let x = n - 1, up = true; x > n - 14; x -= 2, up = !up) {
    for (let i = 0; i < n; i++)
      for (const j of [x, x - 1]) {
        const y = up ? n - 1 - i : i;
        if ((j >= n - 8 && y < 9) || y === 6 || (j >= n - 9 && j <= n - 5 && y >= n - 9 && y <= n - 5)) continue;
        bits += rows[y][j] ^ Number((j + y) % 2 === 0);
      }
  }
  assert.equal(bits.slice(0, 4), "0100");
  assert.equal(parseInt(bits.slice(4, 12), 2), url.length);
  assert.equal(
    Buffer.from(
      bits
        .slice(12, 12 + 8 * url.length)
        .match(/.{8}/g)!
        .map((b) => parseInt(b, 2)),
    ).toString(),
    url,
  );
});
