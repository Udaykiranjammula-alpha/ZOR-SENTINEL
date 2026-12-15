import * as THREE from 'three';

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export interface TextureBundle {
  brushedTitanium: PbrTextureSet;
  darkAnodized: PbrTextureSet;
  machinedAluminum: PbrTextureSet;
  pcbBoard: PbrTextureSet;
  copperHeatpipe: PbrTextureSet;
  wispSprite: THREE.CanvasTexture;
  glowSprite: THREE.CanvasTexture;
  dispose: () => void;
}

const TAU = Math.PI * 2;

function mulberry32(seed: number): () => number {
  let a = seed | 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function getCtx2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('2D canvas context unavailable');
  }
  return ctx;
}

function rgbStr(r: number, g: number, b: number, a = 1): string {
  const cr = clamp(Math.round(r), 0, 255);
  const cg = clamp(Math.round(g), 0, 255);
  const cb = clamp(Math.round(b), 0, 255);
  if (a >= 0.999) {
    return `rgb(${cr},${cg},${cb})`;
  }
  return `rgba(${cr},${cg},${cb},${clamp(a, 0, 1).toFixed(3)})`;
}

/* Fast deterministic stacked value-noise canvas for organic wear & micro-tooth */
function fbmCanvas(
  width: number,
  height: number,
  seed: number,
  octaves = 4,
  baseCells = 4,
  contrast = 1.0,
): HTMLCanvasElement {
  const out = createCanvas(width, height);
  const ctx = getCtx2d(out);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, width, height);

  let cells = baseCells;
  let alpha = 1.0;

  for (let i = 0; i < octaves; i += 1) {
    const cellCanvas = createCanvas(cells, cells);
    const cellCtx = getCtx2d(cellCanvas);
    const img = cellCtx.createImageData(cells, cells);
    const data = img.data;
    const rnd = mulberry32(seed + i * 977);

    for (let k = 0; k < cells * cells; k += 1) {
      const v = clamp(128 + (rnd() - 0.5) * 255 * contrast, 0, 255);
      const idx = k * 4;
      data[idx] = v;
      data[idx + 1] = v;
      data[idx + 2] = v;
      data[idx + 3] = 255;
    }
    cellCtx.putImageData(img, 0, 0);

    ctx.globalAlpha = alpha;
    ctx.globalCompositeOperation = i === 0 ? 'source-over' : 'overlay';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cellCanvas, 0, 0, width, height);

    cells = Math.min(width, cells * 2);
    alpha *= 0.62;
  }

  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  return out;
}

/* Seamless wrapping Sobel tangent-space normal map from height canvas */
function normalFromHeight(heightCanvas: HTMLCanvasElement, strength = 2.2): HTMLCanvasElement {
  const W = heightCanvas.width;
  const H = heightCanvas.height;

  const blurred = createCanvas(W, H);
  const bCtx = getCtx2d(blurred);
  bCtx.filter = 'blur(1.0px)';
  bCtx.drawImage(heightCanvas, 0, 0);
  bCtx.filter = 'none';

  const src = bCtx.getImageData(0, 0, W, H).data;
  const out = createCanvas(W, H);
  const oCtx = getCtx2d(out);
  const img = oCtx.createImageData(W, H);
  const dst = img.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % W) + W) % W;
    const wy = ((y % H) + H) % H;
    return src[(wy * W + wx) * 4]! / 255;
  };

  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const gx = (tr + 2 * r + br - (tl + 2 * l + bl)) * 0.25 * strength;
      const gy = (bl + 2 * b + br - (tl + 2 * t + tr)) * 0.25 * strength;

      const nx = -gx;
      const ny = gy;
      const nz = 1.0;
      const invLen = 1.0 / Math.hypot(nx, ny, nz);

      const idx = (y * W + x) * 4;
      dst[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  oCtx.putImageData(img, 0, 0);
  return out;
}

function toCanvasTexture(
  canvas: HTMLCanvasElement,
  isSRGB: boolean,
  anisotropy: number,
  repeat = true,
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = isSRGB ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

interface MetalFinishSpec {
  seed: number;
  size: number;
  baseColor: [number, number, number];
  baseRoughness: number;
  roughSpread: number;
  streakCount: number;
  scratchCount: number;
  smearCount: number;
  normalStrength: number;
  grainAlpha: number;
  anodizedBeads?: boolean;
}

function buildMetalFinishCanvases(spec: MetalFinishSpec): {
  map: HTMLCanvasElement;
  normal: HTMLCanvasElement;
  roughness: HTMLCanvasElement;
} {
  const { size } = spec;
  const rnd = mulberry32(spec.seed);

  const mapC = createCanvas(size, size);
  const mCtx = getCtx2d(mapC);
  const heightC = createCanvas(size, size);
  const hCtx = getCtx2d(heightC);
  const roughC = createCanvas(size, size);
  const rCtx = getCtx2d(roughC);

  const [br, bg, bb] = spec.baseColor;
  mCtx.fillStyle = rgbStr(br, bg, bb);
  mCtx.fillRect(0, 0, size, size);

  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);

  const rBase = Math.round(clamp(spec.baseRoughness, 0.04, 0.96) * 255);
  rCtx.fillStyle = rgbStr(rBase, rBase, rBase);
  rCtx.fillRect(0, 0, size, size);

  /* Low-frequency machined smears / subtle handling modulation */
  for (let i = 0; i < spec.smearCount; i += 1) {
    const cx = rnd() * size;
    const cy = rnd() * size;
    const rad = size * (0.14 + rnd() * 0.22);
    const delta = (rnd() - 0.45) * spec.roughSpread * 180;
    const rVal = clamp(rBase + delta, 12, 245);

    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const px = cx + ox;
        const py = cy + oy;
        if (px + rad < 0 || px - rad > size || py + rad < 0 || py - rad > size) continue;
        const grad = rCtx.createRadialGradient(px, py, rad * 0.1, px, py, rad);
        grad.addColorStop(0, rgbStr(rVal, rVal, rVal, 0.34));
        grad.addColorStop(1, rgbStr(rVal, rVal, rVal, 0));
        rCtx.fillStyle = grad;
        rCtx.beginPath();
        rCtx.arc(px, py, rad, 0, TAU);
        rCtx.fill();

        const toneShift = (rnd() - 0.5) * 14;
        const mGrad = mCtx.createRadialGradient(px, py, rad * 0.15, px, py, rad);
        mGrad.addColorStop(0, rgbStr(br + toneShift, bg + toneShift, bb + toneShift, 0.12));
        mGrad.addColorStop(1, rgbStr(br, bg, bb, 0));
        mCtx.fillStyle = mGrad;
        mCtx.beginPath();
        mCtx.arc(px, py, rad, 0, TAU);
        mCtx.fill();
      }
    }
  }

  /* Directional brushed hairlines (seamless across X & Y tile seams) */
  for (let i = 0; i < spec.streakCount; i += 1) {
    const x0 = rnd() * size;
    const y0 = rnd() * size;
    const len = size * (0.22 + rnd() * 0.65);
    const lw = 0.45 + rnd() * 1.1;
    const bright = rnd() > 0.48;
    const valDelta = bright ? 12 + rnd() * 20 : -(12 + rnd() * 22);
    const mapAlpha = 0.08 + rnd() * 0.16;
    const hVal = bright ? 155 + rnd() * 55 : 70 + rnd() * 45;
    const hAlpha = 0.14 + rnd() * 0.22;
    const rStreak = clamp(rBase + (bright ? -spec.roughSpread * 95 : spec.roughSpread * 115), 14, 240);

    for (const ox of [-size, 0]) {
      const sx = x0 + ox;
      if (sx + len < 0 || sx > size) continue;

      mCtx.strokeStyle = rgbStr(br + valDelta, bg + valDelta, bb + valDelta, mapAlpha);
      mCtx.lineWidth = lw;
      mCtx.beginPath();
      mCtx.moveTo(sx, y0);
      mCtx.lineTo(sx + len, y0);
      mCtx.stroke();

      hCtx.strokeStyle = rgbStr(hVal, hVal, hVal, hAlpha);
      hCtx.lineWidth = lw;
      hCtx.beginPath();
      hCtx.moveTo(sx, y0);
      hCtx.lineTo(sx + len, y0);
      hCtx.stroke();

      rCtx.strokeStyle = rgbStr(rStreak, rStreak, rStreak, 0.28);
      rCtx.lineWidth = lw * 1.15;
      rCtx.beginPath();
      rCtx.moveTo(sx, y0);
      rCtx.lineTo(sx + len, y0);
      rCtx.stroke();
    }
  }

  /* Optional fine bead-blast micro-pitting for dark anodized aluminum */
  if (spec.anodizedBeads) {
    const beadCount = Math.round(size * 3.5);
    for (let i = 0; i < beadCount; i += 1) {
      const px = rnd() * size;
      const py = rnd() * size;
      const rad = 0.5 + rnd() * 1.1;
      const lit = rnd() > 0.5;
      mCtx.fillStyle = lit ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.08)';
      mCtx.fillRect(px, py, rad, rad);
      hCtx.fillStyle = lit ? 'rgba(220,220,220,0.12)' : 'rgba(40,40,40,0.16)';
      hCtx.fillRect(px, py, rad, rad);
    }
  }

  /* Two angles of crisp micro-scratches that bend specular highlights */
  for (let i = 0; i < spec.scratchCount; i += 1) {
    const px = rnd() * size;
    const py = rnd() * size;
    const len = size * (0.04 + rnd() * 0.14);
    const angleBand = i % 2 === 0 ? 0.24 : -0.34;
    const angle = angleBand + (rnd() - 0.5) * 0.22;
    const dx = Math.cos(angle) * len;
    const dy = Math.sin(angle) * len;

    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        const sx = px + ox;
        const sy = py + oy;
        if (
          Math.max(sx, sx + dx) < 0 ||
          Math.min(sx, sx + dx) > size ||
          Math.max(sy, sy + dy) < 0 ||
          Math.min(sy, sy + dy) > size
        ) {
          continue;
        }
        mCtx.strokeStyle = rgbStr(br + 24, bg + 26, bb + 28, 0.12);
        mCtx.lineWidth = 0.65;
        mCtx.beginPath();
        mCtx.moveTo(sx, sy);
        mCtx.lineTo(sx + dx, sy + dy);
        mCtx.stroke();

        hCtx.strokeStyle = 'rgba(35,35,35,0.28)';
        hCtx.lineWidth = 0.85;
        hCtx.beginPath();
        hCtx.moveTo(sx, sy);
        hCtx.lineTo(sx + dx, sy + dy);
        hCtx.stroke();

        const rScratch = clamp(rBase + spec.roughSpread * 165, 25, 245);
        rCtx.strokeStyle = rgbStr(rScratch, rScratch, rScratch, 0.45);
        rCtx.lineWidth = 0.9;
        rCtx.beginPath();
        rCtx.moveTo(sx, sy);
        rCtx.lineTo(sx + dx, sy + dy);
        rCtx.stroke();
      }
    }
  }

  /* Fine micro-grain tooth on roughness & height so nothing reads CG-clean */
  const tooth = fbmCanvas(size, size, spec.seed + 313, 3, Math.max(32, size >> 3), 1.15);
  rCtx.globalAlpha = spec.grainAlpha;
  rCtx.globalCompositeOperation = 'overlay';
  rCtx.drawImage(tooth, 0, 0);
  rCtx.globalAlpha = 1;
  rCtx.globalCompositeOperation = 'source-over';

  hCtx.globalAlpha = 0.14;
  hCtx.globalCompositeOperation = 'overlay';
  hCtx.drawImage(tooth, 0, 0);
  hCtx.globalAlpha = 1;
  hCtx.globalCompositeOperation = 'source-over';

  return {
    map: mapC,
    normal: normalFromHeight(heightC, spec.normalStrength),
    roughness: roughC,
  };
}

function buildPcbBoardCanvases(): {
  map: HTMLCanvasElement;
  normal: HTMLCanvasElement;
  roughness: HTMLCanvasElement;
} {
  const S = 1024;
  const rnd = mulberry32(4109);

  const mapC = createCanvas(S, S);
  const mCtx = getCtx2d(mapC);
  const heightC = createCanvas(S, S);
  const hCtx = getCtx2d(heightC);
  const roughC = createCanvas(S, S);
  const rCtx = getCtx2d(roughC);

  /* Deep dark solder mask #0a0f18 */
  mCtx.fillStyle = '#0a0f18';
  mCtx.fillRect(0, 0, S, S);
  hCtx.fillStyle = '#707070';
  hCtx.fillRect(0, 0, S, S);
  rCtx.fillStyle = '#9c9c9c'; /* ~0.61 matte solder mask */
  rCtx.fillRect(0, 0, S, S);

  /* Subtle FR4 woven fiberglass crosshatch */
  mCtx.strokeStyle = 'rgba(28, 42, 66, 0.18)';
  mCtx.lineWidth = 1;
  hCtx.strokeStyle = 'rgba(136, 136, 136, 0.18)';
  hCtx.lineWidth = 1;
  for (let p = 0; p < S; p += 16) {
    mCtx.beginPath();
    mCtx.moveTo(p, 0);
    mCtx.lineTo(p, S);
    mCtx.moveTo(0, p);
    mCtx.lineTo(S, p);
    mCtx.stroke();

    hCtx.beginPath();
    hCtx.moveTo(p, 0);
    hCtx.lineTo(p, S);
    hCtx.moveTo(0, p);
    hCtx.lineTo(S, p);
    hCtx.stroke();
  }

  /* Organic solder-mask mottle */
  const mottle = fbmCanvas(512, 512, 709, 4, 6, 0.85);
  mCtx.globalAlpha = 0.16;
  mCtx.globalCompositeOperation = 'overlay';
  mCtx.drawImage(mottle, 0, 0, S, S);
  mCtx.globalAlpha = 1;
  mCtx.globalCompositeOperation = 'source-over';

  rCtx.globalAlpha = 0.18;
  rCtx.globalCompositeOperation = 'overlay';
  rCtx.drawImage(mottle, 0, 0, S, S);
  rCtx.globalAlpha = 1;
  rCtx.globalCompositeOperation = 'source-over';

  /* Ground-plane copper pour zones under solder mask */
  const drawCopperPour = (x: number, y: number, w: number, h: number) => {
    mCtx.fillStyle = '#111a2a';
    mCtx.fillRect(x, y, w, h);
    hCtx.fillStyle = '#828282';
    hCtx.fillRect(x, y, w, h);
    rCtx.fillStyle = '#7e7e7e';
    rCtx.fillRect(x, y, w, h);
  };
  drawCopperPour(44, 44, 390, 390);
  drawCopperPour(590, 44, 390, 390);
  drawCopperPour(44, 590, 390, 390);
  drawCopperPour(590, 590, 390, 390);

  /* Orthogonal + 45-degree differential pair copper traces */
  const drawDiffPair = (pts: Array<[number, number]>, gap = 5.5, width = 2.4, exposed = false) => {
    const traceColor = exposed ? '#9e6b3c' : '#253954';
    const traceRough = exposed ? '#4c4c4c' : '#6c6c6c';
    const traceHeight = '#c8c8c8';

    for (const sign of [-0.5, 0.5]) {
      const offset = sign * gap;
      for (const [ctx, stroke, lw] of [
        [mCtx, traceColor, width] as const,
        [hCtx, traceHeight, width + 0.8] as const,
        [rCtx, traceRough, width] as const,
      ]) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lw;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        for (let i = 0; i < pts.length; i += 1) {
          const [px, py] = pts[i]!;
          const nx = px + offset;
          const ny = py + offset * 0.65;
          if (i === 0) ctx.moveTo(nx, ny);
          else ctx.lineTo(nx, ny);
        }
        ctx.stroke();
      }
    }
  };

  /* PCIe / NVMe / GPU high-speed differential lanes */
  for (let i = 0; i < 8; i += 1) {
    const lane = i * 16;
    drawDiffPair(
      [
        [120 + lane, 920],
        [120 + lane, 680 - lane * 0.5],
        [240 + lane, 560 - lane * 0.5],
        [440, 560 - lane * 0.5],
      ],
      5.0,
      2.2,
      i % 4 === 0,
    );
    drawDiffPair(
      [
        [560, 420 + lane * 0.6],
        [720, 420 + lane * 0.6],
        [810 + lane * 0.45, 330 + lane * 0.15],
        [810 + lane * 0.45, 110],
      ],
      5.0,
      2.2,
      false,
    );
  }

  /* Diagonal bus routing fanout across center quadrants */
  for (let i = 0; i < 10; i += 1) {
    const k = i * 14;
    drawDiffPair(
      [
        [96, 170 + k],
        [260, 170 + k],
        [370 + k * 0.5, 280 + k * 1.5],
        [370 + k * 0.5, 455],
      ],
      4.5,
      1.9,
      false,
    );
    drawDiffPair(
      [
        [590 + k, 890],
        [590 + k, 745],
        [685 + k * 0.65, 650],
        [925, 650 - k * 0.35],
      ],
      4.5,
      1.9,
      i === 2,
    );
  }

  /* Gold via pads with solder-mask clearance + drill hole */
  const drawVia = (vx: number, vy: number, outerR: number, holeR: number) => {
    mCtx.fillStyle = '#070a10';
    mCtx.beginPath();
    mCtx.arc(vx, vy, outerR + 2.2, 0, TAU);
    mCtx.fill();

    mCtx.fillStyle = '#d8a84e';
    mCtx.beginPath();
    mCtx.arc(vx, vy, outerR, 0, TAU);
    mCtx.fill();

    mCtx.fillStyle = '#04060a';
    mCtx.beginPath();
    mCtx.arc(vx, vy, holeR, 0, TAU);
    mCtx.fill();

    hCtx.fillStyle = '#dcdcdc';
    hCtx.beginPath();
    hCtx.arc(vx, vy, outerR, 0, TAU);
    hCtx.fill();
    hCtx.fillStyle = '#202020';
    hCtx.beginPath();
    hCtx.arc(vx, vy, holeR, 0, TAU);
    hCtx.fill();

    rCtx.fillStyle = '#363636'; /* ~0.21 glossy ENIG gold */
    rCtx.beginPath();
    rCtx.arc(vx, vy, outerR, 0, TAU);
    rCtx.fill();
  };

  /* Border stitching vias */
  for (let i = 0; i < 24; i += 1) {
    const pos = 48 + i * 40;
    drawVia(pos, 26, 4.6, 2.0);
    drawVia(pos, S - 26, 4.6, 2.0);
    drawVia(26, pos, 4.6, 2.0);
    drawVia(S - 26, pos, 4.6, 2.0);
  }

  /* Deterministic signal vias & SMD test pads */
  for (let i = 0; i < 92; i += 1) {
    const vx = 72 + rnd() * (S - 144);
    const vy = 72 + rnd() * (S - 144);
    const r = 3.8 + rnd() * 2.4;
    drawVia(vx, vy, r, r * 0.44);
  }

  /* Gold edge-connector fingers along bottom edge */
  for (let i = 0; i < 22; i += 1) {
    const fx = 240 + i * 24;
    mCtx.fillStyle = '#d8a84e';
    mCtx.fillRect(fx, S - 46, 14, 34);
    hCtx.fillStyle = '#e4e4e4';
    hCtx.fillRect(fx, S - 46, 14, 34);
    rCtx.fillStyle = '#343434';
    rCtx.fillRect(fx, S - 46, 14, 34);
  }

  /* Crisp technical silkscreen markings & board labels */
  const drawSilkscreen = (text: string, x: number, y: number, fontSize = 18, align: CanvasTextAlign = 'left') => {
    for (const [ctx, color] of [
      [mCtx, 'rgba(205, 220, 240, 0.54)'] as const,
      [hCtx, 'rgba(220, 220, 220, 0.35)'] as const,
      [rCtx, 'rgba(205, 205, 205, 0.65)'] as const,
    ]) {
      ctx.save();
      ctx.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Consolas, monospace`;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
      ctx.restore();
    }
  };

  /* Component outline silkscreen frames */
  mCtx.strokeStyle = 'rgba(186, 204, 228, 0.34)';
  mCtx.lineWidth = 2;
  mCtx.strokeRect(56, 56, 912, 912);
  mCtx.strokeRect(184, 512, 272, 272);
  mCtx.strokeRect(568, 188, 260, 240);

  drawSilkscreen('ZOR-127.0.0.1', 92, 92, 22);
  drawSilkscreen('PDH · NVML · IOCTL', 92, 124, 15);
  drawSilkscreen('REV 1.1.1', 932, 92, 18, 'right');
  drawSilkscreen('U1 · WIN32 TELEMETRY BUS', 320, 492, 14, 'center');
  drawSilkscreen('U2 · SILICON LITHOGRAPHY', 698, 168, 14, 'center');
  drawSilkscreen('J1 · LOOPBACK VAULT', 512, S - 64, 14, 'center');

  return {
    map: mapC,
    normal: normalFromHeight(heightC, 2.3),
    roughness: roughC,
  };
}

function buildWispSpriteCanvas(): HTMLCanvasElement {
  const S = 128;
  const c = createCanvas(S, S);
  const ctx = getCtx2d(c);
  const grad = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.07, 'rgba(220, 246, 255, 0.94)');
  grad.addColorStop(0.16, 'rgba(140, 214, 252, 0.44)');
  grad.addColorStop(0.34, 'rgba(56, 189, 248, 0.14)');
  grad.addColorStop(0.62, 'rgba(14, 116, 198, 0.036)');
  grad.addColorStop(1.0, 'rgba(10, 84, 160, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);
  return c;
}

function buildGlowSpriteCanvas(): HTMLCanvasElement {
  const S = 128;
  const c = createCanvas(S, S);
  const ctx = getCtx2d(c);
  const grad = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.28, 'rgba(255, 255, 255, 0.36)');
  grad.addColorStop(0.62, 'rgba(255, 255, 255, 0.07)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, S, S);
  return c;
}

export function createTextureBundle(maxAnisotropy: number, compact = false): TextureBundle {
  const aniso = Math.min(8, Math.max(1, maxAnisotropy));
  const metalSize = compact ? 256 : 512;

  const makePbrSet = (
    canvases: { map: HTMLCanvasElement; normal: HTMLCanvasElement; roughness: HTMLCanvasElement },
  ): PbrTextureSet => ({
    map: toCanvasTexture(canvases.map, true, aniso, true),
    normalMap: toCanvasTexture(canvases.normal, false, aniso, true),
    roughnessMap: toCanvasTexture(canvases.roughness, false, aniso, true),
  });

  const brushedTitanium = makePbrSet(
    buildMetalFinishCanvases({
      seed: 101,
      size: metalSize,
      baseColor: [232, 236, 242],
      baseRoughness: 0.28,
      roughSpread: 0.24,
      streakCount: compact ? 180 : 380,
      scratchCount: compact ? 36 : 72,
      smearCount: 6,
      normalStrength: 1.75,
      grainAlpha: 0.14,
    }),
  );

  const darkAnodized = makePbrSet(
    buildMetalFinishCanvases({
      seed: 202,
      size: metalSize,
      baseColor: [26, 31, 41],
      baseRoughness: 0.34,
      roughSpread: 0.22,
      streakCount: compact ? 110 : 220,
      scratchCount: compact ? 24 : 48,
      smearCount: 5,
      normalStrength: 1.45,
      grainAlpha: 0.18,
      anodizedBeads: true,
    }),
  );

  const machinedAluminum = makePbrSet(
    buildMetalFinishCanvases({
      seed: 303,
      size: metalSize,
      baseColor: [242, 245, 249],
      baseRoughness: 0.21,
      roughSpread: 0.2,
      streakCount: compact ? 220 : 440,
      scratchCount: compact ? 30 : 60,
      smearCount: 5,
      normalStrength: 1.55,
      grainAlpha: 0.11,
    }),
  );

  const copperHeatpipe = makePbrSet(
    buildMetalFinishCanvases({
      seed: 404,
      size: metalSize,
      baseColor: [246, 235, 228],
      baseRoughness: 0.23,
      roughSpread: 0.21,
      streakCount: compact ? 200 : 400,
      scratchCount: compact ? 28 : 54,
      smearCount: 6,
      normalStrength: 1.65,
      grainAlpha: 0.12,
    }),
  );

  const pcbBoard = makePbrSet(buildPcbBoardCanvases());

  const wispSprite = toCanvasTexture(buildWispSpriteCanvas(), true, 1, false);
  const glowSprite = toCanvasTexture(buildGlowSpriteCanvas(), true, 1, false);

  const allSets: PbrTextureSet[] = [
    brushedTitanium,
    darkAnodized,
    machinedAluminum,
    pcbBoard,
    copperHeatpipe,
  ];

  return {
    brushedTitanium,
    darkAnodized,
    machinedAluminum,
    pcbBoard,
    copperHeatpipe,
    wispSprite,
    glowSprite,
    dispose: () => {
      for (const set of allSets) {
        set.map.dispose();
        set.normalMap.dispose();
        set.roughnessMap.dispose();
      }
      wispSprite.dispose();
      glowSprite.dispose();
    },
  };
}

export function buildStudioEnvironment(renderer: THREE.WebGLRenderer): {
  pmremGenerator: THREE.PMREMGenerator;
  envRT: THREE.WebGLRenderTarget;
  texture: THREE.Texture;
} {
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color().setRGB(0.02, 0.024, 0.032, THREE.LinearSRGBColorSpace);

  const disposableGeoms: THREE.BufferGeometry[] = [];
  const disposableMats: THREE.Material[] = [];

  const addCard = (
    width: number,
    height: number,
    pos: [number, number, number],
    rgb: [number, number, number],
  ) => {
    const geom = new THREE.PlaneGeometry(width, height);
    const color = new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.LinearSRGBColorSpace);
    const mat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(geom, mat);
    mesh.position.set(pos[0], pos[1], pos[2]);
    mesh.lookAt(0, 0, 0);
    envScene.add(mesh);
    disposableGeoms.push(geom);
    disposableMats.push(mat);
  };

  /* Multi-pane cool slate-bone studio key window with crisp dark mullions */
  const winAnchor = new THREE.Group();
  winAnchor.position.set(-5.2, 4.4, 4.8);
  winAnchor.lookAt(0, 0, 0);
  envScene.add(winAnchor);

  const paneGeom = new THREE.PlaneGeometry(1.12, 1.24);
  const paneColor = new THREE.Color().setRGB(2.9, 3.25, 3.65, THREE.LinearSRGBColorSpace);
  const paneMat = new THREE.MeshBasicMaterial({
    color: paneColor,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  disposableGeoms.push(paneGeom);
  disposableMats.push(paneMat);

  const cols = 3;
  const rows = 2;
  const pitchX = 1.38;
  const pitchY = 1.5;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const pane = new THREE.Mesh(paneGeom, paneMat);
      pane.position.set((c - (cols - 1) * 0.5) * pitchX, (r - (rows - 1) * 0.5) * pitchY, 0);
      winAnchor.add(pane);
    }
  }

  /* Cool slate-silver side rim card (crisp chamfer edge separation without harsh orange glare) */
  addCard(3.4, 5.2, [6.6, 2.8, 1.8], [0.95, 1.18, 1.48]);

  /* Restrained warm copper-ember rear exhaust accent card */
  addCard(2.6, 2.4, [0.2, 0.75, -6.5], [1.18, 0.52, 0.22]);

  /* Overhead softbox strip */
  addCard(7.8, 2.4, [0, 6.6, 0.6], [0.68, 0.75, 0.86]);

  /* Ground bounce card */
  addCard(9.0, 9.0, [0, -4.4, 0], [0.08, 0.095, 0.12]);

  const pmremGenerator = new THREE.PMREMGenerator(renderer);
  pmremGenerator.compileCubemapShader();
  const envRT = pmremGenerator.fromScene(envScene, 0.008);

  for (const geom of disposableGeoms) {
    geom.dispose();
  }
  for (const mat of disposableMats) {
    mat.dispose();
  }

  return {
    pmremGenerator,
    envRT,
    texture: envRT.texture,
  };
}

export function createGrainTileDataUrl(): string {
  const S = 180;
  const c = createCanvas(S, S);
  const ctx = getCtx2d(c);
  const img = ctx.createImageData(S, S);
  const rnd = mulberry32(4173);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 90 + Math.floor(rnd() * 140);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = Math.floor(14 + rnd() * 34);
  }
  ctx.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

export function createWordmarkGlyphTexture(letter: string): THREE.CanvasTexture {
  const W = 768;
  const H = 960;
  const c = createCanvas(W, H);
  const ctx = getCtx2d(c);

  const grad = ctx.createLinearGradient(0, 96, 0, H - 96);
  grad.addColorStop(0.0, 'rgba(232, 240, 234, 0.96)');
  grad.addColorStop(0.48, 'rgba(182, 200, 190, 0.78)');
  grad.addColorStop(0.84, 'rgba(104, 122, 118, 0.34)');
  grad.addColorStop(1.0, 'rgba(34, 44, 48, 0.04)');

  ctx.font = '600 710px "Onest", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = grad;
  ctx.fillText(letter, W * 0.5, H * 0.52);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createContactShadowTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = createCanvas(S, S);
  const ctx = getCtx2d(c);
  const g = ctx.createRadialGradient(S * 0.5, S * 0.5, S * 0.08, S * 0.5, S * 0.5, S * 0.5);
  g.addColorStop(0.0, 'rgba(0, 0, 0, 0.9)');
  g.addColorStop(0.5, 'rgba(2, 4, 6, 0.64)');
  g.addColorStop(0.84, 'rgba(2, 4, 6, 0.16)');
  g.addColorStop(1.0, 'rgba(2, 4, 6, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createSkyDomeTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const c = createCanvas(W, H);
  const ctx = getCtx2d(c);

  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0.0, '#04070b');
  sky.addColorStop(0.24, '#081018');
  sky.addColorStop(0.46, '#0d1a24');
  sky.addColorStop(0.56, '#14242f');
  sky.addColorStop(0.68, '#0b141c');
  sky.addColorStop(0.84, '#070b10');
  sky.addColorStop(1.0, '#070b10');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  /* Subtle warm ember atmospheric diffusion near the upper-right eclipse azimuth */
  const scatter = ctx.createRadialGradient(W * 0.71, H * 0.36, 8, W * 0.71, H * 0.36, W * 0.28);
  scatter.addColorStop(0.0, 'rgba(204, 72, 34, 0.22)');
  scatter.addColorStop(0.42, 'rgba(130, 44, 24, 0.09)');
  scatter.addColorStop(1.0, 'rgba(10, 16, 22, 0.0)');
  ctx.fillStyle = scatter;
  ctx.fillRect(0, 0, W, H);

  /* Crisp distant cold starlight pinpoints in the upper dome */
  const rnd = mulberry32(9081);
  for (let i = 0; i < 190; i += 1) {
    const x = rnd() * W;
    const y = rnd() * H * 0.44;
    const r = rnd() < 0.14 ? 1.15 : 0.65;
    const alpha = (0.12 + rnd() * 0.48) * (1 - y / (H * 0.48));
    ctx.fillStyle = rnd() < 0.25 ? `rgba(176, 214, 255, ${alpha.toFixed(3)})` : `rgba(226, 234, 242, ${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createHorizonSilhouetteTexture(): THREE.CanvasTexture {
  const W = 2048;
  const H = 384;
  const c = createCanvas(W, H);
  const ctx = getCtx2d(c);
  const rnd = mulberry32(5521);

  const drawRidgeLayer = (baseY: number, amp: number, fillTop: string, fillBot: string, rimAlpha: number, seedOffset: number) => {
    const pts: Array<[number, number]> = [];
    const steps = 112;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const x = t * W;
      const envelope =
        Math.sin(t * Math.PI * 1.1 + seedOffset) * 0.42 +
        Math.sin(t * Math.PI * 4.3 + seedOffset * 1.7) * 0.28 +
        Math.sin(t * Math.PI * 11.7 + seedOffset * 0.9) * 0.16 +
        (rnd() - 0.5) * 0.18;
      /* Stepped industrial terrace ridges + subtle natural valley center */
      const centerDip = 1.0 - Math.exp(-Math.pow((t - 0.5) * 3.1, 2)) * 0.34;
      const y = baseY - (envelope * amp * 0.5 + amp * 0.48) * centerDip;
      pts.push([x, clamp(y, 18, H - 10)]);
    }

    const grad = ctx.createLinearGradient(0, baseY - amp, 0, H);
    grad.addColorStop(0.0, fillTop);
    grad.addColorStop(1.0, fillBot);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(0, H);
    for (const [x, y] of pts) {
      ctx.lineTo(x, y);
    }
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = `rgba(116, 152, 178, ${rimAlpha.toFixed(3)})`;
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    for (let i = 0; i < pts.length; i += 1) {
      const [x, y] = pts[i];
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  };

  drawRidgeLayer(H * 0.72, 118, 'rgba(13, 23, 31, 0.72)', 'rgba(7, 11, 16, 0.96)', 0.12, 0.4);
  drawRidgeLayer(H * 0.8, 86, 'rgba(9, 15, 21, 0.94)', 'rgba(6, 10, 15, 1.0)', 0.18, 2.3);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createApertureDiscTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = createCanvas(S, S);
  const ctx = getCtx2d(c);
  const cx = S * 0.5;
  const cy = S * 0.5;
  const R = S * 0.48;

  /* Outer warm diffused crimson-ember atmospheric corona */
  const corona = ctx.createRadialGradient(cx, cy, R * 0.24, cx, cy, R);
  corona.addColorStop(0.0, 'rgba(255, 118, 64, 0.44)');
  corona.addColorStop(0.42, 'rgba(214, 62, 28, 0.24)');
  corona.addColorStop(0.72, 'rgba(118, 26, 14, 0.08)');
  corona.addColorStop(1.0, 'rgba(0, 0, 0, 0.0)');
  ctx.fillStyle = corona;
  ctx.fillRect(0, 0, S, S);

  /* Crisp sculpted silicon-lunar crimson core disc with lithographic depth */
  const discR = R * 0.44;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, discR, 0, TAU);
  ctx.clip();

  const body = ctx.createRadialGradient(
    cx - discR * 0.28,
    cy - discR * 0.26,
    discR * 0.08,
    cx + discR * 0.12,
    cy + discR * 0.14,
    discR * 1.15,
  );
  body.addColorStop(0.0, '#ffae78');
  body.addColorStop(0.32, '#ea6634');
  body.addColorStop(0.68, '#962814');
  body.addColorStop(1.0, '#360c07');
  ctx.fillStyle = body;
  ctx.fillRect(cx - discR, cy - discR, discR * 2, discR * 2);

  /* Subtle dark maria / wafer lithography patches clipped inside disc */
  const mariaNoise = fbmCanvas(256, 256, 841, 4, 6, 1.25);
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = 0.42;
  ctx.drawImage(mariaNoise, cx - discR, cy - discR, discR * 2, discR * 2);
  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = 1.0;

  /* Precision concentric reticle micro-bands subtly engraved inside the disc */
  for (const frac of [0.38, 0.64, 0.86]) {
    ctx.strokeStyle = 'rgba(255, 198, 152, 0.14)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, discR * frac, 0, TAU);
    ctx.stroke();
  }

  /* Soft limb feather for realistic optical atmospheric edge */
  const limb = ctx.createRadialGradient(cx, cy, discR * 0.72, cx, cy, discR);
  limb.addColorStop(0.0, 'rgba(0, 0, 0, 0.0)');
  limb.addColorStop(0.86, 'rgba(54, 12, 8, 0.22)');
  limb.addColorStop(1.0, 'rgba(24, 6, 4, 0.64)');
  ctx.fillStyle = limb;
  ctx.fillRect(cx - discR, cy - discR, discR * 2, discR * 2);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

export function createPeekPreviewDataUrl(): string {
  const W = 480;
  const H = 280;
  const c = createCanvas(W, H);
  const ctx = getCtx2d(c);

  /* Moody dark architectural lab thumbnail echoing hero atmosphere */
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0.0, '#070c12');
  bg.addColorStop(0.55, '#0e1b24');
  bg.addColorStop(1.0, '#05080c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  /* Upper-right ember wafer eclipse */
  const halo = ctx.createRadialGradient(W * 0.76, H * 0.3, 4, W * 0.76, H * 0.3, 98);
  halo.addColorStop(0.0, 'rgba(255, 146, 86, 0.82)');
  halo.addColorStop(0.28, 'rgba(218, 72, 34, 0.42)');
  halo.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = '#e86838';
  ctx.beginPath();
  ctx.arc(W * 0.76, H * 0.3, 24, 0, TAU);
  ctx.fill();

  /* Architectural monolith tiers silhouette + edge rims */
  const cx = W * 0.48;
  const drawTier = (w: number, y: number, h: number, fill: string, rim: string) => {
    const x = cx - w * 0.5;
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = rim;
    ctx.fillRect(x, y, w, 1.5);
  };

  drawTier(240, 186, 48, '#0b1017', 'rgba(130, 168, 206, 0.36)');
  drawTier(172, 142, 46, '#101722', 'rgba(156, 196, 232, 0.45)');
  drawTier(116, 98, 46, '#151e2c', 'rgba(196, 224, 246, 0.58)');
  drawTier(64, 72, 28, '#1a2433', 'rgba(125, 211, 252, 0.72)');

  /* Illuminated vertical cryo + amber telemetry slit apertures */
  ctx.fillStyle = 'rgba(255, 138, 72, 0.88)';
  ctx.fillRect(cx - 46, 152, 5, 22);
  ctx.fillRect(cx + 41, 152, 5, 22);
  ctx.fillStyle = 'rgba(105, 188, 255, 0.92)';
  ctx.fillRect(cx - 16, 112, 32, 4);
  ctx.fillRect(cx - 88, 198, 22, 3);
  ctx.fillRect(cx + 66, 198, 22, 3);

  /* Orbital containment wireframe hint */
  ctx.strokeStyle = 'rgba(92, 165, 235, 0.32)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.ellipse(cx, 156, 144, 34, -0.08, 0, TAU);
  ctx.stroke();

  return c.toDataURL('image/png');
}
