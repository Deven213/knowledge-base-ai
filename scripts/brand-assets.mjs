// Builds the Kedonix brand assets from the official logo (brand/kedonix-logo-blue.png: white "Kedonix" wordmark
// on a blue gradient, 1109 × 887). Nothing is redrawn: every output reuses the logo's own pixels.
//   public/brand/kedonix-logo.webp            the full logo as supplied, web-optimised
//   public/brand/kedonix-wordmark-white.png   the wordmark alone, white on transparent (for dark/blue surfaces)
//   public/brand/kedonix-wordmark-ink.png     the same wordmark in the logo's deep blue (for light surfaces)
//   public/brand/kedonix-mark.png             the "K" of the wordmark on the brand blue, 256 px (compact logo)
//   src/app/favicon.ico                       the same mark, 16/32/48 px
//   src/app/icon.png / src/app/apple-icon.png the same mark, 512 px / 180 px
// Run: node scripts/brand-assets.mjs
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { writeFileSync } from "node:fs";

const SRC = "brand/kedonix-logo-blue.png";
const INK = [2, 62, 158]; // the deepest blue of the logo's own gradient (bottom edge)
const BLUE_TOP = "#1685fb"; // the logo's gradient, brightest (top centre) …
const BLUE_BOTTOM = "#034ab0"; // … to darkest

const img = await loadImage(SRC);
const W = img.width, H = img.height;
const src = createCanvas(W, H).getContext("2d");
src.drawImage(img, 0, 0);
const px = src.getImageData(0, 0, W, H).data;

// 1. The gradient behind the letters: fit a cubic surface to the red channel of pixels that are clearly background,
//    so the anti-aliased letter edges can be separated from it exactly.
const terms = (x, y) => { const u = x / W, v = y / H; return [1, u, v, u * u, u * v, v * v, u * u * u, u * u * v, u * v * v, v * v * v]; };
const N = 10, A = Array.from({ length: N }, () => new Float64Array(N)), b = new Float64Array(N);
for (let y = 0; y < H; y += 3)
  for (let x = 0; x < W; x += 3) {
    const r = px[(y * W + x) * 4];
    if (r > 40) continue; // letters and their edges
    const t = terms(x, y);
    for (let i = 0; i < N; i++) { b[i] += t[i] * r; for (let j = 0; j < N; j++) A[i][j] += t[i] * t[j]; }
  }
for (let i = 0; i < N; i++) { // Gaussian elimination
  let p = i; for (let k = i + 1; k < N; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
  [A[i], A[p]] = [A[p], A[i]]; [b[i], b[p]] = [b[p], b[i]];
  for (let k = i + 1; k < N; k++) { const f = A[k][i] / A[i][i]; for (let j = i; j < N; j++) A[k][j] -= f * A[i][j]; b[k] -= f * b[i]; }
}
const coef = new Float64Array(N);
for (let i = N - 1; i >= 0; i--) { let s = b[i]; for (let j = i + 1; j < N; j++) s -= A[i][j] * coef[j]; coef[i] = s / A[i][i]; }
const bgRed = (x, y) => terms(x, y).reduce((s, t, i) => s + t * coef[i], 0);

// 2. Coverage of the white letters per pixel (0..1) = how far the pixel moved from the background towards white.
const alpha = new Float32Array(W * H);
for (let y = 0; y < H; y++)
  for (let x = 0; x < W; x++) {
    const bg = bgRed(x, y);
    let a = (px[(y * W + x) * 4] - bg) / (255 - bg);
    a = a < 0.04 ? 0 : a > 0.97 ? 1 : a;
    alpha[y * W + x] = a;
  }
let x0 = W, y0 = H, x1 = 0, y1 = 0;
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (alpha[y * W + x] > 0) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }

/** an RGBA canvas of the region, in one colour, using the letters' coverage as alpha */
const paint = (rx, ry, rw, rh, [r, g, bl], keep = () => true) => {
  const c = createCanvas(rw, rh), ctx = c.getContext("2d"), out = ctx.createImageData(rw, rh);
  for (let y = 0; y < rh; y++)
    for (let x = 0; x < rw; x++) {
      const i = (y + ry) * W + (x + rx), o = (y * rw + x) * 4;
      out.data[o] = r; out.data[o + 1] = g; out.data[o + 2] = bl;
      out.data[o + 3] = keep(i) ? Math.round(alpha[i] * 255) : 0;
    }
  ctx.putImageData(out, 0, 0);
  return c;
};

// 3. Wordmarks: the letters' bounding box plus a 2 px margin, native size (no scaling, no cropping of letters)
const PAD = 2, wx = x0 - PAD, wy = y0 - PAD, ww = x1 - x0 + 1 + 2 * PAD, wh = y1 - y0 + 1 + 2 * PAD;
writeFileSync("public/brand/kedonix-wordmark-white.png", paint(wx, wy, ww, wh, [255, 255, 255]).toBuffer("image/png"));
writeFileSync("public/brand/kedonix-wordmark-ink.png", paint(wx, wy, ww, wh, INK).toBuffer("image/png"));
console.log(`wordmark ${ww} × ${wh}`);

// 4. The full logo, as supplied, as WebP
const full = createCanvas(W, H); full.getContext("2d").drawImage(img, 0, 0);
writeFileSync("public/brand/kedonix-logo.webp", full.toBuffer("image/webp", 90));

// 5. The "K": the connected shape (coverage > 50 %) that holds the leftmost letter column, plus its soft edge
const seed = (() => { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (alpha[y * W + x] > 0.5) return y * W + x; })();
const inK = new Uint8Array(W * H), stack = [seed];
inK[stack[0]] = 1;
let kx1 = 0, ky0 = H, ky1 = 0;
while (stack.length) {
  const i = stack.pop(), x = i % W, y = (i - x) / W;
  kx1 = Math.max(kx1, x); ky0 = Math.min(ky0, y); ky1 = Math.max(ky1, y);
  for (const j of [i - 1, i + 1, i - W, i + W]) if (j >= 0 && j < W * H && !inK[j] && alpha[j] > 0.5) { inK[j] = 1; stack.push(j); }
}
const nearK = (i) => inK[i] || inK[i - 1] || inK[i + 1] || inK[i - W] || inK[i + W] || inK[i - W - 1] || inK[i - W + 1] || inK[i + W - 1] || inK[i + W + 1];
const K = paint(x0 - 1, ky0 - 1, kx1 - x0 + 3, ky1 - ky0 + 3, [255, 255, 255], nearK);
if (K.width > (x1 - x0) / 4) throw new Error(`the K was not isolated (${K.width} px wide)`);
console.log(`K ${K.width} × ${K.height}`);

/** the white K centred on the logo's blue gradient; `round` gives the tile rounded corners */
const mark = (size, fill, round) => {
  const c = createCanvas(size, size), ctx = c.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, BLUE_TOP); g.addColorStop(1, BLUE_BOTTOM);
  ctx.fillStyle = g;
  ctx.beginPath();
  if (round) ctx.roundRect(0, 0, size, size, size * 0.22); else ctx.rect(0, 0, size, size);
  ctx.fill();
  const h = size * fill, w = (K.width / K.height) * h;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(K, (size - w) / 2, (size - h) / 2, w, h);
  return c.toBuffer("image/png");
};
writeFileSync("public/brand/kedonix-mark.png", mark(256, 0.58, true));
writeFileSync("src/app/icon.png", mark(512, 0.58, true));
writeFileSync("src/app/apple-icon.png", mark(180, 0.52, false)); // iOS rounds the corners itself

// favicon.ico: PNG-encoded 16, 32 and 48 px images (the K a little larger, so it reads at 16 px)
const sizes = [16, 32, 48], pngs = sizes.map((s) => mark(s, 0.7, true));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((s, n) => {
  const e = 6 + 16 * n;
  header.writeUInt8(s, e); header.writeUInt8(s, e + 1); header.writeUInt16LE(1, e + 4); header.writeUInt16LE(32, e + 6);
  header.writeUInt32LE(pngs[n].length, e + 8); header.writeUInt32LE(offset, e + 12);
  offset += pngs[n].length;
});
writeFileSync("src/app/favicon.ico", Buffer.concat([header, ...pngs]));
