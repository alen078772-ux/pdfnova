// Minimal pure-TypeScript byte-mode QR Code matrix generator (Versions 1-8, EC Level L)
// Zero external dependencies or network requests.

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i += 1) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: Uint8Array, ecCount: number): Uint8Array {
  const gen = rsGeneratorPoly(ecCount);
  const res = new Uint8Array(data.length + ecCount);
  res.set(data, 0);
  for (let i = 0; i < data.length; i += 1) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j += 1) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

// Version 1..8 (EC Level L) single-block/multi-block capacities
const VERSION_SPEC: ReadonlyArray<{
  version: number;
  size: number;
  totalDataBytes: number;
  ecPerBlock: number;
  blocks: number;
  align: readonly number[];
}> = [
  { version: 1, size: 21, totalDataBytes: 19, ecPerBlock: 7, blocks: 1, align: [] },
  { version: 2, size: 25, totalDataBytes: 34, ecPerBlock: 10, blocks: 1, align: [6, 18] },
  { version: 3, size: 29, totalDataBytes: 55, ecPerBlock: 15, blocks: 1, align: [6, 22] },
  { version: 4, size: 33, totalDataBytes: 80, ecPerBlock: 20, blocks: 1, align: [6, 26] },
  { version: 5, size: 37, totalDataBytes: 108, ecPerBlock: 26, blocks: 1, align: [6, 30] },
  { version: 6, size: 41, totalDataBytes: 136, ecPerBlock: 18, blocks: 2, align: [6, 34] },
  { version: 7, size: 45, totalDataBytes: 156, ecPerBlock: 20, blocks: 2, align: [6, 22, 38] },
  { version: 8, size: 49, totalDataBytes: 194, ecPerBlock: 24, blocks: 2, align: [6, 24, 42] },
];

function placeFinder(grid: number[][], reserved: boolean[][], r0: number, c0: number) {
  for (let r = -1; r <= 7; r += 1) {
    for (let c = -1; c <= 7; c += 1) {
      const rr = r0 + r;
      const cc = c0 + c;
      if (rr < 0 || cc < 0 || rr >= grid.length || cc >= grid.length) continue;
      reserved[rr][cc] = true;
      const inBox = r >= 0 && r <= 6 && c >= 0 && c <= 6;
      const onEdge = r === 0 || r === 6 || c === 0 || c === 6;
      const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
      grid[rr][cc] = inBox && (onEdge || inCenter) ? 1 : 0;
    }
  }
}

function placeAlignment(grid: number[][], reserved: boolean[][], r0: number, c0: number) {
  for (let r = -2; r <= 2; r += 1) {
    for (let c = -2; c <= 2; c += 1) {
      const rr = r0 + r;
      const cc = c0 + c;
      reserved[rr][cc] = true;
      const onEdge = Math.abs(r) === 2 || Math.abs(c) === 2;
      grid[rr][cc] = onEdge || (r === 0 && c === 0) ? 1 : 0;
    }
  }
}

function getFormatBits(maskPattern: number): number {
  // EC Level L = 01
  const data = (0b01 << 3) | maskPattern;
  let d = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i -= 1) {
    if (d & (1 << i)) d ^= poly << (i - 10);
  }
  return ((data << 10) | d) ^ 0b101010000010010;
}

/**
 * Generate a 2D boolean QR matrix (true = dark module) for any UTF-8 string up to ~190 bytes.
 */
export function generateQrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const spec = VERSION_SPEC.find((v) => bytes.length + 2 <= v.totalDataBytes);
  if (!spec) {
    throw new Error("Input exceeds supported QR payload length.");
  }

  // Encode byte mode stream
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i -= 1) bits.push((val >> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, 8);
  for (const b of bytes) pushBits(b, 8);
  pushBits(0, Math.min(4, spec.totalDataBytes * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = new Uint8Array(spec.totalDataBytes);
  for (let i = 0; i < bits.length / 8; i += 1) {
    let val = 0;
    for (let b = 0; b < 8; b += 1) val = (val << 1) | bits[i * 8 + b];
    dataBytes[i] = val;
  }
  const pad = [0xec, 0x11];
  for (let i = bits.length / 8, p = 0; i < dataBytes.length; i += 1, p += 1) {
    dataBytes[i] = pad[p % 2];
  }

  // Split into blocks & compute Reed-Solomon EC
  const blockLen = Math.floor(spec.totalDataBytes / spec.blocks);
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (let b = 0; b < spec.blocks; b += 1) {
    const slice = dataBytes.slice(offset, offset + blockLen);
    offset += blockLen;
    dataBlocks.push(slice);
    ecBlocks.push(rsEncode(slice, spec.ecPerBlock));
  }

  const finalBytes: number[] = [];
  for (let i = 0; i < blockLen; i += 1) {
    for (const blk of dataBlocks) finalBytes.push(blk[i]);
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const ec of ecBlocks) finalBytes.push(ec[i]);
  }

  const size = spec.size;
  const grid = Array.from({ length: size }, () => Array<number>(size).fill(0));
  const reserved = Array.from({ length: size }, () => Array<boolean>(size).fill(false));

  placeFinder(grid, reserved, 0, 0);
  placeFinder(grid, reserved, 0, size - 7);
  placeFinder(grid, reserved, size - 7, 0);

  for (let i = 8; i < size - 8; i += 1) {
    reserved[6][i] = true;
    reserved[i][6] = true;
    grid[6][i] = i % 2 === 0 ? 1 : 0;
    grid[i][6] = i % 2 === 0 ? 1 : 0;
  }

  for (const r of spec.align) {
    for (const c of spec.align) {
      if (reserved[r][c]) continue;
      placeAlignment(grid, reserved, r, c);
    }
  }

  // Reserve format info + dark module
  for (let i = 0; i < 9; i += 1) {
    if (i < size) {
      reserved[8][i] = true;
      reserved[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i += 1) {
    reserved[8][size - 1 - i] = true;
    reserved[size - 1 - i][8] = true;
  }
  grid[4 * spec.version + 9][8] = 1;
  reserved[4 * spec.version + 9][8] = true;

  // Place data bits (mask pattern 0: (r + c) % 2 === 0)
  const bitStream: number[] = [];
  for (const byte of finalBytes) {
    for (let b = 7; b >= 0; b -= 1) bitStream.push((byte >> b) & 1);
  }

  let bitIdx = 0;
  let up = true;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col -= 1;
    for (let step = 0; step < size; step += 1) {
      const r = up ? size - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (reserved[r][c]) continue;
        const bit = bitIdx < bitStream.length ? bitStream[bitIdx] : 0;
        bitIdx += 1;
        grid[r][c] = (r + c) % 2 === 0 ? bit ^ 1 : bit;
      }
    }
    up = !up;
  }

  // Write format bits for mask 0
  const fmt = getFormatBits(0);
  const fBits = Array.from({ length: 15 }, (_, i) => (fmt >> (14 - i)) & 1);
  const coords1 = [
    [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
    [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
  ];
  const coords2 = [
    [size - 1, 8], [size - 2, 8], [size - 3, 8], [size - 4, 8],
    [size - 5, 8], [size - 6, 8], [size - 7, 8],
    [8, size - 8], [8, size - 7], [8, size - 6], [8, size - 5],
    [8, size - 4], [8, size - 3], [8, size - 2], [8, size - 1],
  ];
  for (let i = 0; i < 15; i += 1) {
    grid[coords1[i][0]][coords1[i][1]] = fBits[i];
    grid[coords2[i][0]][coords2[i][1]] = fBits[i];
  }

  return grid.map((row) => row.map((v) => v === 1));
}
