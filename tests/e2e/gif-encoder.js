'use strict';
// =====================================================================
// gif-encoder.js - a small GIF89a writer, in plain Node.
//
// The scene's loop needs an animated gif for the docs. ffmpeg does
// that job when it is installed, but it is not installed everywhere -
// and a doc picture that can only be rebuilt on one machine is a doc
// picture that goes stale. So: this reads the captured PNG frames
// (zlib is in Node) and writes the gif itself.
//
// It is not fast and it is not clever: one global palette (median cut
// over every frame), a 5-bit colour grid to snap pixels to it, an
// ordered dither so the gradients do not band, and plain LZW.
//
// Each frame is drawn over the one before: the pixels that did not
// change are left transparent and the frame is not disposed, so what
// was drawn there stays. Without that, a moving scene carries the
// whole picture again in every frame - and the gif is three times
// bigger for nothing.
// =====================================================================

const zlib = require('node:zlib');

// --- PNG -------------------------------------------------------------

// A PNG, as the browser wrote it: 8 bits per channel, no interlacing.
function decodePng(buf) {
  if (buf.readUInt32BE(0) !== 0x89504e47) throw new Error('not a png');
  let width = 0, height = 0, colorType = 0;
  const idat = [];
  let pos = 8;
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('ascii', pos + 4, pos + 8);
    const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      if (data[8] !== 8) throw new Error('only 8 bits per channel');
      if (data[12] !== 0) throw new Error('interlaced png');
      colorType = data[9];
    } else if (type === 'IDAT') {
      idat.push(data);
    } else if (type === 'IEND') {
      break;
    }
    pos += 12 + len;
  }
  if (colorType !== 2 && colorType !== 6) {
    throw new Error('only rgb and rgba pngs (got type ' + colorType + ')');
  }
  const channels = colorType === 6 ? 4 : 3;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const out = Buffer.alloc(width * height * 4);
  const line = Buffer.alloc(stride);
  let prev = Buffer.alloc(stride);
  let p = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[p++];
    raw.copy(line, 0, p, p + stride);
    p += stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? line[i - channels] : 0;
      const b = prev[i];
      const c = i >= channels ? prev[i - channels] : 0;
      let v = line[i];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
        v += (pa <= pb && pa <= pc) ? a : (pb <= pc ? b : c);
      }
      line[i] = v & 0xff;
    }
    for (let x = 0; x < width; x++) {
      const s = x * channels, d = (y * width + x) * 4;
      out[d] = line[s];
      out[d + 1] = line[s + 1];
      out[d + 2] = line[s + 2];
      out[d + 3] = channels === 4 ? line[s + 3] : 255;
    }
    prev = Buffer.from(line);
  }
  return { width, height, data: out };
}

// --- the palette -----------------------------------------------------

// Median cut: split the colours in boxes, along their widest channel,
// until there are as many boxes as we want colours.
function medianCut(samples, maxColors) {
  let boxes = [boxOf(samples)];
  while (boxes.length < maxColors) {
    let best = -1, bestRange = -1, bestChannel = 0;
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.pixels.length < 2) continue;
      for (let c = 0; c < 3; c++) {
        const range = b.max[c] - b.min[c];
        if (range > bestRange) { bestRange = range; best = i; bestChannel = c; }
      }
    }
    if (best < 0 || bestRange <= 0) break;
    const box = boxes[best];
    const sorted = box.pixels.slice().sort((a, b) => a[bestChannel] - b[bestChannel]);
    const mid = sorted.length >> 1;
    boxes.splice(best, 1, boxOf(sorted.slice(0, mid)), boxOf(sorted.slice(mid)));
  }
  const palette = [];
  for (const b of boxes) {
    let r = 0, g = 0, bl = 0;
    for (const p of b.pixels) { r += p[0]; g += p[1]; bl += p[2]; }
    const n = Math.max(1, b.pixels.length);
    palette.push([Math.round(r / n), Math.round(g / n), Math.round(bl / n)]);
  }
  return palette;

  function boxOf(pixels) {
    const min = [255, 255, 255], max = [0, 0, 0];
    for (const p of pixels) {
      for (let c = 0; c < 3; c++) {
        if (p[c] < min[c]) min[c] = p[c];
        if (p[c] > max[c]) max[c] = p[c];
      }
    }
    return { pixels, min, max };
  }
}

// A 5-bit-per-channel grid of the palette's nearest colour: one lookup
// per pixel, and the same colour always lands on the same entry.
function paletteGrid(palette) {
  const grid = new Uint8Array(32 * 32 * 32);
  for (let r = 0; r < 32; r++) {
    for (let g = 0; g < 32; g++) {
      for (let b = 0; b < 32; b++) {
        const cr = (r << 3) | 4, cg = (g << 3) | 4, cb = (b << 3) | 4;
        let best = 0, bestD = Infinity;
        for (let i = 0; i < palette.length; i++) {
          const p = palette[i];
          const dr = p[0] - cr, dg = p[1] - cg, db = p[2] - cb;
          const d = dr * dr + dg * dg + db * db;
          if (d < bestD) { bestD = d; best = i; }
        }
        grid[(r << 10) | (g << 5) | b] = best;
      }
    }
  }
  return grid;
}

// The Bayer matrix, 4x4: the ordered dither. A sky is a smooth
// gradient, and a palette turns it into steps; the dither puts a
// little noise back between the steps, and the steps disappear.
const BAYER = [
  [0, 8, 2, 10],
  [12, 4, 14, 6],
  [3, 11, 1, 9],
  [15, 7, 13, 5]
];
const DITHER_SPREAD = 14;  // in 8-bit levels

function indicesFor(frame, grid, dither) {
  const w = frame.width, h = frame.height;
  const out = new Uint8Array(w * h);
  for (let y = 0, i = 0, p = 0; y < h; y++) {
    for (let x = 0; x < w; x++, i++, p += 4) {
      let r = frame.data[p], g = frame.data[p + 1], b = frame.data[p + 2];
      if (dither) {
        const d = (BAYER[y & 3][x & 3] / 16 - 0.5) * DITHER_SPREAD;
        r = Math.max(0, Math.min(255, r + d));
        g = Math.max(0, Math.min(255, g + d));
        b = Math.max(0, Math.min(255, b + d));
      }
      const key = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      out[i] = grid[key];
    }
  }
  return out;
}

// --- LZW -------------------------------------------------------------

function lzwEncode(minCodeSize, indices) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  const out = [];
  let bitBuffer = 0, bitCount = 0, codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;
  let dict = new Map();

  function emit(code) {
    bitBuffer |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      out.push(bitBuffer & 0xff);
      bitBuffer >>= 8;
      bitCount -= 8;
    }
  }
  function reset() {
    dict = new Map();
    nextCode = eoiCode + 1;
    codeSize = minCodeSize + 1;
  }

  emit(clearCode);
  let prefix = indices[0];
  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = prefix * 256 + k;
    const found = dict.get(key);
    if (found !== undefined) { prefix = found; continue; }
    emit(prefix);
    if (nextCode < 4096) {
      dict.set(key, nextCode++);
      // The code size grows one code after the table reaches it: the
      // decoder learns an entry one code later than the encoder
      // creates it, so the encoder has to wait one more code before
      // widening. (Get this wrong by one and the whole stream
      // desynchronises: the picture turns to noise.)
      if (nextCode > (1 << codeSize) && codeSize < 12) codeSize++;
    } else {
      emit(clearCode);
      reset();
    }
    prefix = k;
  }
  emit(prefix);
  emit(eoiCode);
  if (bitCount > 0) out.push(bitBuffer & 0xff);
  return Buffer.from(out);
}

// --- the file --------------------------------------------------------

function writeGif(frames, opts) {
  const delay = opts.delayCs !== undefined ? opts.delayCs : 13;
  const maxColors = opts.maxColors || 256;
  const width = frames[0].width, height = frames[0].height;

  // The palette, over every frame at once - one table for the whole
  // animation, so the colours do not dance from one frame to the next.
  const samples = [];
  for (const f of frames) {
    for (let i = 0; i < f.data.length; i += 16) {
      samples.push([f.data[i], f.data[i + 1], f.data[i + 2]]);
    }
  }
  // One colour of the table is kept for the transparent pixels (the
  // ones that did not change since the frame before).
  let palette = medianCut(samples, Math.min(255, maxColors));
  while (palette.length < 2) palette.push([0, 0, 0]);
  const grid = paletteGrid(palette);
  const tableSize = 256;
  const transparent = tableSize - 1;
  const gctBits = 7;

  const chunks = [];
  const header = Buffer.from('GIF89a', 'ascii');
  const lsd = Buffer.alloc(7);
  lsd.writeUInt16LE(width, 0);
  lsd.writeUInt16LE(height, 2);
  lsd[4] = 0x80 | ((7 << 4) & 0x70) | gctBits;  // global table, 8 bits, table size
  lsd[5] = 0;
  lsd[6] = 0;
  const gct = Buffer.alloc(tableSize * 3);
  palette.forEach((p, i) => {
    gct[i * 3] = p[0]; gct[i * 3 + 1] = p[1]; gct[i * 3 + 2] = p[2];
  });
  chunks.push(header, lsd, gct);

  // Loop for ever.
  chunks.push(Buffer.from([0x21, 0xff, 0x0b]));
  chunks.push(Buffer.from('NETSCAPE2.0', 'ascii'));
  chunks.push(Buffer.from([0x03, 0x01, 0x00, 0x00, 0x00]));

  // The frames, each one drawn over the one before: the pixels that did
  // not change are left transparent, and the frame is not disposed, so
  // what was drawn there stays. That is what makes a moving scene small
  // - without it, every frame carries the whole picture again.
  let previous = null;
  for (const frame of frames) {
    const indices = indicesFor(frame, grid, opts.dither !== false);
    const isFirst = !previous;
    let pixels = indices;
    if (previous) {
      pixels = new Uint8Array(indices.length);
      for (let i = 0; i < indices.length; i++) {
        pixels[i] = (indices[i] === previous[i]) ? transparent : indices[i];
      }
    }
    previous = indices;

    // The graphic control extension: the delay, the disposal ("do not
    // dispose", so the frame below stays visible), and - after the
    // first frame - the transparent colour.
    const gce = Buffer.alloc(8);
    gce[0] = 0x21; gce[1] = 0xf9; gce[2] = 0x04;
    gce[3] = isFirst ? 0x04 : 0x05;  // 05: disposal 1 + transparency
    gce.writeUInt16LE(delay, 4);
    gce[6] = transparent;
    gce[7] = 0;
    chunks.push(gce);

    const id = Buffer.alloc(10);
    id[0] = 0x2c;
    id.writeUInt16LE(0, 1);
    id.writeUInt16LE(0, 3);
    id.writeUInt16LE(width, 5);
    id.writeUInt16LE(height, 7);
    id[9] = 0;  // no local colour table, not interlaced
    chunks.push(id);

    const minCodeSize = 8;
    chunks.push(Buffer.from([minCodeSize]));
    const data = lzwEncode(minCodeSize, pixels);
    for (let i = 0; i < data.length; i += 255) {
      const slice = data.subarray(i, Math.min(i + 255, data.length));
      chunks.push(Buffer.from([slice.length]));
      chunks.push(Buffer.from(slice));
    }
    chunks.push(Buffer.from([0x00]));
  }
  chunks.push(Buffer.from([0x3b]));
  return Buffer.concat(chunks);
}

module.exports = { decodePng, writeGif, medianCut };
