'use strict';

const assert = require('node:assert/strict');
const engine = require('../engine.js');

const results = [];
function test(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
    console.log(`[PASS] ${name}`);
  } catch (err) {
    results.push({ name, ok: false, err });
    console.error(`[FAIL] ${name}: ${err.message}`);
  }
}

function makeSyntheticImage(w, h, fillFn) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const [r, g, b] = fillFn(x, y, w, h);
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = 255;
    }
  }
  return { data, width: w, height: h };
}

function makeMinimalPngDataUrl() {
  // Valid 1x1 transparent PNG
  const b64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  return `data:image/png;base64,${b64}`;
}

// 1. cloneParams deep-copy independence (TypedArrays, curves, transform, strokes)
test('cloneParams deep copy independence', () => {
  const p = engine.createDefaultParams();
  p.smooth = 42;
  p.bgBlur = 35;
  p.contour = 28;
  p.eyebrowTint = 20;
  p.curves.rgb = [[0, 0], [128, 160], [255, 255]];
  p.transform = { rotate90: 1, angle: 3.5, flipH: true, flipV: false, crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } };
  p.warpGrid.du[10] = 0.05;
  p.warpGrid.dirty = true;
  p.healStrokes.push({ type: 'heal', u: 0.5, v: 0.5, r: 0.03, strength: 0.9 });
  p.brightStrokes.push({ u: 0.4, v: 0.4, r: 0.03, strength: 0.6 });
  p.localStrokes.push({ type: 'smooth', u: 0.45, v: 0.45, r: 0.04, strength: 0.7 });

  const c = engine.cloneParams(p);
  assert.notEqual(c.warpGrid.du, p.warpGrid.du);
  assert.notEqual(c.curves.rgb, p.curves.rgb);
  assert.notEqual(c.curves.rgb[1], p.curves.rgb[1]);
  assert.notEqual(c.transform, p.transform);
  assert.notEqual(c.transform.crop, p.transform.crop);
  assert.notEqual(c.healStrokes[0], p.healStrokes[0]);
  assert.notEqual(c.brightStrokes[0], p.brightStrokes[0]);
  assert.notEqual(c.localStrokes[0], p.localStrokes[0]);

  c.warpGrid.du[10] = -0.2;
  c.curves.rgb[1][1] = 80;
  c.transform.crop.w = 0.5;
  c.localStrokes[0].strength = 0.1;

  assert.equal(p.warpGrid.du[10], Math.fround(0.05));
  assert.equal(p.curves.rgb[1][1], 160);
  assert.equal(p.transform.crop.w, 0.8);
  assert.equal(p.localStrokes[0].strength, 0.7);
  assert.equal(engine.isDefaultParams(p), false);
  assert.equal(engine.isDefaultParams(engine.createDefaultParams()), true);
});

// 2. buildCurveLut monotonicity and endpoint/midpoint accuracy
test('buildCurveLut monotonicity and accuracy', () => {
  const idLut = engine.buildCurveLut([[0, 0], [255, 255]]);
  assert.equal(idLut.length, 256);
  assert.equal(idLut[0], 0);
  assert.equal(idLut[128], 128);
  assert.equal(idLut[255], 255);

  const sCurve = [[0, 0], [64, 42], [128, 128], [192, 214], [255, 255]];
  const lut = engine.buildCurveLut(sCurve);
  assert.equal(lut[0], 0);
  assert.equal(lut[64], 42);
  assert.equal(lut[128], 128);
  assert.equal(lut[192], 214);
  assert.equal(lut[255], 255);
  for (let i = 1; i < 256; i++) {
    assert.ok(lut[i] >= lut[i - 1], `non-monotone at ${i}: ${lut[i - 1]} -> ${lut[i]}`);
  }
});

// 3. applyLiquifyStroke (all 4 operators) + buildCombinedWarpGrid orthogonality
test('applyLiquifyStroke all 4 operators and buildCombinedWarpGrid', () => {
  const wg = engine.createEmptyWarpGrid();
  engine.applyLiquifyStroke(wg, 'push', 0.4, 0.4, 0.5, 0.45, 0.08, 0.8);
  assert.equal(wg.dirty, true);
  let nonZeroPush = 0;
  for (let i = 0; i < wg.du.length; i++) if (Math.abs(wg.du[i]) > 1e-6) nonZeroPush++;
  assert.ok(nonZeroPush > 0);

  engine.applyLiquifyStroke(wg, 'bloat', 0.25, 0.25, 0.25, 0.25, 0.08, 0.8);
  engine.applyLiquifyStroke(wg, 'pinch', 0.75, 0.75, 0.75, 0.75, 0.08, 0.8);
  const beforeRecon = wg.du[Math.floor(0.4 * 127) * 128 + Math.floor(0.4 * 127)];
  engine.applyLiquifyStroke(wg, 'reconstruct', 0.4, 0.4, 0.4, 0.4, 0.12, 1.0);
  const afterRecon = wg.du[Math.floor(0.4 * 127) * 128 + Math.floor(0.4 * 127)];
  assert.ok(Math.abs(afterRecon) < Math.abs(beforeRecon));

  const params = engine.createDefaultParams();
  params.warpGrid = engine.cloneWarpGrid(wg);
  params.faceSlim = 50;
  params.eyeScale = 40;
  const combined = engine.buildCombinedWarpGrid(params, params.landmarks);
  assert.equal(combined.dirty, true);
  assert.notEqual(combined.du, params.warpGrid.du);
  // Original freehand grid must remain untouched
  assert.equal(params.warpGrid.du[Math.floor(0.4 * 127) * 128 + Math.floor(0.4 * 127)], afterRecon);
});

// 4. warpImageBilinear actual pixel shifting
test('warpImageBilinear shifts pixels', () => {
  const img = makeSyntheticImage(64, 64, (x) => (x < 32 ? [255, 0, 0] : [0, 0, 255]));
  const wg = engine.createEmptyWarpGrid();
  for (let i = 0; i < wg.du.length; i++) wg.du[i] = 0.25; // sample shifted right -> pull blue left
  wg.dirty = true;
  const out = engine.warpImageBilinear(img.data, img.width, img.height, wg);
  // Pixel at x=24 was red (255,0,0), after sampling x=24+16=40 it should be blue (0,0,255)
  const idx = (32 * 64 + 24) * 4;
  assert.ok(out[idx + 2] > 200 && out[idx] < 50);
});

// 5. applyHealAndBrightStrokes (heal, clone, bgClean, brighten)
test('applyHealAndBrightStrokes heal/clone/bgClean/brighten', () => {
  const img = makeSyntheticImage(64, 64, (x, y) => {
    // Dark blemish at center
    if (Math.hypot(x - 32, y - 32) < 4) return [20, 20, 20];
    // Dark blemish for bgClean at (18, 18)
    if (Math.hypot(x - 18, y - 18) < 5) return [15, 15, 15];
    return [180, 150, 130];
  });
  const origCenterLum = img.data[(32 * 64 + 32) * 4];
  const origCleanLum = img.data[(18 * 64 + 18) * 4];
  const origBrightLum = img.data[(48 * 64 + 48) * 4];

  const out = engine.applyHealAndBrightStrokes(
    img.data, 64, 64,
    [
      { type: 'heal', u: 32 / 64, v: 32 / 64, r: 0.1, strength: 1.0 },
      { type: 'bgClean', u: 18 / 64, v: 18 / 64, r: 0.11, strength: 1.0 },
      { type: 'clone', u: 48 / 64, v: 18 / 64, srcU: 32 / 64, srcV: 56 / 64, r: 0.08, strength: 1.0 },
    ],
    [{ u: 48 / 64, v: 48 / 64, r: 0.1, strength: 0.9 }]
  );
  assert.ok(out[(32 * 64 + 32) * 4] > origCenterLum + 80);
  assert.ok(out[(18 * 64 + 18) * 4] > origCleanLum + 80);
  assert.ok(out[(48 * 64 + 48) * 4] > origBrightLum + 5);
});

// 6. encodeShareCode / decodeShareCode roundtrip including new sliders
test('encodeShareCode / decodeShareCode roundtrip with new sliders', () => {
  const p = engine.createDefaultParams();
  p.smooth = 60;
  p.bgBlur = 45;
  p.contour = 33;
  p.eyebrowTint = 22;
  p.temp = -12;
  p.hsl.orange = { h: -5, s: 18, l: 6 };

  const code = engine.encodeShareCode('测试配方', p);
  assert.ok(code.startsWith('PXCK1:'));
  const decoded = engine.decodeShareCode(`分享口令 ${code} 结束`);
  assert.equal(decoded.name, '测试配方');
  assert.equal(decoded.patch.smooth, 60);
  assert.equal(decoded.patch.bgBlur, 45);
  assert.equal(decoded.patch.contour, 33);
  assert.equal(decoded.patch.eyebrowTint, 22);
  assert.equal(decoded.patch.temp, -12);
  assert.deepEqual(decoded.patch.hsl.orange, { h: -5, s: 18, l: 6 });
});

// 7. parseCubeLUT / parseXmpPreset / parseJsonPreset
test('parseCubeLUT / parseXmpPreset / parseJsonPreset', () => {
  const cubeText = [
    'TITLE "MiniTest"',
    'LUT_3D_SIZE 2',
    '0 0 0', '1 0 0', '0 1 0', '1 1 0',
    '0 0 1', '1 0 1', '0 1 1', '1 1 1',
  ].join('\n');
  const lut = engine.parseCubeLUT(cubeText);
  assert.equal(lut.title, 'MiniTest');
  assert.equal(lut.size, 2);
  assert.equal(lut.data.length, 24);

  const xmpText = '<rdf:Description crs:Exposure2012="0.5" crs:Contrast2012="15" crs:Vibrance="20" crs:HueAdjustmentOrange="-8"/>';
  const xmp = engine.parseXmpPreset(xmpText, 'TestXMP');
  assert.equal(xmp.patch.exposure, 18);
  assert.equal(xmp.patch.contrast, 15);
  assert.equal(xmp.patch.vibrance, 20);
  assert.equal(xmp.patch.hsl.orange.h, -8);

  const json = engine.parseJsonPreset(JSON.stringify({ name: 'JP', params: { smooth: 55, bgBlur: 40, contour: 25, eyebrowTint: 15 } }));
  assert.equal(json.patch.smooth, 55);
  assert.equal(json.patch.bgBlur, 40);
  assert.equal(json.patch.contour, 25);
  assert.equal(json.patch.eyebrowTint, 15);
});

// 8. HaldCLUT extractLutFromClutImage & exportCubeLutText (pure data mock, no DOM)
test('extractLutFromClutImage and exportCubeLutText', () => {
  const lutSize = 4;
  const grid = Math.round(Math.sqrt(lutSize * lutSize * lutSize)); // 8
  const tile = 4;
  const dim = grid * tile; // 32
  const data = new Uint8ClampedArray(dim * dim * 4);
  let idx = 0;
  for (let b = 0; b < lutSize; b++) {
    for (let g = 0; g < lutSize; g++) {
      for (let r = 0; r < lutSize; r++) {
        const tx = idx % grid;
        const ty = Math.floor(idx / grid);
        const cr = Math.round((r / (lutSize - 1)) * 255);
        const cg = Math.round((g / (lutSize - 1)) * 255);
        const cb = Math.round((b / (lutSize - 1)) * 255);
        for (let py = 0; py < tile; py++) {
          for (let px = 0; px < tile; px++) {
            const p = ((ty * tile + py) * dim + (tx * tile + px)) * 4;
            data[p] = cr;
            data[p + 1] = cg;
            data[p + 2] = cb;
            data[p + 3] = 255;
          }
        }
        idx++;
      }
    }
  }
  const lut = engine.extractLutFromClutImage({ data, width: dim, height: dim }, 'UnitCLUT', lutSize);
  assert.equal(lut.size, 4);
  assert.equal(lut.data.length, 4 * 4 * 4 * 3);
  const cubeText = engine.exportCubeLutText(lut);
  const reparsed = engine.parseCubeLUT(cubeText);
  assert.equal(reparsed.size, 4);
  assert.equal(reparsed.title, 'UnitCLUT');
});

// 9. PNG tEXt chunk embedPngRecipe / extractPngRecipe roundtrip with CRC32 check
test('PNG tEXt embedPngRecipe / extractPngRecipe roundtrip with CRC32', () => {
  const srcUrl = makeMinimalPngDataUrl();
  const params = engine.createDefaultParams();
  params.smooth = 70;
  params.bgBlur = 50;
  const code = engine.encodeShareCode('PNG配方', params);
  const outUrl = engine.embedPngRecipe(srcUrl, code, 'PixCakePreset');
  assert.ok(outUrl.startsWith('data:image/png;base64,'));
  const bytes = Uint8Array.from(Buffer.from(outUrl.slice('data:image/png;base64,'.length), 'base64'));

  // Verify CRC32 of every chunk in output PNG
  let off = 8;
  let foundChunk = false;
  while (off + 8 <= bytes.length) {
    const len = ((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0;
    const type = String.fromCharCode(bytes[off + 4], bytes[off + 5], bytes[off + 6], bytes[off + 7]);
    const storedCrc = ((bytes[off + 8 + len] << 24) | (bytes[off + 9 + len] << 16) | (bytes[off + 10 + len] << 8) | bytes[off + 11 + len]) >>> 0;
    const computedCrc = engine.crc32(bytes.subarray(off + 4, off + 8 + len));
    assert.equal(storedCrc, computedCrc, `CRC32 mismatch on chunk ${type}`);
    if (type === 'tEXt') foundChunk = true;
    off += 12 + len;
  }
  assert.equal(foundChunk, true);

  const extracted = engine.extractPngRecipe(bytes.buffer, 'PixCakePreset');
  assert.equal(extracted, code);
  const decoded = engine.decodeShareCode(extracted);
  assert.equal(decoded.patch.smooth, 70);
  assert.equal(decoded.patch.bgBlur, 50);
});

// 10. analyzeReferenceImage sanity bounds
test('analyzeReferenceImage sanity bounds', () => {
  const dark = makeSyntheticImage(32, 32, () => [40, 45, 60]);
  const brightWarm = makeSyntheticImage(32, 32, () => [200, 175, 135]);
  const patch = engine.analyzeReferenceImage(brightWarm, dark);
  assert.ok(patch.exposure > 0 && patch.exposure <= 80);
  assert.ok(patch.temp > 0 && patch.temp <= 80);
  assert.ok(Math.abs(patch.contrast) <= 70);
  assert.ok(Math.abs(patch.saturation) <= 80);
});

// 11. processImage smoke test with curves + bgBlur + contour + eyebrowTint + localStrokes
test('processImage full pipeline with P1 features', () => {
  const img = makeSyntheticImage(64, 64, (x, y) => {
    const isFace = Math.hypot(x - 32, y - 26) < 16;
    return isFace ? [220, 175, 145] : [45, 58, 78];
  });
  const params = engine.createDefaultParams();
  params.curves.rgb = [[0, 0], [128, 148], [255, 255]];
  params.bgBlur = 60;
  params.contour = 40;
  params.eyebrowTint = 35;
  params.localStrokes = [
    { type: 'smooth', u: 0.5, v: 0.4, r: 0.08, strength: 0.8 },
    { type: 'blur', u: 0.15, v: 0.15, r: 0.12, strength: 0.9 },
  ];
  const res = engine.processImage(img, params);
  assert.equal(res.imageData.width, 64);
  assert.equal(res.imageData.height, 64);
  assert.equal(res.imageData.data.length, 64 * 64 * 4);
});

const failed = results.filter((r) => !r.ok);
console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
if (failed.length > 0) {
  process.exit(1);
}
