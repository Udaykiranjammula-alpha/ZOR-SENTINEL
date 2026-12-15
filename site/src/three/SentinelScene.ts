import * as THREE from 'three';

export type SentinelMode = 'overview' | 'compute' | 'thermal' | 'security';

interface ModePreset {
  cameraPos: [number, number, number];
  lookAt: [number, number, number];
  ringSpeed: number;
  coreColor: number;
  ringAccent: number;
  shieldScale: number;
  rimIntensity: number;
}

const MODE_PRESETS: Record<SentinelMode, ModePreset> = {
  overview: {
    cameraPos: [4.8, 3.2, 6.2],
    lookAt: [0, 0.15, 0],
    ringSpeed: 0.28,
    coreColor: 0x0a84ff,
    ringAccent: 0x3b6e9f,
    shieldScale: 1.0,
    rimIntensity: 2.2,
  },
  compute: {
    cameraPos: [3.2, 3.6, 4.1],
    lookAt: [0, 0.28, 0],
    ringSpeed: 0.48,
    coreColor: 0x38bdf8,
    ringAccent: 0x0a84ff,
    shieldScale: 0.94,
    rimIntensity: 2.8,
  },
  thermal: {
    cameraPos: [-4.4, 2.9, 5.4],
    lookAt: [0, 0.1, 0],
    ringSpeed: 0.34,
    coreColor: 0xe0a45a,
    ringAccent: 0xc07a2c,
    shieldScale: 1.04,
    rimIntensity: 2.9,
  },
  security: {
    cameraPos: [5.4, 2.6, 7.1],
    lookAt: [0, 0.1, 0],
    ringSpeed: 0.2,
    coreColor: 0x32d74b,
    ringAccent: 0x2e9e4f,
    shieldScale: 1.15,
    rimIntensity: 2.6,
  },
};

function createCircleSpriteTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    grad.addColorStop(0.35, 'rgba(255, 255, 255, 0.72)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

export class SentinelScene {
  private readonly container: HTMLElement;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly root = new THREE.Group();
  private readonly rings: THREE.Mesh[] = [];
  private readonly coreBlocks: THREE.Mesh[] = [];
  private readonly heatpipeMat: THREE.MeshStandardMaterial;
  private readonly dieGlowMat: THREE.MeshStandardMaterial;
  private readonly outerRingMat: THREE.MeshStandardMaterial;
  private readonly accentLight: THREE.PointLight;
  private readonly particles: THREE.Points;
  private readonly spriteTex: THREE.CanvasTexture;

  private mode: SentinelMode = 'overview';
  private targetCam = new THREE.Vector3(...MODE_PRESETS.overview.cameraPos);
  private targetLook = new THREE.Vector3(...MODE_PRESETS.overview.lookAt);
  private currentLook = new THREE.Vector3(...MODE_PRESETS.overview.lookAt);
  private pointerX = 0;
  private pointerY = 0;
  private scrollRatio = 0;
  private dragRotY = 0;
  private dragRotX = 0;
  private isDragging = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private rafId: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private startTime = performance.now();
  private reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  private disposed = false;

  constructor(container: HTMLElement) {
    this.container = container;
    const width = Math.max(container.clientWidth, 320);
    const height = Math.max(container.clientHeight, 320);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(width, height, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.domElement.className = 'three-canvas';
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 80);
    this.camera.position.set(...MODE_PRESETS.overview.cameraPos);
    this.camera.lookAt(this.currentLook);

    // Studio key, cool graphite fill, and dynamic hardware accent light
    const ambient = new THREE.AmbientLight(0xdbe4f0, 0.72);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.9);
    keyLight.position.set(6, 9, 7);
    const fillLight = new THREE.DirectionalLight(0x8bb6e8, 0.9);
    fillLight.position.set(-7, 3, -5);
    this.accentLight = new THREE.PointLight(0x0a84ff, 2.2, 16, 1.6);
    this.accentLight.position.set(0, 1.8, 0);
    this.scene.add(ambient, keyLight, fillLight, this.accentLight);

    // Shared materials
    const darkAnodizedMat = new THREE.MeshStandardMaterial({
      color: 0x1c1d21,
      metalness: 0.78,
      roughness: 0.34,
    });
    const machinedSilverMat = new THREE.MeshStandardMaterial({
      color: 0xa1a5ae,
      metalness: 0.88,
      roughness: 0.24,
    });
    const substrateMat = new THREE.MeshStandardMaterial({
      color: 0x121418,
      metalness: 0.45,
      roughness: 0.62,
    });
    this.heatpipeMat = new THREE.MeshStandardMaterial({
      color: 0x9b6b47,
      emissive: 0x1a0d04,
      metalness: 0.86,
      roughness: 0.25,
    });
    this.dieGlowMat = new THREE.MeshStandardMaterial({
      color: 0x1f2b3a,
      emissive: 0x0a84ff,
      emissiveIntensity: 0.95,
      metalness: 0.7,
      roughness: 0.2,
    });
    this.outerRingMat = new THREE.MeshStandardMaterial({
      color: 0x5c7c9e,
      emissive: 0x0a84ff,
      emissiveIntensity: 0.42,
      metalness: 0.85,
      roughness: 0.22,
    });

    // 1. Machined multi-tier chassis substrate plinth
    const lowerBase = new THREE.Mesh(new THREE.BoxGeometry(2.9, 0.18, 2.9), darkAnodizedMat);
    lowerBase.position.y = -0.34;
    const midSubstrate = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.14, 2.48), substrateMat);
    midSubstrate.position.y = -0.18;
    const frameRim = new THREE.Mesh(new THREE.BoxGeometry(2.58, 0.05, 2.58), machinedSilverMat);
    frameRim.position.y = -0.1;
    this.root.add(lowerBase, midSubstrate, frameRim);

    // Subtle PCB grid lines etched across substrate top
    const gridHelper = new THREE.GridHelper(2.4, 12, 0x3b6e9f, 0x262930);
    gridHelper.position.y = -0.072;
    this.root.add(gridHelper);

    // 2. Central Heatspreader Bezel + 8+1 Silicon Core Chiplets (CPU + GPU Die Array)
    const heatBezel = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.14, 1.42), darkAnodizedMat);
    heatBezel.position.y = 0.02;
    this.root.add(heatBezel);

    const corePositions: Array<[number, number, number, number]> = [
      [-0.42, -0.38, 0.26, 0.26],
      [-0.14, -0.38, 0.26, 0.26],
      [0.14, -0.38, 0.26, 0.26],
      [0.42, -0.38, 0.26, 0.26],
      [-0.42, 0.38, 0.26, 0.26],
      [-0.14, 0.38, 0.26, 0.26],
      [0.14, 0.38, 0.26, 0.26],
      [0.42, 0.38, 0.26, 0.26],
    ];
    for (const [cx, cz, sx, sz] of corePositions) {
      const chip = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.1, sz), this.dieGlowMat.clone());
      chip.position.set(cx, 0.13, cz);
      this.coreBlocks.push(chip);
      this.root.add(chip);
    }

    // Main central Compute/IO die block
    const ioDie = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.15, 0.44), machinedSilverMat);
    ioDie.position.set(0, 0.14, 0);
    this.root.add(ioDie);

    // Corner titanium mounting posts
    for (const px of [-1.08, 1.08]) {
      for (const pz of [-1.08, 1.08]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.24, 16), machinedSilverMat);
        post.position.set(px, -0.02, pz);
        this.root.add(post);
      }
    }

    // 3. Swept copper/brass heatpipes arching symmetrically around silicon package
    for (const side of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 1.18, -0.1, -0.9),
        new THREE.Vector3(side * 0.85, 0.06, -0.45),
        new THREE.Vector3(side * 0.72, 0.14, 0.0),
        new THREE.Vector3(side * 0.85, 0.06, 0.45),
        new THREE.Vector3(side * 1.18, -0.1, 0.9),
      ]);
      const pipe = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.045, 12, false), this.heatpipeMat);
      this.root.add(pipe);
    }

    // 4. Three inclined concentric Telemetry Shield Torus Rings
    const ringSpecs: Array<{ radius: number; tube: number; tilt: [number, number, number]; mat: THREE.Material }> = [
      { radius: 2.02, tube: 0.024, tilt: [Math.PI * 0.42, 0.24, 0], mat: this.outerRingMat },
      { radius: 2.42, tube: 0.016, tilt: [-Math.PI * 0.36, -0.32, 0.18], mat: machinedSilverMat },
      { radius: 2.84, tube: 0.012, tilt: [Math.PI * 0.2, 0.45, -0.3], mat: darkAnodizedMat },
    ];
    for (const spec of ringSpecs) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(spec.radius, spec.tube, 18, 96), spec.mat);
      ring.rotation.set(...spec.tilt);
      this.rings.push(ring);
      this.root.add(ring);
    }

    // Precision tick nodes attached to primary telemetry ring
    const tickMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x0a84ff,
      emissiveIntensity: 0.8,
      metalness: 0.6,
      roughness: 0.2,
    });
    for (let i = 0; i < 6; i += 1) {
      const angle = (i / 6) * Math.PI * 2;
      const node = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 12), tickMat);
      node.position.set(Math.cos(angle) * 2.02, Math.sin(angle) * 2.02, 0);
      this.rings[0]!.add(node);
    }

    // 5. Soft circular orbital telemetry particle field
    this.spriteTex = createCircleSpriteTexture();
    const count = 900;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const colorPalette = [new THREE.Color(0x8bb6e8), new THREE.Color(0x0a84ff), new THREE.Color(0x7ec4a0)];
    for (let i = 0; i < count; i += 1) {
      const r = 2.4 + Math.random() * 5.2;
      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.5) * 1.4;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = Math.sin(phi) * 2.2;
      positions[i * 3 + 2] = Math.sin(theta) * r;
      const c = colorPalette[i % colorPalette.length]!;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    const pGeom = new THREE.BufferGeometry();
    pGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    pGeom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const pMat = new THREE.PointsMaterial({
      size: 0.075,
      map: this.spriteTex,
      vertexColors: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.particles = new THREE.Points(pGeom, pMat);
    this.scene.add(this.root, this.particles);

    this.bindEvents();
    this.renderFrame(this.startTime);
    if (!this.reducedMotion) {
      this.startLoop();
    }
  }

  public setMode(mode: SentinelMode): void {
    this.mode = mode;
    const preset = MODE_PRESETS[mode];
    this.targetCam.set(...preset.cameraPos);
    this.targetLook.set(...preset.lookAt);
    this.accentLight.color.setHex(preset.coreColor);
    this.accentLight.intensity = preset.rimIntensity;
    this.outerRingMat.emissive.setHex(preset.ringAccent);
    this.heatpipeMat.emissive.setHex(mode === 'thermal' ? 0x6b2f06 : 0x1a0d04);
    this.heatpipeMat.emissiveIntensity = mode === 'thermal' ? 0.95 : 0.35;

    for (const chip of this.coreBlocks) {
      const mat = chip.material as THREE.MeshStandardMaterial;
      mat.emissive.setHex(preset.coreColor);
    }

    if (this.reducedMotion) {
      this.camera.position.copy(this.targetCam);
      this.currentLook.copy(this.targetLook);
      this.camera.lookAt(this.currentLook);
      this.rings[0]!.scale.setScalar(preset.shieldScale);
      this.renderFrame(performance.now());
    }
  }

  public setScrollRatio(ratio: number): void {
    this.scrollRatio = Math.min(1, Math.max(0, ratio));
    if (this.reducedMotion) {
      this.renderFrame(performance.now());
    }
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;

    const onPointerMove = (e: PointerEvent) => {
      const rect = dom.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        this.pointerX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointerY = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      }
      if (this.isDragging) {
        const dx = e.clientX - this.lastDragX;
        const dy = e.clientY - this.lastDragY;
        this.dragRotY += dx * 0.008;
        this.dragRotX = Math.max(-0.45, Math.min(0.45, this.dragRotX + dy * 0.006));
        this.lastDragX = e.clientX;
        this.lastDragY = e.clientY;
        if (this.reducedMotion) this.renderFrame(performance.now());
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      this.isDragging = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    };

    const onPointerUp = () => {
      this.isDragging = false;
    };

    dom.addEventListener('pointermove', onPointerMove);
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);

    this.resizeObserver = new ResizeObserver(() => {
      if (this.disposed) return;
      const w = Math.max(this.container.clientWidth, 320);
      const h = Math.max(this.container.clientHeight, 320);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h, false);
      if (this.reducedMotion) this.renderFrame(performance.now());
    });
    this.resizeObserver.observe(this.container);

    const onVisibility = () => {
      if (document.hidden) {
        this.stopLoop();
      } else if (!this.reducedMotion && !this.disposed) {
        this.startLoop();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    this.cleanupCallbacks.push(() => {
      dom.removeEventListener('pointermove', onPointerMove);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('visibilitychange', onVisibility);
    });
  }

  private readonly cleanupCallbacks: Array<() => void> = [];

  private startLoop(): void {
    if (this.rafId !== null) return;
    const tick = (now: number) => {
      if (this.disposed) return;
      this.renderFrame(now);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
  }

  private renderFrame(now: number): void {
    const t = (now - this.startTime) * 0.001;
    const preset = MODE_PRESETS[this.mode];

    // Smooth camera interpolation with gentle pointer parallax and scroll offset
    const parallaxCam = this.targetCam.clone();
    parallaxCam.x += this.pointerX * 0.42;
    parallaxCam.y += -this.pointerY * 0.28 + this.scrollRatio * 1.1;
    parallaxCam.z += this.scrollRatio * 1.4;

    this.camera.position.lerp(parallaxCam, this.reducedMotion ? 1 : 0.07);
    this.currentLook.lerp(this.targetLook, this.reducedMotion ? 1 : 0.08);
    this.camera.lookAt(this.currentLook);

    if (!this.reducedMotion) {
      this.root.rotation.y = this.dragRotY + Math.sin(t * 0.35) * 0.14 + t * 0.06;
      this.root.rotation.x = this.dragRotX + Math.cos(t * 0.25) * 0.04;
      this.rings[0]!.rotation.z = t * preset.ringSpeed;
      this.rings[1]!.rotation.z = -t * preset.ringSpeed * 0.72;
      this.rings[2]!.rotation.z = t * preset.ringSpeed * 0.45;
      this.particles.rotation.y = -t * 0.035;

      const curScale = this.rings[0]!.scale.x;
      const nextScale = curScale + (preset.shieldScale - curScale) * 0.08;
      this.rings[0]!.scale.setScalar(nextScale);

      // Subtle staggered silicon die activity pulse
      this.coreBlocks.forEach((chip, idx) => {
        const mat = chip.material as THREE.MeshStandardMaterial;
        const wave = 0.55 + 0.45 * Math.sin(t * 2.3 + idx * 0.75);
        mat.emissiveIntensity = this.mode === 'compute' ? 0.8 + wave * 0.85 : 0.4 + wave * 0.5;
      });
    }

    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    this.disposed = true;
    this.stopLoop();
    this.resizeObserver?.disconnect();
    for (const cb of this.cleanupCallbacks) cb();
    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });
    this.spriteTex.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
