/** QR Model 2, byte mode, level L, mask 0. Block counts and parity bytes per
 * block are indexed by version. Geometry determines the data capacity. */
const blocks = [
  0, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25,
];
const parity = [0, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28];

function multiply(x: number, y: number) {
  let result = 0;
  while (y) {
    if (y & 1) result ^= x;
    x = (x << 1) ^ (x & 128 ? 0x11d : 0);
    y >>= 1;
  }
  return result;
}

function interleave(data: number[], count: number, ecc: number) {
  // Reed-Solomon generator over GF(256).
  let generator = [1],
    root = 1;
  for (let i = 0; i < ecc; i++) {
    generator = [...generator, 0].map((v, j) => v ^ multiply(generator[j - 1] ?? 0, root));
    root = multiply(root, 2);
  }
  const chunks = [],
    checks = [];
  for (let i = 0; i < count; i++) {
    const chunk = data.splice(0, Math.floor(data.length / (count - i)));
    const rem = Array(ecc).fill(0);
    for (const b of chunk) {
      const factor = b ^ rem.shift();
      rem.push(0);
      for (let j = 0; j < ecc; j++) rem[j] ^= multiply(generator[j + 1], factor);
    }
    chunks.push(chunk);
    checks.push(rem);
  }
  const out = [];
  for (const group of [chunks, checks]) {
    for (let i = 0; i < group[count - 1].length; i++) for (const part of group) if (i < part.length) out.push(part[i]);
  }
  return out;
}

export function qrMatrix(url: string) {
  const bytes = new TextEncoder().encode(url);
  for (let v = 1; v <= 40; v++) {
    const n = v * 4 + 17;
    const cells = Array.from({ length: n }, () => Array<number>(n).fill(-1));
    const square = (x: number, y: number, radius: number) => {
      for (let i = -radius; i <= radius; i++)
        for (let j = -radius; j <= radius; j++) {
          const d = Math.max(Math.abs(i), Math.abs(j));
          if (cells[y + i]?.[x + j] !== undefined) cells[y + i][x + j] = Number(d !== radius - 2 && d !== radius);
        }
    };
    for (let i = 0; i < n; i++) cells[6][i] = cells[i][6] = 1 - (i % 2);
    square(3, 3, 4);
    square(n - 4, 3, 4);
    square(3, n - 4, 4);
    if (v > 1) {
      const count = Math.floor(v / 7) + 2;
      const step = v === 32 ? 26 : Math.ceil((n - 13) / (2 * count - 2)) * 2;
      const centers = Array.from({ length: count }, (_, i) => (i ? n - 7 - step * (count - 1 - i) : 6));
      for (const x of centers)
        for (const y of centers) {
          if ((x === 6 && (y === 6 || y === n - 7)) || (y === 6 && x === n - 7)) continue;
          for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) cells[y + i][x + j] = Number(Math.max(Math.abs(i), Math.abs(j)) !== 1);
        }
    }
    // BCH format word for L/0 including the fixed XOR mask.
    for (let i = 0; i < 15; i++) {
      const bit = (0x77c4 >> i) & 1;
      cells[i < 8 ? i + (i >= 6 ? 1 : 0) : n - 15 + i][8] = bit;
      cells[8][i < 8 ? n - 1 - i : i === 8 ? 7 : 14 - i] = bit;
    }
    cells[n - 8][8] = 1;
    if (v >= 7) {
      let rem = v << 12;
      for (let i = 17; i >= 12; i--) if (rem & (1 << i)) rem ^= 0x1f25 << (i - 12);
      for (let i = 0; i < 18; i++) {
        const x = n - 11 + (i % 3),
          y = Math.floor(i / 3);
        cells[x][y] = cells[y][x] = (((v << 12) | rem) >> i) & 1;
      }
    }
    const ecc = parity[v] ?? 30;
    const capacity = Math.floor(cells.reduce((sum, row) => sum + row.filter((x) => x < 0).length, 0) / 8) - blocks[v] * ecc;
    if (bytes.length + (v < 10 ? 2 : 3) > capacity) continue;
    const data = v < 10 ? [0x40 | (bytes.length >> 4)] : [0x40 | (bytes.length >> 12), (bytes.length >> 4) & 255];
    let tail = bytes.length & 15;
    for (const b of bytes) {
      data.push((tail << 4) | (b >> 4));
      tail = b & 15;
    }
    data.push(tail << 4);
    for (let i = 0; data.length < capacity; i++) data.push(i % 2 ? 17 : 236);
    const stream = interleave(data, blocks[v], ecc);
    let k = 0,
      up = true;
    for (let col = n - 1; col > 0; col -= 2, up = !up) {
      if (col === 6) col--;
      for (let row = 0; row < n; row++)
        for (const x of [col, col - 1]) {
          const y = up ? n - 1 - row : row;
          if (cells[y][x] >= 0) continue;
          cells[y][x] = ((stream[k >> 3] >> (7 - (k % 8))) & 1) ^ Number((x + y) % 2 === 0);
          k++;
        }
    }
    return cells;
  }
  throw new RangeError("URL exceeds QR capacity");
}

export function qrGraphic(url: string) {
  const matrix = qrMatrix(url);
  const size = matrix.length + 8;
  const path = matrix.map((row, y) => row.map((bit, x) => (bit ? `M${x + 4} ${y + 4}h1v1h-1z` : "")).join("")).join("");
  return { size, path };
}

export const bookingUrl = (configuredUrl?: string | null) => configuredUrl?.trim() || "https://ceo929.com/booking";
