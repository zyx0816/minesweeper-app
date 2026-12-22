/**
 * 零依赖图标生成器：用 Node 内置 zlib 手写 PNG，绘制深蓝背景 + 蓝色方块 + 白色水雷。
 * 运行：npm run icons  （等价于 node scripts/generate-icons.mjs）
 * 产物：assets/icons/{icon-192,icon-512,icon-maskable-512,apple-touch-icon}.png
 */
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(here, '..');
const outDir = path.join(projectRoot, 'assets', 'icons');

/* ---------- PNG 编码 ---------- */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // 滤波类型 0：None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // 位深
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

/* ---------- 绘图辅助 ---------- */
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const mix = (a, b, t) => a + (b - a) * t;

function sdRoundRect(px, py, cx, cy, halfW, halfH, radius) {
  const qx = Math.abs(px - cx) - (halfW - radius);
  const qy = Math.abs(py - cy) - (halfH - radius);
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  return Math.hypot(ax, ay) + Math.min(Math.max(qx, qy), 0) - radius;
}

function sdCircle(px, py, cx, cy, r) {
  return Math.hypot(px - cx, py - cy) - r;
}

function distanceToSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const lenSq = bax * bax + bay * bay;
  const h = lenSq === 0 ? 0 : clamp01((pax * bax + pay * bay) / lenSq);
  return Math.hypot(pax - bax * h, pay - bay * h);
}

/** 单个采样点的颜色（不含透明度，背景始终不透明） */
function shadeAt(x, y, contentFrac) {
  // 1) 深蓝背景渐变 + 中央柔和光晕
  const diag = (x + y) / 2;
  let r = mix(20, 11, diag);
  let g = mix(33, 18, diag);
  let b = mix(56, 32, diag);
  const glowD = Math.hypot(x - 0.5, y - 0.45);
  const glow = Math.max(0, 1 - glowD / 0.62);
  const glowAmt = 0.28 * glow * glow;
  r = mix(r, 59, glowAmt);
  g = mix(g, 130, glowAmt);
  b = mix(b, 246, glowAmt);

  // 2) 中央蓝色方块（带顶部高光与内描边）
  const half = contentFrac / 2;
  const tileSd = sdRoundRect(x, y, 0.5, 0.5, half, half, half * 0.4);
  if (tileSd <= 0) {
    const t = clamp01((x + y - (1 - contentFrac)) / (2 * contentFrac));
    let tr = mix(96, 29, t);
    let tg = mix(165, 78, t);
    let tb = mix(250, 216, t);

    const topY = 0.5 - half;
    const hi = clamp01(1 - (y - topY) / (half * 0.85)) * 0.22;
    tr = mix(tr, 255, hi);
    tg = mix(tg, 255, hi);
    tb = mix(tb, 255, hi);

    const strokeWidth = contentFrac * 0.035;
    const edge = clamp01(1 + tileSd / strokeWidth);
    if (edge > 0) {
      const ea = edge * 0.28;
      tr = mix(tr, 255, ea);
      tg = mix(tg, 255, ea);
      tb = mix(tb, 255, ea);
    }
    r = tr;
    g = tg;
    b = tb;
  }

  // 3) 白色水雷徽标（圆球 + 8 根短刺）
  const R = contentFrac * 0.135;
  const spikeInner = R * 0.62;
  const spikeOuter = R * 1.78;
  const spikeHalf = R * 0.32;
  let emblem = sdCircle(x, y, 0.5, 0.5, R) <= 0;
  if (!emblem) {
    for (let k = 0; k < 8; k++) {
      const angle = (Math.PI / 4) * k;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const dist = distanceToSegment(
        x,
        y,
        0.5 + dx * spikeInner,
        0.5 + dy * spikeInner,
        0.5 + dx * spikeOuter,
        0.5 + dy * spikeOuter
      );
      if (dist <= spikeHalf) {
        emblem = true;
        break;
      }
    }
  }
  if (emblem) {
    const shade = clamp01((x + y - 1) * 0.9 + 0.35) * 0.22;
    r = mix(255, 199, shade);
    g = mix(255, 212, shade);
    b = mix(255, 226, shade);
    const onBall = sdCircle(x, y, 0.5, 0.5, R) <= 0;
    const highlight = sdCircle(x, y, 0.5 - R * 0.3, 0.5 - R * 0.3, R * 0.3) <= 0;
    if (onBall && highlight) {
      r = mix(r, 219, 0.65);
      g = mix(g, 234, 0.65);
      b = mix(b, 254, 0.65);
    }
  }
  return [r, g, b];
}

/** 4x4 超采样抗锯齿，输出 RGBA 像素缓冲 */
function renderIcon(size, contentFrac) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = 4;
  const inv = 1 / (samples * samples);
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const x = (px + (sx + 0.5) / samples) / size;
          const y = (py + (sy + 0.5) / samples) / size;
          const [sr, sg, sb] = shadeAt(x, y, contentFrac);
          r += sr;
          g += sg;
          b += sb;
        }
      }
      const offset = (py * size + px) * 4;
      rgba[offset] = Math.round(r * inv);
      rgba[offset + 1] = Math.round(g * inv);
      rgba[offset + 2] = Math.round(b * inv);
      rgba[offset + 3] = 255;
    }
  }
  return rgba;
}

/* ---------- 生成 ---------- */
const targets = [
  { file: 'icon-192.png', size: 192, contentFrac: 0.64 },
  { file: 'icon-512.png', size: 512, contentFrac: 0.64 },
  { file: 'icon-maskable-512.png', size: 512, contentFrac: 0.5 }, // 内容收进安全区
  { file: 'apple-touch-icon.png', size: 180, contentFrac: 0.64 },
];

mkdirSync(outDir, { recursive: true });
for (const { file, size, contentFrac } of targets) {
  const png = encodePng(size, size, renderIcon(size, contentFrac));
  const outPath = path.join(outDir, file);
  writeFileSync(outPath, png);
  console.log(`已生成 ${path.relative(projectRoot, outPath)} (${size}x${size}, ${png.length} 字节)`);
}
