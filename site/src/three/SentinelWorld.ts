import * as THREE from 'three';
import type { SentinelMode, SubsystemId } from '../data/content';
import { SUBSYSTEM_SPECS } from '../data/content';
import { buildHardwareRig, type HardwareRig } from './hardwareAssembly';
import { SentinelPostPipeline } from './postprocessing';
import {
  createParticleFieldMaterial,
  createTelemetryGridMaterial,
  createWispMaterial,
  type ParticleFieldUniforms,
  type TelemetryGridUniforms,
  type WispUniforms,
} from './shaders';
import {
  buildStudioEnvironment,
  createApertureDiscTexture,
  createContactShadowTexture,
  createHorizonSilhouetteTexture,
  createSkyDomeTexture,
  createTextureBundle,
  createWordmarkGlyphTexture,
  type TextureBundle,
} from './textures';

export type QualityTier = 'high' | 'eco';
export type QualityMode = 'auto' | 'high' | 'eco';

export interface TelemetryDriveState {
  cpuPercent: number;
  gpuPercent: number;
  gpuTempC: number;
  nvmeTempC: number;
  fanRpmRatio: number;
  dgpuSleep: boolean;
  coreSpread: number[];
}

export interface HotspotProjection {
  id: SubsystemId;
  x: number;
  y: number;
  visible: boolean;
}

export interface WorldCallbacks {
  onSelectSubsystem?: (id: SubsystemId | null) => void;
  onHoverSubsystem?: (id: SubsystemId | null) => void;
  onHotspotsProjected?: (points: HotspotProjection[]) => void;
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

interface ModeStyle {
  coreColor: number;
  ringColor: number;
  ringSpeed: number;
  shieldOpacity: number;
  shieldScale: number;
  accentIntensity: number;
}

const MODE_STYLES: Record<SentinelMode, ModeStyle> = {
  overview: {
    coreColor: 0xe84c22,
    ringColor: 0x64748b,
    ringSpeed: 0.12,
    shieldOpacity: 0.0,
    shieldScale: 1.0,
    accentIntensity: 2.35,
  },
  compute: {
    coreColor: 0x38bdf8,
    ringColor: 0x3b82f6,
    ringSpeed: 0.24,
    shieldOpacity: 0.0,
    shieldScale: 0.98,
    accentIntensity: 2.85,
  },
  thermal: {
    coreColor: 0xe84c22,
    ringColor: 0xc26c1d,
    ringSpeed: 0.22,
    shieldOpacity: 0.0,
    shieldScale: 1.02,
    accentIntensity: 3.15,
  },
  storage: {
    coreColor: 0xa78bfa,
    ringColor: 0x7c3aed,
    ringSpeed: 0.14,
    shieldOpacity: 0.0,
    shieldScale: 1.0,
    accentIntensity: 2.45,
  },
  security: {
    coreColor: 0x32d74b,
    ringColor: 0x22c55e,
    ringSpeed: 0.12,
    shieldOpacity: 0.34,
    shieldScale: 1.05,
    accentIntensity: 2.65,
  },
};

interface CamWaypoint {
  pos: [number, number, number];
  target: [number, number, number];
  fov: number;
  explode: number;
  gridOpacity: number;
  fogDensity: number;
  bloomBoost: number;
}

const CAM_WAYPOINTS: CamWaypoint[] = [
  {
    /* 0: Hero — heroic eye-level 3/4 silhouette framing stacked observatory tower against sky & eclipse */
    pos: [1.56, 0.94, 5.55],
    target: [-0.08, 0.62, -0.32],
    fov: 35.0,
    explode: 0.0,
    gridOpacity: 0.28,
    fogDensity: 0.022,
    bloomBoost: 0.95,
  },
  {
    /* 1: Architecture — sweeping cutaway separating plinth, substrate, silicon bay & thermal tower */
    pos: [-3.3, 2.35, 5.4],
    target: [0.02, 0.42, -0.18],
    fov: 39,
    explode: 0.56,
    gridOpacity: 0.34,
    fogDensity: 0.028,
    bloomBoost: 1.05,
  },
  {
    /* 2: Live Screens Mosaic — calm mid-orbit keeping silhouette sculptural behind captures */
    pos: [4.25, 2.25, 4.75],
    target: [0.04, 0.4, -0.25],
    fov: 38,
    explode: 0.16,
    gridOpacity: 0.3,
    fogDensity: 0.034,
    bloomBoost: 0.92,
  },
  {
    /* 3: Subsystem Atlas & Live Bench — pulled back slightly so dense telemetry cards read effortlessly */
    pos: [-4.95, 2.75, 5.45],
    target: [-0.05, 0.38, -0.15],
    fov: 38,
    explode: 0.24,
    gridOpacity: 0.34,
    fogDensity: 0.034,
    bloomBoost: 0.96,
  },
  {
    /* 4: Security Boundaries — elevated perimeter shot showing optical containment ring */
    pos: [2.45, 3.05, 7.65],
    target: [0.0, 0.4, -0.15],
    fov: 39,
    explode: 0.1,
    gridOpacity: 0.32,
    fogDensity: 0.036,
    bloomBoost: 0.94,
  },
  {
    /* 5: Release Vault & Manifesto Footer — calm serene high-horizon monument above closing CTA */
    pos: [0.22, 4.45, 8.95],
    target: [0.0, 0.25, -0.2],
    fov: 38,
    explode: 0.0,
    gridOpacity: 0.24,
    fogDensity: 0.042,
    bloomBoost: 0.85,
  },
];

interface WispSlot {
  life: number;
  max: number;
  vx: number;
  vy: number;
  sz: number;
  ph: number;
}

interface HazePlaneEntry {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  basePos: THREE.Vector3;
  baseOpacity: number;
  phase: number;
}

const TAU = Math.PI * 2;
const WISP_D = 3.4;
const WISP_STEP = 0.03;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function vpW(): number {
  return Math.max(document.documentElement.clientWidth || window.innerWidth, 320);
}

function vpH(): number {
  return Math.max(document.documentElement.clientHeight || window.innerHeight, 320);
}

export class SentinelWorld {
  private stageTargetEl: HTMLElement | null = null;
  private stageTopEl: HTMLElement | null = null;
  private stageBottomEl: HTMLElement | null = null;
  private inspectTopEl: HTMLElement | null = null;
  private inspectBottomEl: HTMLElement | null = null;
  private inspectCardEl: HTMLElement | null = null;
  private inspectRightEl: HTMLElement | null = null;
  private hasSnappedInitialStage = false;
  private readonly callbacks: WorldCallbacks;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly fog: THREE.FogExp2;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly textures: TextureBundle;
  private readonly pmremGenerator: THREE.PMREMGenerator;
  private readonly envRT: THREE.WebGLRenderTarget;
  private readonly postPipeline: SentinelPostPipeline | null = null;
  private readonly postDisabledByUrl: boolean;

  private readonly rig: HardwareRig;
  private readonly floorMesh: THREE.Mesh;
  private readonly contactShadow: THREE.Mesh;
  private readonly skyDome: THREE.Mesh;
  private readonly horizonRidgeMesh: THREE.Mesh;
  private readonly apertureMesh: THREE.Mesh;
  private readonly apertureLight: THREE.PointLight;
  private readonly wordmarkGroup: THREE.Group;
  private readonly wordmarkGlyphs: THREE.Mesh[] = [];
  private readonly foregroundFrameGroup: THREE.Group;
  private readonly extraTextures: THREE.Texture[] = [];
  private readonly gridMesh: THREE.Mesh;
  private readonly gridUniforms: TelemetryGridUniforms;
  private readonly particles: THREE.Points;
  private readonly particleUniforms: ParticleFieldUniforms;
  private readonly accentLight: THREE.PointLight;
  private readonly hazePlanes: HazePlaneEntry[] = [];

  // Camera-space pointer telemetry wisps (fine pointers only)
  private wispPoints: THREE.Points | null = null;
  private wispUniforms: WispUniforms | null = null;
  private wispList: WispSlot[] = [];
  private wispPositions: Float32Array | null = null;
  private wispAlphas: Float32Array | null = null;
  private wispSizes: Float32Array | null = null;
  private wispIdx = 0;
  private wispAcc = 0;
  private wispEx = 0;
  private wispEy = 0;
  private wispLx = 0;
  private wispLy = 0;
  private wispIdle = 0;
  private wispSeen = false;
  private pointerTargetNdcX = 0;
  private pointerTargetNdcY = 0;

  // Catmull-Rom scroll camera curves
  private readonly curvePos: THREE.CatmullRomCurve3;
  private readonly curveTarget: THREE.CatmullRomCurve3;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly tempVec = new THREE.Vector3();
  private readonly eyeVec = new THREE.Vector3();
  private readonly haloWorldVec = new THREE.Vector3();
  private readonly tourPosVec = new THREE.Vector3();
  private readonly tourTargetVec = new THREE.Vector3();
  private readonly goalPosVec = new THREE.Vector3();
  private readonly goalTargetVec = new THREE.Vector3();
  private readonly orbitOffsetVec = new THREE.Vector3();
  private readonly pullDirVec = new THREE.Vector3();
  private readonly activePointers = new Map<number, { x: number; y: number }>();

  private mode: SentinelMode = 'overview';
  private qualityMode: QualityMode = 'auto';
  private effectiveQuality: QualityTier = 'high';
  private readonly isCoarsePointer: boolean;
  private readonly isFinePointer: boolean;

  // Adaptive FPS governor (PERF.scale)
  private perfScale = 1.0;
  private perfAccMs = 0;
  private perfFrameCount = 0;
  private avgFrameMs = 16.6;
  private autoMsaaDropped = false;

  private actFloat = 0;
  private smoothActFloat = 0;
  private scrollProgress = 0;
  private inspectMode = false;
  private autoRotate = true;
  private explodedTarget = false;
  private activeSubsystem: SubsystemId | null = null;
  private hoveredSubsystem: SubsystemId | null = null;

  // Smooth world-space camera state + spherical orbit offsets
  private readonly currentCamPos = new THREE.Vector3(...CAM_WAYPOINTS[0]!.pos);
  private readonly currentLookTarget = new THREE.Vector3(...CAM_WAYPOINTS[0]!.target);
  private currentFov = CAM_WAYPOINTS[0]!.fov;
  private currentYaw = 0.54;
  private currentPitch = 0.49;
  private currentDistance = 7.4;

  private userYawOffset = 0;
  private userPitchOffset = 0;
  private userZoomDelta = 0;
  private autoYaw = 0;
  private hoverPaused = false;
  private velYaw = 0;
  private velPitch = 0;
  private currentExplode = 0;
  private scanFocusPulse = 0;
  private lastScanFocusSub: SubsystemId | null = null;

  // Dynamic viewport center offset for Hero stage & 3D Lab alignment
  private viewOffX = 0;
  private viewOffY = 0;

  // Pointer & pinch tracking
  private isDragging = false;
  private isPinching = false;
  private didPinch = false;
  private dragDist = 0;
  private lastPointerX = 0;
  private lastPointerY = 0;
  private lastPinchDist = 0;
  private parallaxX = 0;
  private parallaxY = 0;

  // Telemetry state
  private telemetry: TelemetryDriveState = {
    cpuPercent: 18,
    gpuPercent: 12,
    gpuTempC: 54,
    nvmeTempC: 40,
    fanRpmRatio: 0.25,
    dgpuSleep: false,
    coreSpread: [12, 18, 10, 26, 8, 14, 9, 16, 11, 15, 19, 22, 7, 10, 8, 12],
  };

  private readonly reducedMotion: boolean;
  private rafId: number | null = null;
  private startTime = performance.now();
  private lastFrameTime = performance.now();
  private fanAngle = 0;
  private contextLost = false;
  private disposed = false;
  private cleanupFns: Array<() => void> = [];

  constructor(hostEl: HTMLElement, callbacks: WorldCallbacks = {}) {
    this.callbacks = callbacks;
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    this.isCoarsePointer = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    this.isFinePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false;
    this.postDisabledByUrl = new URLSearchParams(window.location.search).get('post') === '0';

    const width = vpW();
    const height = vpH();
    const isNarrow = width < 768;
    if (isNarrow || this.isCoarsePointer) {
      this.effectiveQuality = 'eco';
    }

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });

    const glCtx = this.renderer.getContext();
    const debugExt = glCtx.getExtension('WEBGL_debug_renderer_info');
    const glRendererStr = debugExt ? String(glCtx.getParameter(debugExt.UNMASKED_RENDERER_WEBGL) ?? '') : '';
    const isSoftwareGl = /swiftshader|llvmpipe|software|basic render/i.test(glRendererStr);
    if (isSoftwareGl) {
      this.effectiveQuality = 'eco';
    }
    this.renderer.setPixelRatio(this.getEffectivePixelRatio());
    this.renderer.setSize(width, height, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setClearColor(0x070b10, 1);
    this.renderer.domElement.className = 'world-canvas';
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    hostEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(0x070b10, CAM_WAYPOINTS[0]!.fogDensity);
    this.scene.fog = this.fog;

    // Procedural Canvas2D PBR Textures + Custom Dark HDR Studio PMREM
    this.textures = createTextureBundle(this.renderer.capabilities.getMaxAnisotropy(), isNarrow);
    const studioEnv = buildStudioEnvironment(this.renderer);
    this.pmremGenerator = studioEnv.pmremGenerator;
    this.envRT = studioEnv.envRT;
    this.scene.environment = studioEnv.texture;

    this.camera = new THREE.PerspectiveCamera(CAM_WAYPOINTS[0]!.fov, width / height, 0.1, 110);
    this.camera.layers.enable(1);
    this.scene.add(this.camera);

    // Catmull-Rom Scroll Camera Curves
    this.curvePos = new THREE.CatmullRomCurve3(
      CAM_WAYPOINTS.map((wp) => new THREE.Vector3(...wp.pos)),
      false,
      'catmullrom',
      0.42,
    );
    this.curveTarget = new THREE.CatmullRomCurve3(
      CAM_WAYPOINTS.map((wp) => new THREE.Vector3(...wp.target)),
      false,
      'catmullrom',
      0.42,
    );

    // Carved Three-Point Studio Lighting + Warm Thermal Horizon Rim
    const ambient = new THREE.AmbientLight(0x8899aa, 0.28);
    const hemi = new THREE.HemisphereLight(0x9fb8cc, 0x05070a, 0.22);
    const keyLight = new THREE.DirectionalLight(0xf2f6fa, 1.85);
    keyLight.position.set(6.5, 11.5, 7.5);
    const rimLight = new THREE.DirectionalLight(0x88bce8, 0.85);
    rimLight.position.set(-8.5, 4.5, -6.5);
    this.apertureLight = new THREE.PointLight(0xe84c22, 2.6, 22, 1.6);
    this.apertureLight.position.set(2.4, 2.2, -5.8);
    this.accentLight = new THREE.PointLight(0xe84c22, 2.15, 16, 1.6);
    this.accentLight.position.set(0, 2.0, 0);
    this.scene.add(ambient, hemi, keyLight, rimLight, this.apertureLight, this.accentLight);

    // Hardware Rig with PBR Textures & HDR Studio EnvMap
    this.rig = buildHardwareRig(this.textures, studioEnv.texture);
    this.rig.exhaustPlume.visible = this.effectiveQuality === 'high' || !isNarrow;
    this.scene.add(this.rig.root);

    // Grounded Matte Obsidian Optical Bench + Atmospheric Sky Dome + Distant Horizon Ridge
    const skyTex = createSkyDomeTexture();
    this.extraTextures.push(skyTex);
    this.skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(56, 48, 28),
      new THREE.MeshBasicMaterial({
        map: skyTex,
        side: THREE.BackSide,
        fog: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.skyDome.renderOrder = -10;
    this.scene.add(this.skyDome);

    const ridgeTex = createHorizonSilhouetteTexture();
    this.extraTextures.push(ridgeTex);
    this.horizonRidgeMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(24, 24, 6.2, 64, 1, true, Math.PI * 0.62, Math.PI * 0.76),
      new THREE.MeshBasicMaterial({
        map: ridgeTex,
        side: THREE.BackSide,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
        fog: true,
      }),
    );
    this.horizonRidgeMesh.position.y = 1.65;
    this.horizonRidgeMesh.renderOrder = -5;
    this.scene.add(this.horizonRidgeMesh);

    const floorMat = new THREE.MeshStandardMaterial({
      color: 0x06090e,
      roughness: 0.78,
      metalness: 0.28,
      envMap: studioEnv.texture,
      envMapIntensity: 0.45,
    });
    this.floorMesh = new THREE.Mesh(new THREE.PlaneGeometry(76, 76, 1, 1), floorMat);
    this.floorMesh.rotation.x = -Math.PI / 2;
    this.floorMesh.position.y = -0.5;
    this.scene.add(this.floorMesh);

    const shadowTex = createContactShadowTexture();
    this.extraTextures.push(shadowTex);
    this.contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(5.2, 5.2),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
      }),
    );
    this.contactShadow.rotation.x = -Math.PI / 2;
    this.contactShadow.position.y = -0.494;
    this.scene.add(this.contactShadow);

    const gridPack = createTelemetryGridMaterial(0xe84c22);
    this.gridUniforms = gridPack.uniforms;
    this.gridMesh = new THREE.Mesh(new THREE.PlaneGeometry(24, 24, 1, 1), gridPack.material);
    this.gridMesh.rotation.x = -Math.PI / 2;
    this.gridMesh.position.y = -0.488;
    this.scene.add(this.gridMesh);

    // Sculpted Crimson-Ember Wafer Eclipse Disc (unfogged celestial disc + soft ember rim light)
    const apertureTex = createApertureDiscTexture();
    this.extraTextures.push(apertureTex);
    this.apertureMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(3.65, 3.65),
      new THREE.MeshBasicMaterial({
        map: apertureTex,
        transparent: true,
        opacity: 0.96,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    );
    this.apertureMesh.position.set(2.22, 2.38, -9.2);
    this.apertureMesh.renderOrder = -3;
    this.scene.add(this.apertureMesh);

    // Architectural HD Depth Wordmark ("Z O R") — plane-2 behind hero monument & in front of sky/ridge
    this.wordmarkGroup = new THREE.Group();
    this.wordmarkGroup.position.set(-0.18, 0.94, -2.52);
    const wordLetters = ['Z', 'O', 'R'];
    wordLetters.forEach((ch, idx) => {
      const tex = createWordmarkGlyphTexture(ch);
      this.extraTextures.push(tex);
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 0.0,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const glyph = new THREE.Mesh(new THREE.PlaneGeometry(2.02, 2.52), mat);
      glyph.position.set((idx - 1) * 1.82, 0, 0);
      glyph.userData.baseY = 0;
      this.wordmarkGroup.add(glyph);
      this.wordmarkGlyphs.push(glyph);
    });
    this.scene.add(this.wordmarkGroup);

    // Foreground Edge Structural Framing Louvers (Plane-1 Hero Depth Framing)
    this.foregroundFrameGroup = new THREE.Group();
    const fgSilhouetteMat = new THREE.MeshStandardMaterial({
      color: 0x040609,
      metalness: 0.68,
      roughness: 0.42,
      envMap: studioEnv.texture,
      envMapIntensity: 0.45,
    });
    const addFgFin = (x: number, y: number, z: number, sx: number, sy: number, rz: number) => {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, 0.08), fgSilhouetteMat);
      fin.position.set(x, y, z);
      fin.rotation.z = rz;
      fin.rotation.y = x < 0 ? 0.22 : -0.22;
      this.foregroundFrameGroup.add(fin);
    };
    addFgFin(-1.38, -0.16, 3.26, 0.2, 0.92, -0.2);
    addFgFin(-1.18, -0.28, 3.16, 0.11, 0.62, -0.12);
    addFgFin(1.48, -0.18, 3.36, 0.22, 0.95, 0.22);
    addFgFin(1.26, -0.3, 3.24, 0.12, 0.64, 0.14);
    this.scene.add(this.foregroundFrameGroup);

    // Subtle Volumetric Atmospheric Haze Planes behind the rig
    this.buildVolumetricHaze();

    // Restrained Atmospheric Micro-Motes (muted bone silver & warm copper ember)
    const pCount = isNarrow ? 210 : 420;
    const pPos = new Float32Array(pCount * 3);
    const pSize = new Float32Array(pCount);
    const pPhase = new Float32Array(pCount);
    const pColor = new Float32Array(pCount * 3);
    const palette = [new THREE.Color(0xcbd5e1), new THREE.Color(0xe84c22), new THREE.Color(0x94a3b8)];
    for (let i = 0; i < pCount; i += 1) {
      const r = 2.6 + Math.random() * 8.4;
      const theta = Math.random() * TAU;
      pPos[i * 3] = Math.cos(theta) * r;
      pPos[i * 3 + 1] = (Math.random() - 0.12) * 3.8;
      pPos[i * 3 + 2] = Math.sin(theta) * r;
      pSize[i] = 0.14 + Math.random() * 0.28;
      pPhase[i] = Math.random() * TAU;
      const c = palette[i % palette.length]!;
      pColor[i * 3] = c.r;
      pColor[i * 3 + 1] = c.g;
      pColor[i * 3 + 2] = c.b;
    }
    const pGeom = new THREE.BufferGeometry();
    pGeom.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    pGeom.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
    pGeom.setAttribute('aPhase', new THREE.BufferAttribute(pPhase, 1));
    pGeom.setAttribute('aColor', new THREE.BufferAttribute(pColor, 3));
    const pPack = createParticleFieldMaterial();
    this.particleUniforms = pPack.uniforms;
    this.particleUniforms.uPixelRatio.value = this.getEffectivePixelRatio();
    this.particles = new THREE.Points(pGeom, pPack.material);
    this.particles.visible = this.effectiveQuality === 'high' || width >= 480;
    this.scene.add(this.particles);

    // Camera-Space Pointer Telemetry Wisps (fine pointers only)
    if (this.isFinePointer) {
      this.buildWisps(isNarrow);
    }

    // HalfFloat Multi-Pass Post-Processing Pipeline
    if (!this.postDisabledByUrl) {
      const pipeline = new SentinelPostPipeline(
        this.renderer,
        this.renderer.domElement.width,
        this.renderer.domElement.height,
        {
          enabled: true,
          msaaSamples: this.effectiveQuality === 'high' ? 2 : 0,
          bloomLevels: this.effectiveQuality === 'high' ? 4 : 2,
        },
      );
      if (pipeline.isSupported()) {
        this.postPipeline = pipeline;
      } else {
        pipeline.dispose();
      }
    }
    this.syncRendererColorPipeline(this.isPostActive());

    this.bindEvents();
    this.applyModeVisuals();
    this.renderFrame(performance.now(), true);
    if (!this.reducedMotion) {
      this.startLoop();
    }
  }

  private buildVolumetricHaze(): void {
    const hazeSpecs: Array<{ pos: [number, number, number]; scale: [number, number]; opacity: number; color: number }> = [
      { pos: [-2.4, 0.8, -5.2], scale: [12.0, 6.4], opacity: 0.075, color: 0x162430 },
      { pos: [2.2, 1.3, -6.2], scale: [10.4, 5.8], opacity: 0.085, color: 0x3b180e },
      { pos: [0.0, 0.0, -7.2], scale: [14.0, 7.0], opacity: 0.065, color: 0x0c1720 },
    ];
    for (let i = 0; i < hazeSpecs.length; i += 1) {
      const spec = hazeSpecs[i]!;
      const mat = new THREE.MeshBasicMaterial({
        map: this.textures.glowSprite,
        color: spec.color,
        transparent: true,
        opacity: spec.opacity,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(spec.scale[0], spec.scale[1]), mat);
      mesh.position.set(spec.pos[0], spec.pos[1], spec.pos[2]);
      mesh.layers.set(0);
      mesh.renderOrder = -2;
      this.scene.add(mesh);
      this.hazePlanes.push({
        mesh,
        mat,
        basePos: new THREE.Vector3(...spec.pos),
        baseOpacity: spec.opacity,
        phase: i * 1.9,
      });
    }
  }

  private buildWisps(isNarrow: boolean): void {
    const count = isNarrow || this.effectiveQuality === 'eco' ? 90 : 190;
    this.wispPositions = new Float32Array(count * 3);
    this.wispAlphas = new Float32Array(count);
    this.wispSizes = new Float32Array(count);

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(this.wispPositions, 3));
    geom.setAttribute('aAlpha', new THREE.BufferAttribute(this.wispAlphas, 1));
    geom.setAttribute('aSize', new THREE.BufferAttribute(this.wispSizes, 1));

    const pack = createWispMaterial(this.textures.wispSprite, this.renderer.domElement.height);
    this.wispUniforms = pack.uniforms;

    const pts = new THREE.Points(geom, pack.material);
    pts.frustumCulled = false;
    pts.renderOrder = 9;
    pts.layers.set(1);
    this.camera.add(pts);
    this.wispPoints = pts;

    this.wispList = [];
    for (let i = 0; i < count; i += 1) {
      this.wispList.push({ life: 1, max: 1, vx: 0, vy: 0, sz: 0, ph: 0 });
    }

    if (this.reducedMotion) {
      this.populateStaticReducedMotionWisps();
    }
  }

  private populateStaticReducedMotionWisps(): void {
    if (!this.wispPoints || !this.wispPositions || !this.wispAlphas || !this.wispSizes) return;
    const count = this.wispList.length;
    const hh = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * WISP_D;
    const hw = hh * this.camera.aspect;

    /* Composed static arc across the upper-right stage quadrant */
    const arcCount = Math.min(28, count);
    for (let i = 0; i < count; i += 1) {
      const k = i * 3;
      if (i < arcCount) {
        const u = i / Math.max(1, arcCount - 1);
        const angle = -0.35 + u * 1.45;
        const x = hw * (0.12 + 0.42 * Math.cos(angle) - u * 0.14);
        const y = hh * (-0.18 + 0.48 * Math.sin(angle)) + Math.sin(u * 9.0) * 0.05;
        this.wispPositions[k] = x;
        this.wispPositions[k + 1] = y;
        this.wispPositions[k + 2] = -WISP_D + (u - 0.5) * 0.4;
        this.wispAlphas[i] = Math.sin(u * Math.PI) * 0.56;
        this.wispSizes[i] = 0.024 + (1 - Math.abs(u - 0.5) * 2) * 0.022;
      } else {
        this.wispAlphas[i] = 0;
        this.wispSizes[i] = 0;
      }
    }

    const g = this.wispPoints.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
  }

  private updateWisps(dt: number, t: number): void {
    if (!this.wispPoints || !this.wispPositions || !this.wispAlphas || !this.wispSizes) return;
    if (this.reducedMotion) return;

    const list = this.wispList;
    const N = list.length;
    if (N === 0) return;

    const hh = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * WISP_D;
    const planeW = hh * 2 * this.camera.aspect;
    const planeH = hh * 2;
    const scatterScale = clamp(planeH / 2.2, 0.65, 1.6);

    const ptx = this.pointerTargetNdcX * (planeW * 0.5);
    const pty = this.pointerTargetNdcY * (planeH * 0.5);

    if (!this.wispSeen) {
      this.wispEx = this.wispLx = ptx;
      this.wispEy = this.wispLy = pty;
      this.wispSeen = true;
    }

    const lagDamp = 1 - Math.exp(-16 * dt);
    this.wispEx += (ptx - this.wispEx) * lagDamp;
    this.wispEy += (pty - this.wispEy) * lagDamp;

    const dx = this.wispEx - this.wispLx;
    const dy = this.wispEy - this.wispLy;
    const moved = Math.hypot(dx, dy);
    const ang = moved > 1e-5 ? Math.atan2(dy, dx) : 0;

    const spawn = (x: number, y: number, a: number, weak: boolean) => {
      /* Ring-buffer slot must be taken before advancing index */
      const i = this.wispIdx;
      this.wispIdx = (i + 1) % N;
      const slot = list[i]!;
      const k = i * 3;
      const spread = 0.28 * scatterScale;
      this.wispPositions![k] = x + (Math.random() + Math.random() - 1) * spread;
      this.wispPositions![k + 1] = y + (Math.random() + Math.random() - 1) * spread;
      this.wispPositions![k + 2] = -WISP_D + (Math.random() - 0.5) * 0.9;
      slot.life = 0;
      slot.max = (weak ? 2.1 : 1.45) + Math.random() * 1.3;
      slot.vx = -Math.cos(a) * 0.09 + (Math.random() - 0.5) * 0.38;
      slot.vy = -Math.sin(a) * 0.09 + (Math.random() - 0.5) * 0.32 + 0.02;
      slot.sz = (weak ? 0.018 : 0.024) + Math.random() * 0.026;
      slot.ph = Math.random() * TAU;
    };

    this.wispAcc += moved;
    let guard = 0;
    while (this.wispAcc >= WISP_STEP && guard++ < 14) {
      this.wispAcc -= WISP_STEP;
      const frac = moved > 1e-6 ? Math.min(1, (guard * WISP_STEP) / moved) : 0;
      spawn(this.wispLx + dx * frac, this.wispLy + dy * frac, ang, false);
    }

    this.wispIdle += dt;
    if (this.wispIdle > 0.42) {
      this.wispIdle = 0;
      spawn(this.wispEx, this.wispEy, Math.random() * TAU, true);
    }
    this.wispLx = this.wispEx;
    this.wispLy = this.wispEy;

    for (let i = 0; i < N; i += 1) {
      const slot = list[i]!;
      const k = i * 3;
      if (slot.life >= slot.max) {
        this.wispAlphas[i] = 0;
        continue;
      }
      slot.life += dt;
      const u = slot.life / slot.max;
      this.wispPositions[k]! += (slot.vx + Math.sin(t * 1.3 + slot.ph) * 0.17) * dt;
      this.wispPositions[k + 1]! += (slot.vy + Math.cos(t * 1.1 + slot.ph * 1.7) * 0.14) * dt;
      const coast = 1 - 0.5 * dt;
      slot.vx *= coast;
      slot.vy = slot.vy * coast + 0.022 * dt;
      this.wispAlphas[i] = smoothstep(0, 0.12, u) * (1 - smoothstep(0.22, 1, u)) * 0.85;
      this.wispSizes[i] = slot.sz * (1 + u * 0.55);
    }

    const g = this.wispPoints.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aAlpha as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
  }

  public attachStageElement(el: HTMLElement | null): void {
    this.stageTargetEl = el;
    if (!el) return;

    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && target.closest('button, a, [data-interactive-ui]')) return;
      this.handlePointerDown(e, el);
    };
    const onMove = (e: PointerEvent) => this.handlePointerMove(e, el);
    const onUp = (e: PointerEvent) => this.handlePointerUp(e);

    const onEnter = () => {
      this.hoverPaused = true;
    };
    const onLeave = () => {
      this.hoverPaused = false;
      this.setHoveredSubsystem(null);
    };

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerenter', onEnter);
    el.addEventListener('pointerleave', onLeave);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);

    this.cleanupFns.push(() => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerenter', onEnter);
      el.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    });

    this.snapInitialStageFraming();
    if (this.reducedMotion) {
      this.renderFrame(performance.now(), true);
    }
  }

  public attachHudElements(els: {
    stageTop?: HTMLElement | null;
    stageBottom?: HTMLElement | null;
    inspectTop?: HTMLElement | null;
    inspectBottom?: HTMLElement | null;
    inspectCard?: HTMLElement | null;
    inspectRight?: HTMLElement | null;
  }): void {
    this.stageTopEl = els.stageTop ?? null;
    this.stageBottomEl = els.stageBottom ?? null;
    this.inspectTopEl = els.inspectTop ?? null;
    this.inspectBottomEl = els.inspectBottom ?? null;
    this.inspectCardEl = els.inspectCard ?? null;
    this.inspectRightEl = els.inspectRight ?? null;
    this.snapInitialStageFraming();
    if (this.reducedMotion) {
      this.renderFrame(performance.now(), true);
    }
  }

  private snapInitialStageFraming(): void {
    if (this.hasSnappedInitialStage || this.inspectMode || !this.stageTargetEl || this.disposed || this.contextLost) return;
    const w = vpW();
    const h = vpH();
    const framing = this.computeViewportFraming(w, h);
    if (framing.computedFitDist > 0 || Math.abs(framing.desiredOffX) > 0.5 || Math.abs(framing.desiredOffY) > 0.5) {
      this.hasSnappedInitialStage = true;
      this.viewOffX = framing.desiredOffX;
      this.viewOffY = framing.desiredOffY;
      const wp0 = CAM_WAYPOINTS[0]!;
      const basePos = new THREE.Vector3(...wp0.pos);
      const baseTarget = new THREE.Vector3(...wp0.target);
      const baseDist = basePos.distanceTo(baseTarget);
      const nextDist = Math.max(baseDist, framing.computedFitDist);
      if (nextDist > baseDist) {
        basePos.sub(baseTarget).normalize().multiplyScalar(nextDist).add(baseTarget);
      }
      this.currentCamPos.copy(basePos);
      this.currentLookTarget.copy(baseTarget);
      this.currentDistance = nextDist;
      this.renderFrame(performance.now(), true);
    }
  }

  public setHoverPaused(paused: boolean, snapInertia = false): void {
    this.hoverPaused = paused;
    if (paused && snapInertia) {
      this.velYaw = 0;
      this.velPitch = 0;
    }
  }

  public setHoveredSubsystem(id: SubsystemId | null): void {
    if (this.hoveredSubsystem === id) return;
    this.hoveredSubsystem = id;
    if (id && id !== this.lastScanFocusSub) {
      this.lastScanFocusSub = id;
      this.scanFocusPulse = 1.0;
    }
    this.callbacks.onHoverSubsystem?.(id);
    if (this.reducedMotion) this.renderFrame(performance.now(), true);
  }

  public setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled;
    if (this.reducedMotion) this.renderFrame(performance.now(), true);
  }

  public getAutoRotate(): boolean {
    return this.autoRotate;
  }

  public setMode(mode: SentinelMode): void {
    this.mode = mode;
    this.applyModeVisuals();
    if (this.reducedMotion) this.renderFrame(performance.now(), true);
  }

  public setExploded(exploded: boolean): void {
    this.explodedTarget = exploded;
    if (this.reducedMotion) {
      this.currentExplode = exploded ? 1 : 0;
      this.renderFrame(performance.now(), true);
    }
  }

  public setInspectMode(enabled: boolean): void {
    this.inspectMode = enabled;
    this.activePointers.clear();
    this.isDragging = false;
    this.isPinching = false;
    this.didPinch = false;
    this.velYaw = 0;
    this.velPitch = 0;
    this.renderer.domElement.style.pointerEvents = enabled ? 'auto' : 'none';
    if (!enabled) {
      this.userZoomDelta = 0;
      this.userYawOffset = 0;
      this.userPitchOffset = 0;
      this.setHoveredSubsystem(null);
    } else {
      this.scanFocusPulse = 1.0;
    }
    if (this.reducedMotion) this.renderFrame(performance.now(), true);
  }

  public focusSubsystem(id: SubsystemId | null, restoreActPose = true): void {
    this.activeSubsystem = id;
    if (id) {
      const spec = SUBSYSTEM_SPECS[id];
      this.setMode(spec.mode);
      this.userYawOffset = 0;
      this.userPitchOffset = 0;
      this.userZoomDelta = 0;
      this.scanFocusPulse = 1.0;
      this.lastScanFocusSub = id;
    } else if (restoreActPose) {
      this.userYawOffset = 0;
      this.userPitchOffset = 0;
      this.userZoomDelta = 0;
    }
    if (this.reducedMotion) this.renderFrame(performance.now(), true);
  }

  public zoomBy(delta: number): void {
    this.userZoomDelta = clamp(this.userZoomDelta + delta, -2.6, 4.2);
    if (this.reducedMotion) this.renderFrame(performance.now(), true);
  }

  public resetCamera(): void {
    this.activeSubsystem = null;
    this.hoveredSubsystem = null;
    this.userYawOffset = 0;
    this.userPitchOffset = 0;
    this.userZoomDelta = 0;
    this.autoYaw = 0;
    this.velYaw = 0;
    this.velPitch = 0;
    this.callbacks.onSelectSubsystem?.(null);
    if (this.reducedMotion) this.renderFrame(performance.now(), true);
  }

  public setScrollState(scrollProgress: number, actFloat?: number): void {
    this.scrollProgress = clamp(scrollProgress, 0, 1);
    const maxAct = CAM_WAYPOINTS.length - 1;
    this.actFloat = clamp(actFloat ?? this.scrollProgress * maxAct, 0, maxAct);
    if (this.reducedMotion) {
      this.smoothActFloat = this.actFloat;
      this.renderFrame(performance.now(), true);
    }
  }

  public setTelemetryDrive(next: TelemetryDriveState): void {
    this.telemetry = next;
    if (this.reducedMotion) this.renderFrame(performance.now(), true);
  }

  public setQuality(tier: QualityTier): void {
    this.setQualityMode(tier);
  }

  public getQuality(): QualityTier {
    return this.effectiveQuality;
  }

  public setQualityMode(mode: QualityMode): void {
    this.qualityMode = mode;
    this.perfAccMs = 0;
    this.perfFrameCount = 0;

    if (mode === 'auto') {
      const isNarrow = vpW() < 768;
      this.perfScale = 1.0;
      this.autoMsaaDropped = false;
      this.effectiveQuality = isNarrow || this.isCoarsePointer ? 'eco' : 'high';
    } else if (mode === 'high') {
      this.perfScale = 1.0;
      this.autoMsaaDropped = false;
      this.effectiveQuality = 'high';
    } else {
      this.perfScale = 1.0;
      this.autoMsaaDropped = true;
      this.effectiveQuality = 'eco';
    }

    this.applyQualityResources();
    if (this.reducedMotion) this.renderFrame(performance.now(), true);
  }

  public getQualityMode(): QualityMode {
    return this.qualityMode;
  }

  public getPerfStats(): { scale: number; avgFrameMs: number; postEnabled: boolean } {
    return {
      scale: Number(this.perfScale.toFixed(3)),
      avgFrameMs: Number(this.avgFrameMs.toFixed(2)),
      postEnabled: this.isPostActive(),
    };
  }

  public forceFrameSync(): void {
    if (!this.disposed && !this.contextLost) {
      this.smoothActFloat = this.actFloat;
      this.renderFrame(performance.now(), true);
    }
  }

  private isPostActive(): boolean {
    return Boolean(!this.postDisabledByUrl && this.postPipeline && this.postPipeline.isSupported());
  }

  private syncRendererColorPipeline(postActive: boolean): void {
    if (postActive) {
      this.renderer.toneMapping = THREE.NoToneMapping;
      this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    } else {
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    }
  }

  private applyQualityResources(): void {
    const w = vpW();
    const h = vpH();
    const isNarrow = w < 768;
    const dpr = this.getEffectivePixelRatio();

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.particleUniforms.uPixelRatio.value = dpr;
    this.particles.visible = this.effectiveQuality === 'high' || w >= 480;
    this.rig.exhaustPlume.visible = this.effectiveQuality === 'high' || !isNarrow;

    if (this.wispUniforms) {
      this.wispUniforms.uPx.value = this.renderer.domElement.height;
    }

    if (this.postPipeline) {
      const msaa = this.effectiveQuality === 'high' && !this.autoMsaaDropped ? 2 : 0;
      const bloomLevels = this.effectiveQuality === 'high' ? 4 : 2;
      this.postPipeline.setConfig({
        enabled: !this.postDisabledByUrl,
        msaaSamples: msaa,
        bloomLevels,
      });
      this.postPipeline.setSize(this.renderer.domElement.width, this.renderer.domElement.height, msaa);
    }
    this.syncRendererColorPipeline(this.isPostActive());
  }

  private getEffectivePixelRatio(): number {
    const raw = window.devicePixelRatio || 1;
    const baseCap =
      this.effectiveQuality === 'eco' ? Math.min(raw, 1.25) : Math.min(raw, vpW() < 768 ? 1.5 : 2);
    return Math.max(0.75, baseCap * this.perfScale);
  }

  private sampleTourWaypoint(actFloat: number): {
    fov: number;
    explode: number;
    gridOpacity: number;
    fogDensity: number;
    bloomBoost: number;
  } {
    const maxIdx = CAM_WAYPOINTS.length - 1;
    const clamped = clamp(actFloat, 0, maxIdx);
    const idx0 = Math.floor(clamped);
    const idx1 = Math.min(maxIdx, idx0 + 1);
    const rawT = clamped - idx0;
    const t = rawT * rawT * (3 - 2 * rawT);
    const a = CAM_WAYPOINTS[idx0]!;
    const b = CAM_WAYPOINTS[idx1]!;

    return {
      fov: THREE.MathUtils.lerp(a.fov, b.fov, t),
      explode: THREE.MathUtils.lerp(a.explode, b.explode, t),
      gridOpacity: THREE.MathUtils.lerp(a.gridOpacity, b.gridOpacity, t),
      fogDensity: THREE.MathUtils.lerp(a.fogDensity, b.fogDensity, t),
      bloomBoost: THREE.MathUtils.lerp(a.bloomBoost, b.bloomBoost, t),
    };
  }

  private applyModeVisuals(): void {
    const style = MODE_STYLES[this.mode];
    this.accentLight.color.setHex(style.coreColor);
    this.accentLight.intensity = style.accentIntensity;
    this.rig.outerRingMat.emissive.setHex(style.ringColor);
    this.rig.gpuDieUniforms.uColor.value.setHex(style.coreColor);
    this.rig.shieldUniforms.uColor.value.setHex(this.mode === 'security' ? 0x32d74b : style.coreColor);
    this.rig.scanBeamUniforms.uColor.value.setHex(style.coreColor);
    this.gridUniforms.uColor.value.setHex(style.coreColor);
    this.particleUniforms.uTint.value.setHex(style.coreColor);

    const cpuAccentHex = this.mode === 'overview' ? 0x38bdf8 : style.coreColor;
    for (const chip of this.rig.cpuCoreMeshes) {
      const mat = chip.material as THREE.MeshStandardMaterial;
      mat.emissive.setHex(cpuAccentHex);
    }
  }

  private bindEvents(): void {
    const canvas = this.renderer.domElement;

    const onResize = () => {
      if (this.disposed || this.contextLost) return;
      const w = vpW();
      const h = vpH();
      if (this.qualityMode === 'auto') {
        const nextAutoTier: QualityTier = w < 768 || this.isCoarsePointer ? 'eco' : 'high';
        if (!this.autoMsaaDropped) {
          this.effectiveQuality = nextAutoTier;
        }
      }
      this.applyQualityResources();
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      if (this.reducedMotion) {
        if (this.isFinePointer) this.populateStaticReducedMotionWisps();
        this.renderFrame(performance.now(), true);
      }
    };
    window.addEventListener('resize', onResize);

    const onCanvasDown = (e: PointerEvent) => {
      if (!this.inspectMode) return;
      this.handlePointerDown(e, canvas);
    };
    const onCanvasMove = (e: PointerEvent) => {
      if (!this.inspectMode) return;
      this.handlePointerMove(e, canvas);
    };
    const onCanvasUp = (e: PointerEvent) => {
      if (!this.inspectMode) return;
      this.handlePointerUp(e);
    };
    const onCanvasWheel = (e: WheelEvent) => {
      if (!this.inspectMode) return;
      e.preventDefault();
      this.zoomBy(e.deltaY * 0.003);
    };

    const onGlobalPointer = (e: PointerEvent) => {
      const w = vpW();
      const h = vpH();
      const ndcX = (e.clientX / w) * 2 - 1;
      const ndcY = -((e.clientY / h) * 2 - 1);
      this.pointerTargetNdcX = ndcX;
      this.pointerTargetNdcY = ndcY;

      if (this.hoverPaused || this.isDragging || this.isPinching) return;
      this.parallaxX = ndcX;
      this.parallaxY = -ndcY;
    };

    const onVisibility = () => {
      if (document.hidden) {
        this.stopLoop();
      } else if (!this.reducedMotion && !this.disposed && !this.contextLost) {
        this.lastFrameTime = performance.now();
        this.startLoop();
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      this.contextLost = true;
      this.stopLoop();
      canvas.style.display = 'none';
      this.callbacks.onContextLost?.();
    };

    const onContextRestored = () => {
      this.contextLost = false;
      canvas.style.display = 'block';
      this.applyQualityResources();
      this.callbacks.onContextRestored?.();
      this.lastFrameTime = performance.now();
      this.renderFrame(this.lastFrameTime, true);
      if (!this.reducedMotion && !this.disposed) {
        this.startLoop();
      }
    };

    canvas.addEventListener('pointerdown', onCanvasDown);
    canvas.addEventListener('pointermove', onCanvasMove);
    canvas.addEventListener('wheel', onCanvasWheel, { passive: false });
    canvas.addEventListener('webglcontextlost', onContextLost);
    canvas.addEventListener('webglcontextrestored', onContextRestored);
    window.addEventListener('pointerup', onCanvasUp);
    window.addEventListener('pointercancel', onCanvasUp);
    window.addEventListener('pointermove', onGlobalPointer, { passive: true });
    document.addEventListener('visibilitychange', onVisibility);

    this.cleanupFns.push(() => {
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('pointerdown', onCanvasDown);
      canvas.removeEventListener('pointermove', onCanvasMove);
      canvas.removeEventListener('wheel', onCanvasWheel);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      window.removeEventListener('pointerup', onCanvasUp);
      window.removeEventListener('pointercancel', onCanvasUp);
      window.removeEventListener('pointermove', onGlobalPointer);
      document.removeEventListener('visibilitychange', onVisibility);
    });
  }

  private handlePointerDown(e: PointerEvent, captureEl: HTMLElement): void {
    this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      captureEl.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without pointer capture support
    }

    if (this.activePointers.size === 1) {
      this.isDragging = true;
      this.isPinching = false;
      this.didPinch = false;
      this.dragDist = 0;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    } else if (this.activePointers.size >= 2) {
      this.isPinching = true;
      this.didPinch = true;
      this.velYaw = 0;
      this.velPitch = 0;
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
    }
  }

  private handlePointerMove(e: PointerEvent, targetEl: HTMLElement): void {
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (this.activePointers.size >= 2) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
      const delta = this.lastPinchDist - dist;
      this.lastPinchDist = dist;
      this.zoomBy(delta * 0.016);
      return;
    }

    if (this.isDragging && !this.isPinching) {
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.dragDist += Math.hypot(dx, dy);
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      const rotX = dx * 0.0085;
      const rotY = dy * 0.0065;
      this.userYawOffset -= rotX;
      this.userPitchOffset = clamp(this.userPitchOffset + rotY, -0.42, 0.75);
      this.velYaw = -rotX * 0.45;
      this.velPitch = rotY * 0.35;
      if (this.reducedMotion) this.renderFrame(performance.now(), true);
      return;
    }

    // Raycast hover detection on 3D hardware parts
    const hit = this.pickSubsystem(e.clientX, e.clientY);
    targetEl.style.cursor = hit ? 'pointer' : 'grab';
    this.setHoveredSubsystem(hit);
  }

  private handlePointerUp(e: PointerEvent): void {
    this.activePointers.delete(e.pointerId);

    if (this.isPinching && this.activePointers.size === 1) {
      const remaining = Array.from(this.activePointers.values())[0]!;
      this.lastPointerX = remaining.x;
      this.lastPointerY = remaining.y;
      this.isPinching = false;
      this.isDragging = true;
      return;
    }

    if (this.activePointers.size === 0) {
      const shouldPick = this.isDragging && !this.didPinch && this.dragDist < 7;
      this.isDragging = false;
      this.isPinching = false;
      this.didPinch = false;
      if (shouldPick) {
        const hit = this.pickSubsystem(e.clientX, e.clientY);
        if (hit) {
          this.focusSubsystem(hit);
          this.callbacks.onSelectSubsystem?.(hit);
        }
      }
    }
  }

  private pickSubsystem(clientX: number, clientY: number): SubsystemId | null {
    const w = vpW();
    const h = vpH();
    this.pointerNdc.x = (clientX / w) * 2 - 1;
    this.pointerNdc.y = -(clientY / h) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.rig.interactiveMeshes, false);
    for (const hit of hits) {
      const id = hit.object.userData.subsystemId as SubsystemId | undefined;
      if (id) return id;
    }
    return null;
  }

  private startLoop(): void {
    if (this.rafId !== null || this.contextLost) return;
    const tick = (now: number) => {
      if (this.disposed || this.contextLost) return;
      this.renderFrame(now, false);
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

  private stepAdaptiveGovernor(rawMs: number, elapsedSec: number): void {
    if (this.qualityMode !== 'auto' || this.reducedMotion || elapsedSec <= 2.2) return;
    if (rawMs <= 0 || rawMs > 900) return;

    this.perfAccMs += Math.min(rawMs, 250);
    this.perfFrameCount += 1;

    if (this.perfFrameCount >= 40 || this.perfAccMs > 900) {
      const avgMs = this.perfAccMs / this.perfFrameCount;
      this.avgFrameMs = avgMs;
      this.perfAccMs = 0;
      this.perfFrameCount = 0;

      if (avgMs > 23.0 && this.perfScale > 0.55) {
        this.perfScale = Math.max(0.55, this.perfScale * (avgMs > 50 ? 0.64 : 0.85));
        this.autoMsaaDropped = true;
        this.effectiveQuality = 'eco';
        this.applyQualityResources();
      } else if (avgMs < 13.8 && this.perfScale < 1.0) {
        this.perfScale = Math.min(1.0, this.perfScale + 0.08);
        if (this.perfScale >= 0.98 && vpW() >= 768 && !this.isCoarsePointer) {
          this.autoMsaaDropped = false;
          this.effectiveQuality = 'high';
        }
        this.applyQualityResources();
      }
    }
  }

  private renderFrame(now: number, immediate: boolean): void {
    if (this.contextLost) return;
    const rawMs = Math.max(0, now - this.lastFrameTime);
    const dt = Math.min(0.05, Math.max(0.001, rawMs * 0.001));
    this.lastFrameTime = now;
    const t = (now - this.startTime) * 0.001;

    if (!immediate) {
      this.stepAdaptiveGovernor(rawMs, t);
    }

    const style = MODE_STYLES[this.mode];
    const damp = immediate || this.reducedMotion ? 1 : 1 - Math.exp(-9.2 * dt);
    const scrollDamp = immediate || this.reducedMotion ? 1 : 1 - Math.exp(-8.8 * dt);

    this.smoothActFloat += (this.actFloat - this.smoothActFloat) * scrollDamp;
    const wp = this.sampleTourWaypoint(this.smoothActFloat);

    // Exploded View Strata Separation
    const targetExplode = this.explodedTarget ? 1.0 : this.inspectMode ? 0.16 : wp.explode;
    this.currentExplode += (targetExplode - this.currentExplode) * damp;
    this.rig.baseLayer.position.y = -this.currentExplode * 0.56;
    this.rig.pcbLayer.position.y = -this.currentExplode * 0.1;
    this.rig.siliconLayer.position.y = this.currentExplode * 0.42;
    this.rig.coolingLayer.position.y = this.currentExplode * 0.92;
    this.rig.shieldLayer.position.y = this.currentExplode * 0.52;

    // Inertia damping when user releases orbit drag
    if (!this.isDragging && !this.isPinching) {
      const decay = Math.pow(0.06, dt);
      this.userYawOffset += this.velYaw * (dt * 60);
      this.userPitchOffset = clamp(this.userPitchOffset + this.velPitch * (dt * 60), -0.42, 0.75);
      this.velYaw *= decay;
      this.velPitch *= decay;
    }

    // Idle auto-yaw drift
    if (
      !immediate &&
      !this.reducedMotion &&
      this.autoRotate &&
      !this.isDragging &&
      !this.isPinching &&
      !this.activeSubsystem &&
      !this.hoverPaused
    ) {
      this.autoYaw += dt * 0.085;
    }

    // Dynamic viewport framing across Desktop, Tablet, Portrait & Landscape Mobile
    const w = vpW();
    const h = vpH();
    const { desiredOffX, desiredOffY, computedFitDist } = this.computeViewportFraming(w, h);

    this.viewOffX += (desiredOffX - this.viewOffX) * damp;
    this.viewOffY += (desiredOffY - this.viewOffY) * damp;

    if (Math.abs(this.viewOffX) > 0.25 || Math.abs(this.viewOffY) > 0.25) {
      this.camera.setViewOffset(w, h, this.viewOffX, this.viewOffY, w, h);
    } else {
      this.camera.clearViewOffset();
    }

    // Sample Catmull-Rom Scroll Curve (with hero auto-yaw + gentle parallax)
    const maxAct = CAM_WAYPOINTS.length - 1;
    const curveU = clamp(this.smoothActFloat / maxAct, 0, 1);
    this.curvePos.getPoint(curveU, this.tourPosVec);
    this.curveTarget.getPoint(curveU, this.tourTargetVec);
    this.tourTargetVec.y += this.currentExplode * 0.22;

    const orbitOverrideActive =
      this.inspectMode ||
      Boolean(this.activeSubsystem) ||
      this.isDragging ||
      this.isPinching ||
      Math.abs(this.userYawOffset) >= 0.001 ||
      Math.abs(this.userPitchOffset) >= 0.001 ||
      Math.abs(this.userZoomDelta) >= 0.001;

    let goalFov = wp.fov;

    if (!orbitOverrideActive) {
      // Tour Mode: Catmull-Rom path + gentle idle yaw on hero + subtle parallax
      this.goalTargetVec.copy(this.tourTargetVec);
      this.orbitOffsetVec.subVectors(this.tourPosVec, this.tourTargetVec);

      const tourDist = this.orbitOffsetVec.length();
      const baseYaw = Math.atan2(this.orbitOffsetVec.x, this.orbitOffsetVec.z);
      const basePitch = Math.asin(clamp((this.orbitOffsetVec.y - 0.16) / Math.max(0.01, tourDist), -0.95, 0.95));

      // Keep spherical trackers synced to tour pose for zero-snap drag hand-off
      this.currentYaw = baseYaw;
      this.currentPitch = basePitch;
      this.currentDistance = tourDist;

      const heroWeight = 1 - smoothstep(0.6, 2.2, this.smoothActFloat) * 0.65;
      const idleYaw = this.autoYaw * heroWeight;
      this.orbitOffsetVec.applyAxisAngle(THREE.Object3D.DEFAULT_UP, idleYaw);

      const parScale = 1 - smoothstep(0, 1.8, this.smoothActFloat) * 0.55;
      this.goalPosVec.copy(this.goalTargetVec).add(this.orbitOffsetVec);
      this.goalPosVec.x += this.parallaxX * 0.34 * parScale;
      this.goalPosVec.y += this.parallaxY * 0.18 * parScale;
      this.goalTargetVec.x -= this.parallaxX * 0.09 * parScale;
    } else {
      // Orbit / Subsystem Focus / 3D Lab Mode: spherical orbit damped smoothly in world space
      let baseYaw: number;
      let basePitch: number;
      let baseDist: number;

      if (this.activeSubsystem) {
        const spec = SUBSYSTEM_SPECS[this.activeSubsystem];
        baseYaw = spec.focusYaw;
        basePitch = spec.focusPitch;
        baseDist = spec.focusDistance;
      } else {
        this.orbitOffsetVec.subVectors(this.tourPosVec, this.tourTargetVec);
        baseDist = Math.max(4.5, this.orbitOffsetVec.length());
        baseYaw = Math.atan2(this.orbitOffsetVec.x, this.orbitOffsetVec.z);
        basePitch = Math.asin(clamp((this.orbitOffsetVec.y - 0.16) / baseDist, -0.95, 0.95));
      }

      const goalYaw = baseYaw + this.userYawOffset + (this.activeSubsystem ? 0 : this.autoYaw) + this.parallaxX * 0.09;
      const goalPitch = clamp(basePitch + this.userPitchOffset - this.parallaxY * 0.055, 0.04, 1.22);
      const effectiveBaseDist = Math.max(baseDist, computedFitDist);
      const goalDist = clamp(effectiveBaseDist + this.userZoomDelta, 3.9, 20.0);

      this.currentYaw += (goalYaw - this.currentYaw) * damp;
      this.currentPitch += (goalPitch - this.currentPitch) * damp;
      this.currentDistance += (goalDist - this.currentDistance) * damp;

      const cosP = Math.cos(this.currentPitch);
      this.goalPosVec.set(
        Math.sin(this.currentYaw) * cosP * this.currentDistance,
        Math.sin(this.currentPitch) * this.currentDistance + 0.32,
        Math.cos(this.currentYaw) * cosP * this.currentDistance,
      );
      this.goalTargetVec.set(0, 0.32 + this.currentExplode * 0.28, -0.14);
      goalFov = this.inspectMode ? 39 : wp.fov;
    }

    // Apply #hero-stage angular fit pullback OR portrait aspectFix pullback so rig never clips horizontally
    if (computedFitDist > 0) {
      const curDist = this.goalPosVec.distanceTo(this.goalTargetVec);
      if (computedFitDist > curDist) {
        this.pullDirVec.subVectors(this.goalPosVec, this.goalTargetVec).normalize();
        this.goalPosVec.copy(this.goalTargetVec).addScaledVector(this.pullDirVec, computedFitDist);
      }
    } else {
      const nf = clamp((1.62 - w / h) / 1.05, 0, 1);
      if (nf > 0) {
        this.pullDirVec.subVectors(this.goalPosVec, this.goalTargetVec).normalize();
        this.goalPosVec.addScaledVector(this.pullDirVec, nf * 3.6);
        this.goalPosVec.y += nf * 0.55;
        goalFov *= 1 + nf * 0.25;
      }
    }

    // Smooth world-space camera position, target & FOV damping (zero snaps)
    this.currentCamPos.lerp(this.goalPosVec, damp);
    this.currentLookTarget.lerp(this.goalTargetVec, damp);
    this.currentFov += (goalFov - this.currentFov) * damp;

    this.camera.position.copy(this.currentCamPos);
    this.camera.lookAt(this.currentLookTarget);
    if (Math.abs(this.camera.fov - this.currentFov) > 0.001) {
      this.camera.fov = this.currentFov;
      this.camera.updateProjectionMatrix();
    }

    // Smooth atmospheric fog density & mode lighting
    const targetFog = this.inspectMode ? 0.024 : wp.fogDensity;
    this.fog.density += (targetFog - this.fog.density) * damp;

    // Telemetry-driven animations
    const cpuNorm = clamp(this.telemetry.cpuPercent / 100, 0.05, 1);
    const gpuNorm = this.telemetry.dgpuSleep ? 0.03 : clamp(this.telemetry.gpuPercent / 100, 0.05, 1);
    const thermNorm = clamp((this.telemetry.gpuTempC - 40) / 48, 0, 1);

    // Update 16 CPU cores individually with restrained satin-silicon rim glow
    this.rig.cpuCoreMeshes.forEach((chip, idx) => {
      const mat = chip.material as THREE.MeshStandardMaterial;
      const spreadVal = (this.telemetry.coreSpread[idx % this.telemetry.coreSpread.length] ?? 15) / 100;
      const pulse = this.reducedMotion ? 0.65 : 0.65 + 0.35 * Math.sin(t * (2.0 + cpuNorm * 3.8) + idx * 0.55);
      mat.emissiveIntensity = 0.05 + spreadVal * 0.34 * pulse;
      chip.scale.y = 0.92 + spreadVal * 0.25;
    });

    // GPU lithography shader & D3cold sleep
    this.rig.gpuDieUniforms.uTime.value = t;
    this.rig.gpuDieUniforms.uLoad.value = gpuNorm;

    // Animated PCB Bus Flow Conduits & Elevated Telemetry Data-Link Arcs
    for (const busU of this.rig.busUniforms) {
      busU.uTime.value = t;
      busU.uSpeed.value = 0.7 + cpuNorm * 2.1 + gpuNorm * 1.1;
      busU.uIntensity.value = this.telemetry.dgpuSleep ? 0.42 : 0.65 + cpuNorm * 0.45;
    }
    for (const arcU of this.rig.telemetryArcUniforms) {
      arcU.uTime.value = t;
      arcU.uSpeed.value = 0.85 + cpuNorm * 1.45;
      arcU.uIntensity.value = this.telemetry.dgpuSleep ? 0.36 : 0.52 + cpuNorm * 0.38;
    }

    // Optical Laser Scan Sweep across hardware assembly
    this.rig.scanBeamUniforms.uTime.value = t;
    if (this.reducedMotion) {
      this.rig.scanBeamUniforms.uIntensity.value = 0;
    } else {
      this.scanFocusPulse = Math.max(0, this.scanFocusPulse - dt * 0.55);
      const periodicCycle = t % 9.5;
      const periodicProgress = periodicCycle < 1.8 ? periodicCycle / 1.8 : 0;
      const periodicIntensity = periodicCycle < 1.8 ? 0.22 : 0;
      if (this.scanFocusPulse > 0.01) {
        this.rig.scanBeamUniforms.uProgress.value = 1 - this.scanFocusPulse;
        this.rig.scanBeamUniforms.uIntensity.value = 0.45;
      } else {
        this.rig.scanBeamUniforms.uProgress.value = periodicProgress;
        this.rig.scanBeamUniforms.uIntensity.value = periodicIntensity;
      }
      this.rig.scanBeamMesh.position.y = 0.16 + this.currentExplode * 0.32;
    }

    // Copper heatpipe subtle brushed metallic thermal sheen
    this.rig.heatpipeMat.emissive.setRGB(0.14 + thermNorm * 0.36, 0.04 + thermNorm * 0.12, 0.01);
    this.rig.heatpipeMat.emissiveIntensity = 0.06 + thermNorm * 0.42;

    // NVMe & WLAN & Battery activity LEDs
    this.rig.nvmeBarMat.emissiveIntensity = 0.38 + 0.42 * (0.5 + 0.5 * Math.sin(t * 3.8));
    this.rig.wlanLedMat.emissiveIntensity = 0.38 + 0.42 * (0.5 + 0.5 * Math.cos(t * 2.9));
    this.rig.batteryLedMat.emissiveIntensity = this.telemetry.dgpuSleep ? 0.72 : 0.44;

    // Spinning axial fan + thermal exhaust plume proportional to fanRpmRatio & temperature
    if (!this.reducedMotion) {
      this.fanAngle += dt * (2.5 + this.telemetry.fanRpmRatio * 20.0);
      this.rig.fanRotor.rotation.y = -this.fanAngle;

      this.rig.rings[0]!.rotation.z = t * style.ringSpeed;
      if (this.rig.rings[1]) {
        this.rig.rings[1].rotation.z = -t * style.ringSpeed * 0.68;
      }

      if (this.rig.exhaustPlume.visible) {
        const pos = this.rig.exhaustPositions;
        const seeds = this.rig.exhaustSeeds;
        const speed = 0.55 + this.telemetry.fanRpmRatio * 1.85;
        for (let i = 0; i < seeds.length; i += 1) {
          const life = (t * speed * 0.65 + seeds[i]!) % 1;
          pos[i * 3] = -0.52 + seeds[i]! * 1.04 + Math.sin(t * 2.2 + i) * 0.06;
          pos[i * 3 + 1] = 1.32 + life * (0.44 + thermNorm * 0.42);
          pos[i * 3 + 2] = -0.92 - life * (0.36 + this.telemetry.fanRpmRatio * 0.48);
        }
        (this.rig.exhaustPlume.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
        this.rig.exhaustMat.color.setRGB(0.28 + thermNorm * 0.72, 0.72 - thermNorm * 0.25, 0.96 - thermNorm * 0.76);
        this.rig.exhaustMat.opacity = 0.22 + this.telemetry.fanRpmRatio * 0.52;
      }
    }

    // Ring & Shield Dome scale + opacity transitions
    const curScale = this.rig.rings[0]!.scale.x;
    const goalRingScale = style.shieldScale + this.currentExplode * 0.12;
    this.rig.rings[0]!.scale.setScalar(curScale + (goalRingScale - curScale) * damp);

    this.rig.shieldUniforms.uTime.value = t;
    const curShieldOp = this.rig.shieldUniforms.uOpacity.value;
    const goalShieldOp = this.activeSubsystem === 'shield' ? 0.62 : style.shieldOpacity;
    this.rig.shieldUniforms.uOpacity.value = curShieldOp + (goalShieldOp - curShieldOp) * damp;

    // Volumetric Atmospheric Haze Drift (deep charcoal slate + warm copper horizon)
    for (const haze of this.hazePlanes) {
      if (!this.reducedMotion) {
        haze.mesh.position.x = haze.basePos.x + Math.sin(t * 0.16 + haze.phase) * 0.28;
        haze.mesh.position.y = haze.basePos.y + Math.cos(t * 0.12 + haze.phase) * 0.16;
      }
      haze.mat.opacity = haze.baseOpacity * (this.inspectMode ? 0.62 : 1.0);
    }

    // Interactive Hover / Focus Halo Ring on 3D Hardware
    const haloSub = this.hoveredSubsystem ?? this.activeSubsystem;
    this.rig.root.updateMatrixWorld(true);
    if (haloSub) {
      const anchor = this.rig.subsystemAnchors[haloSub];
      anchor.getWorldPosition(this.haloWorldVec);
      this.rig.focusHalo.position.lerp(this.haloWorldVec, damp);
      this.rig.focusHaloMat.color.set(SUBSYSTEM_SPECS[haloSub].accentHex);
      const pulse = this.reducedMotion ? 0.55 : 0.45 + 0.25 * Math.sin(t * 4.5);
      this.rig.focusHaloMat.opacity += (pulse - this.rig.focusHaloMat.opacity) * damp;
      const haloScale = haloSub === 'shield' ? 2.6 : 1.0 + Math.sin(t * 3.0) * 0.08;
      this.rig.focusHalo.scale.setScalar(haloScale);
    } else {
      this.rig.focusHaloMat.opacity += (0 - this.rig.focusHaloMat.opacity) * damp;
    }

    // Telemetry Grid & Particle uniforms + Monumental Hero Wordmark + Horizon Aperture
    this.gridUniforms.uTime.value = t;
    this.gridUniforms.uPulseStrength.value = wp.gridOpacity * (0.45 + cpuNorm * 0.45);
    this.particleUniforms.uTime.value = t;
    this.particleUniforms.uSpeed.value = 0.45 + cpuNorm * 0.85;
    this.particles.rotation.y = t * 0.016 + this.scrollProgress * 0.65;

    // Keep SkyDome anchored at camera & Horizon Ridge softly drifting below eye horizon
    this.skyDome.position.copy(this.camera.position);
    this.horizonRidgeMesh.position.x = this.camera.position.x * 0.22;

    this.apertureMesh.quaternion.copy(this.camera.quaternion);
    const apMat = this.apertureMesh.material as THREE.MeshBasicMaterial;
    const vaultDim = 1 - smoothstep(3.2, 4.9, this.smoothActFloat) * 0.42;
    apMat.opacity = (this.inspectMode ? 0.52 : 0.96 * vaultDim) * (0.94 + 0.06 * Math.sin(t * 0.65));
    this.apertureLight.intensity = ((this.mode === 'thermal' ? 3.2 : 2.35) + thermNorm * 0.95) * (0.76 + 0.24 * vaultDim);

    const wordFade = this.inspectMode ? 0 : 1 - smoothstep(0.08, 0.78, this.smoothActFloat);
    const wordIntro = immediate || this.reducedMotion ? 1 : clamp((t - 0.05) / 1.15, 0, 1);
    const easedWordIntro = 1 - Math.pow(1 - wordIntro, 3);
    const narrowMobile = vpW() < 680;
    this.wordmarkGroup.position.y = narrowMobile ? 0.72 : 0.94;
    this.wordmarkGroup.lookAt(this.camera.position.x, this.wordmarkGroup.position.y, this.camera.position.z);
    const wordPeak = narrowMobile ? 0.74 : 0.88;
    this.wordmarkGlyphs.forEach((glyph, idx) => {
      const m = glyph.material as THREE.MeshBasicMaterial;
      const staggered = immediate || this.reducedMotion ? 1 : clamp((wordIntro - idx * 0.12) / 0.7, 0, 1);
      const easeStagger = 1 - Math.pow(1 - staggered, 3);
      glyph.position.y = (glyph.userData.baseY as number) - (1 - easeStagger) * 1.45;
      m.opacity = easeStagger * easedWordIntro * wordFade * wordPeak;
      glyph.visible = m.opacity > 0.008;
    });

    // Plane-1 Foreground Framing Louvers glide down/out gently on scroll & parallax with cursor
    const fgHide = this.inspectMode ? 1 : smoothstep(0.04, 0.62, this.smoothActFloat);
    this.foregroundFrameGroup.visible = !this.inspectMode && fgHide < 0.98 && !narrowMobile;
    if (this.foregroundFrameGroup.visible) {
      this.foregroundFrameGroup.position.set(
        -this.parallaxX * 0.14,
        -fgHide * 1.45 - this.parallaxY * 0.06,
        0,
      );
    }

    // Camera-Space Pointer Telemetry Wisps
    if (this.isFinePointer) {
      this.updateWisps(dt, t);
    }

    // Render Scene through HalfFloat Post-Processing Pipeline (or fallback ACES)
    const target = this.isPostActive() ? this.postPipeline?.getSceneTarget() ?? null : null;
    this.syncRendererColorPipeline(target !== null);

    if (target && this.postPipeline) {
      const fadeIn = immediate || this.reducedMotion ? 1 : clamp((now - this.startTime) / 600, 0, 1);
      const bloomBoost = wp.bloomBoost * (this.activeSubsystem ? 1.08 : 1.0);
      this.renderer.setRenderTarget(target);
      this.renderer.clear();
      this.renderer.render(this.scene, this.camera);
      this.postPipeline.renderComposite(t, fadeIn, bloomBoost);
    } else {
      this.renderer.setRenderTarget(null);
      this.renderer.render(this.scene, this.camera);
    }

    // Eye-Space Gated 3D Subsystem Anchor Projection to 2D Coordinates
    if (this.callbacks.onHotspotsProjected) {
      this.camera.updateMatrixWorld(true);
      this.rig.root.updateMatrixWorld(true);
      const projected: HotspotProjection[] = [];
      (Object.keys(this.rig.subsystemAnchors) as SubsystemId[]).forEach((id) => {
        const anchor = this.rig.subsystemAnchors[id];
        anchor.getWorldPosition(this.tempVec);
        this.eyeVec.copy(this.tempVec).applyMatrix4(this.camera.matrixWorldInverse);
        const eyeZ = this.eyeVec.z;
        if (eyeZ >= 0) {
          projected.push({ id, x: -999, y: -999, visible: false });
          return;
        }
        this.tempVec.project(this.camera);
        const visible =
          eyeZ < 0 &&
          Math.abs(this.tempVec.x) <= 1.08 &&
          Math.abs(this.tempVec.y) <= 1.08 &&
          this.tempVec.z >= -1 &&
          this.tempVec.z <= 1;
        const px = (this.tempVec.x * 0.5 + 0.5) * w;
        const py = (-this.tempVec.y * 0.5 + 0.5) * h;
        projected.push({ id, x: px, y: py, visible });
      });
      this.callbacks.onHotspotsProjected(projected);
    }
  }

  private computeViewportFraming(w: number, h: number): {
    desiredOffX: number;
    desiredOffY: number;
    computedFitDist: number;
  } {
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5));
    let desiredOffX = 0;
    let desiredOffY = 0;
    let computedFitDist = 0;

    if (!this.inspectMode && this.stageTargetEl) {
      const rect = this.stageTargetEl.getBoundingClientRect();
      if (rect.width > 120 && rect.height > 120 && rect.bottom > 68 && rect.top < h - 20) {
        let topInset = 44;
        if (this.stageTopEl) {
          const topRect = this.stageTopEl.getBoundingClientRect();
          if (topRect.height > 0) {
            topInset = Math.max(32, topRect.bottom - rect.top + 8);
          }
        }
        let bottomInset = 50;
        if (this.stageBottomEl) {
          const botRect = this.stageBottomEl.getBoundingClientRect();
          if (botRect.height > 0) {
            bottomInset = Math.max(40, rect.bottom - botRect.top + 8);
          }
        }
        const openH = Math.max(120, rect.height - topInset - bottomInset);
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + topInset + openH * 0.5;
        const exitFrac = clamp((rect.bottom - 70) / 150, 0, 1);
        const enterFrac = clamp((h - 20 - rect.top) / 100, 0, 1);
        const blend = Math.min(exitFrac, enterFrac);

        desiredOffX = (w * 0.5 - cx) * blend;
        desiredOffY = (h * 0.5 - cy) * blend;

        // Exact angular fit for the rig inside #hero-stage open window across all aspect ratios
        const pxPerUnitMax = Math.min((rect.width * 0.82) / 4.85, (openH * 0.84) / 3.45);
        const fitDist = h / (2 * tanHalfFov * Math.max(24, pxPerUnitMax));
        computedFitDist = fitDist * (1 + this.currentExplode * 0.12) * blend;
      }
    } else if (this.inspectMode) {
      const isCompactH = h <= 540;
      const isNarrowW = w <= 640;
      let topSafe = isNarrowW ? 76 : isCompactH ? 42 : 68;
      if (this.inspectTopEl) {
        const topRect = this.inspectTopEl.getBoundingClientRect();
        if (topRect.height > 0) {
          topSafe = Math.max(38, topRect.bottom + 8);
        }
      }

      const botRect = this.inspectBottomEl?.getBoundingClientRect();
      const cardRect = this.inspectCardEl?.getBoundingClientRect();
      const rightRect = this.inspectRightEl?.getBoundingClientRect();

      let bottomSafe = isNarrowW ? 168 : isCompactH ? 108 : w <= 960 ? 150 : 134;
      let leftSafe = 16;

      if (isNarrowW && botRect && botRect.height > 0) {
        bottomSafe = Math.max(120, h - botRect.top + 8);
      } else if (isCompactH) {
        const cardH = cardRect?.height ?? 0;
        if (cardRect && cardH > 145 && cardRect.right < w * 0.56) {
          leftSafe = cardRect.right + 10;
          bottomSafe = rightRect && rightRect.height > 0 ? Math.max(76, h - rightRect.top + 8) : 84;
        } else {
          const cardClear = cardRect && cardH > 0 ? h - cardRect.top + 8 : 104;
          const rightClear = rightRect && rightRect.height > 0 ? h - rightRect.top + 8 : 78;
          bottomSafe = Math.max(84, Math.max(cardClear, rightClear));
        }
      } else if (w <= 960 && botRect && botRect.height > 0) {
        bottomSafe = Math.max(130, h - botRect.top + 8);
      } else if (rightRect && rightRect.height > 0) {
        const rightClear = h - rightRect.top + 8;
        const cardClear = cardRect && cardRect.height > 0 && cardRect.height < 140 ? h - cardRect.top + 8 : 134;
        bottomSafe = Math.max(110, Math.max(rightClear, cardClear));
      }

      const openW = Math.max(200, w - leftSafe - 16);
      const availW = openW * (w > 1024 ? 0.8 : isNarrowW ? 0.84 : 0.88);
      const availH = Math.max(140, h - topSafe - bottomSafe);
      const safeCenterX = leftSafe + openW * 0.5;
      const safeCenterY = topSafe + availH * 0.5;

      desiredOffX = leftSafe > 24 ? w * 0.5 - safeCenterX : w > 1024 ? -w * 0.055 : 0;
      desiredOffY = h * 0.5 - safeCenterY;

      const pxPerUnitMax = Math.min(availW / 4.9, availH / 3.75);
      computedFitDist = (h / (2 * tanHalfFov * Math.max(24, pxPerUnitMax))) * (1 + this.currentExplode * 0.14);
      if (this.activeSubsystem && w >= 960 && h > 540) {
        computedFitDist *= 0.9;
      }
    } else if (w < 768) {
      const heroBias = 1 - smoothstep(0.0, 0.75, this.smoothActFloat);
      desiredOffY = h > 540 ? -h * 0.115 * heroBias : 0;
      const pxPerUnitMax = (w * 0.78) / 5.4;
      computedFitDist = h / (2 * tanHalfFov * Math.max(24, pxPerUnitMax));
    } else {
      const heroBias = 1 - smoothstep(0.0, 0.85, this.smoothActFloat);
      if (w <= 1040) {
        desiredOffX = -w * 0.04 * heroBias;
        desiredOffY = (h > 540 ? -h * 0.175 : 0) * heroBias;
        const pxPerUnitMax = (w * 0.62) / 5.4;
        computedFitDist = (h / (2 * tanHalfFov * Math.max(24, pxPerUnitMax))) * heroBias;
      } else {
        desiredOffX = (w > 1080 ? -w * 0.145 : -w * 0.115) * heroBias;
        desiredOffY = (h > 540 ? h * 0.025 : 0) * heroBias;
      }
    }

    return { desiredOffX, desiredOffY, computedFitDist };
  }

  public dispose(): void {
    this.disposed = true;
    this.stopLoop();
    for (const fn of this.cleanupFns) fn();
    this.cleanupFns = [];

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.Points || obj instanceof THREE.InstancedMesh) {
        obj.geometry.dispose();
        if (Array.isArray(obj.material)) {
          obj.material.forEach((m) => m.dispose());
        } else {
          obj.material.dispose();
        }
      }
    });

    for (const tex of this.extraTextures) {
      tex.dispose();
    }
    this.postPipeline?.dispose();
    this.textures.dispose();
    this.envRT.dispose();
    this.pmremGenerator.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
