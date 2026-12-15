// GIF89a with one global 3:3:2 palette. Reserve the darkest cell for the card background.
export function encodeGif({ width, height, rgba }: { width: number; height: number; rgba: Uint8Array }, reveal: Uint8Array) {
  const bytes: number[] = [];
  const word = (v: number) => bytes.push(v & 255, v >> 8);
  const ascii = (s: string) => bytes.push(...new TextEncoder().encode(s));
  ascii("GIF89a");
  word(width);
  word(height);
  bytes.push(247, 0, 0);
  for (let i = 0; i < 256; i++) {
    if (!i) bytes.push(17, 17, 22);
    else bytes.push(Math.round(((i >> 5) * 255) / 7), Math.round((((i >> 2) & 7) * 255) / 7), (i & 3) * 85);
  }
  bytes.push(33, 255, 11);
  ascii("NETSCAPE2.0");
  bytes.push(3, 1, 0, 0, 0);
  const pixels = reveal.map((_, i) => (rgba[4 * i] & 224) | ((rgba[4 * i + 1] >> 3) & 28) | (rgba[4 * i + 2] >> 6));
  for (let frame = 0; frame <= 6; frame++) {
    bytes.push(33, 249, 4, 4);
    word(frame === 6 ? 240 : 12);
    bytes.push(0, 0, 44);
    word(0);
    word(0);
    word(width);
    word(height);
    bytes.push(0, 8);
    const data = lzw(pixels.map((p, i) => (reveal[i] <= frame ? p : 0)));
    for (let i = 0; i < data.length; i += 255) bytes.push(Math.min(255, data.length - i), ...data.slice(i, i + 255));
    bytes.push(0);
  }
  bytes.push(59);
  return new Uint8Array(bytes);
}

function lzw(input: Uint8Array) {
  const dict = new Map<number, number>(),
    out: number[] = [];
  let next = 258,
    size = 9,
    buffer = 0,
    bits = 0;
  function write(code: number) {
    buffer |= code << bits;
    bits += size;
    while (bits >= 8) {
      out.push(buffer & 255);
      buffer >>>= 8;
      bits -= 8;
    }
    // The decoder adds each dictionary entry one emitted code later.
    if (next === 1 << size && size < 12) size++;
  }
  write(256);
  let prefix = input[0];
  for (let i = 1; i < input.length; i++) {
    const key = prefix * 256 + input[i],
      hit = dict.get(key);
    if (hit !== undefined) {
      prefix = hit;
      continue;
    }
    write(prefix);
    if (next < 4096) dict.set(key, next++);
    else {
      write(256);
      dict.clear();
      size = 9;
      next = 258;
    }
    prefix = input[i];
  }
  write(prefix);
  write(257);
  if (bits) out.push(buffer);
  return out;
}
