"use strict";

const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

const ASSETS_DIR = path.resolve(__dirname, "..", "assets");
const PNG_PATH = path.join(ASSETS_DIR, "icon.png");
const ICO_PATH = path.join(ASSETS_DIR, "icon.ico");

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, "ascii");
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);

  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);

  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", compressed),
    makeChunk("IEND", Buffer.alloc(0))
  ]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function roundedRectSdf(px, py, cx, cy, halfW, halfH, radius) {
  const qx = Math.abs(px - cx) - (halfW - radius);
  const qy = Math.abs(py - cy) - (halfH - radius);
  const ox = Math.max(qx, 0);
  const oy = Math.max(qy, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(qx, qy), 0) - radius;
}

function blendOver(dstR, dstG, dstB, dstA, srcR, srcG, srcB, srcA) {
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0.0001) return [0, 0, 0, 0];
  const outR = (srcR * srcA + dstR * dstA * (1 - srcA)) / outA;
  const outG = (srcG * srcA + dstG * dstA * (1 - srcA)) / outA;
  const outB = (srcB * srcA + dstB * dstA * (1 - srcA)) / outA;
  return [outR, outG, outB, outA];
}

function renderMasterIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;
  const half = size * 0.445;
  const radius = size * 0.22;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const u = px / size;
      const v = py / size;

      const sdf = roundedRectSdf(px, py, cx, cy, half, half, radius);
      const bgAlpha = clamp01(0.5 - sdf);
      if (bgAlpha <= 0) continue;

      // Gradiente diagonal escuro-índigo (#0f172a -> #4f46e5 -> #6366f1)
      const diag = clamp01((u * 0.65 + v * 0.85 - 0.12) / 1.18);
      let r = 15 + (79 - 15) * diag + 20 * Math.pow(diag, 2);
      let g = 23 + (70 - 23) * diag + 32 * Math.pow(diag, 2);
      let b = 42 + (229 - 42) * diag + 12 * Math.pow(diag, 2);

      // Brilho suave radial atrás da estrela (#10b981 / #818cf8)
      const dx = (px - cx) / (size * 0.34);
      const dy = (py - cy) / (size * 0.34);
      const dist2 = dx * dx + dy * dy;
      const glow = Math.exp(-dist2 * 2.1) * 0.42;
      const emeraldMix = clamp01((u - v + 0.5));
      const glowR = 16 * emeraldMix + 129 * (1 - emeraldMix);
      const glowG = 185 * emeraldMix + 140 * (1 - emeraldMix);
      const glowB = 129 * emeraldMix + 248 * (1 - emeraldMix);
      r = r * (1 - glow) + glowR * glow;
      g = g * (1 - glow) + glowG * glow;
      b = b * (1 - glow) + glowB * glow;

      // Borda sutil translúcida na margem interna
      const borderBand = smoothstep(-2.4, -0.4, sdf) * (1 - smoothstep(-0.4, 0.7, sdf));
      let a = bgAlpha;
      [r, g, b, a] = blendOver(r, g, b, a, 255, 255, 255, borderBand * 0.22 * bgAlpha);

      // Estrela de 4 pontas (✦) centralizada via curva astroide suavizada
      const sx = Math.abs(px - cx) / (size * 0.285);
      const sy = Math.abs(py - cy) / (size * 0.285);
      const starMetric = Math.pow(sx + 0.0001, 0.56) + Math.pow(sy + 0.0001, 0.56);
      const starAlpha = (1 - smoothstep(0.88, 0.94, starMetric)) * bgAlpha;
      if (starAlpha > 0) {
        [r, g, b, a] = blendOver(r, g, b, a, 255, 255, 255, starAlpha);
      }

      // Pequeno ponto esmeralda no canto superior direito da estrela
      const dotCx = cx + size * 0.175;
      const dotCy = cy - size * 0.175;
      const dotDist = Math.hypot(px - dotCx, py - dotCy) - size * 0.036;
      const dotAlpha = clamp01(0.5 - dotDist) * bgAlpha;
      if (dotAlpha > 0) {
        [r, g, b, a] = blendOver(r, g, b, a, 16, 185, 129, dotAlpha);
      }

      const idx = (y * size + x) * 4;
      buf[idx] = Math.round(Math.min(255, Math.max(0, r)));
      buf[idx + 1] = Math.round(Math.min(255, Math.max(0, g)));
      buf[idx + 2] = Math.round(Math.min(255, Math.max(0, b)));
      buf[idx + 3] = Math.round(Math.min(255, Math.max(0, a * 255)));
    }
  }
  return buf;
}

function downsampleRgba(src, srcSize, dstSize) {
  if (srcSize === dstSize) return src;
  const dst = Buffer.alloc(dstSize * dstSize * 4);
  const scale = srcSize / dstSize;

  for (let y = 0; y < dstSize; y++) {
    const y0 = Math.floor(y * scale);
    const y1 = Math.min(srcSize, Math.ceil((y + 1) * scale));
    for (let x = 0; x < dstSize; x++) {
      const x0 = Math.floor(x * scale);
      const x1 = Math.min(srcSize, Math.ceil((x + 1) * scale));
      let r = 0, g = 0, b = 0, a = 0, count = 0;

      for (let sy = y0; sy < y1; sy++) {
        for (let sx = x0; sx < x1; sx++) {
          const i = (sy * srcSize + sx) * 4;
          const alpha = src[i + 3];
          r += src[i] * alpha;
          g += src[i + 1] * alpha;
          b += src[i + 2] * alpha;
          a += alpha;
          count++;
        }
      }

      const outIdx = (y * dstSize + x) * 4;
      if (a > 0 && count > 0) {
        dst[outIdx] = Math.round(r / a);
        dst[outIdx + 1] = Math.round(g / a);
        dst[outIdx + 2] = Math.round(b / a);
        dst[outIdx + 3] = Math.round(a / count);
      }
    }
  }
  return dst;
}

function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = 1 (ICO)
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;

  for (const entry of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = entry.size >= 256 ? 0 : entry.size;
    dir[1] = entry.size >= 256 ? 0 : entry.size;
    dir[2] = 0; // palette colors
    dir[3] = 0; // reserved
    dir.writeUInt16LE(1, 4); // planes
    dir.writeUInt16LE(32, 6); // bpp
    dir.writeUInt32LE(entry.png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += entry.png.length;
  }

  return Buffer.concat([header, ...dirEntries, ...entries.map((e) => e.png)]);
}

function main() {
  fs.mkdirSync(ASSETS_DIR, { recursive: true });
  const master = renderMasterIcon(256);
  const sizes = [256, 48, 32, 16];
  const entries = sizes.map((sz) => {
    const rgba = downsampleRgba(master, 256, sz);
    return { size: sz, png: encodePng(sz, sz, rgba) };
  });

  fs.writeFileSync(PNG_PATH, entries[0].png);
  fs.writeFileSync(ICO_PATH, buildIco(entries));

  console.log(`Icones gerados com sucesso:\n- ${PNG_PATH}\n- ${ICO_PATH}`);
}

main();
