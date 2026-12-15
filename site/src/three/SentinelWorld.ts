import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { SentinelMode, SubsystemId } from '../data/content';
import { SUBSYSTEM_SPECS } from '../data/content';
import { buildHardwareRig, type HardwareRig } from './hardwareAssembly';
import {
  createParticleFieldMaterial,
  createTelemetryGridMaterial,
  type ParticleFieldUniforms,
  type TelemetryGridUniforms,
} from './shaders';

export type QualityTier = 'high' | 'eco';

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
    coreColor: 0x0a84ff,
    ringColor: 0x2f6aa6,
    ringSpeed: 0.26,
    shieldOpacity: 0.04,
    shieldScale: 1.0,
    accentIntensity: 2.35,
  },
  compute: {
    coreColor: 0x38bdf8,
    ringColor: 0x0a84ff,
    ringSpeed: 0.48,
    shieldOpacity: 0.065,
    shieldScale: 0.96,
    accentIntensity: 3.1,
  },
  thermal: {
    coreColor: 0xf59e0b,
    ringColor: 0xc26c1d,
    ringSpeed: 0.42,
    shieldOpacity: 0.075,
    shieldScale: 1.03,
    accentIntensity: 3.2,
  },
  storage: {
    coreColor: 0xa78bfa,
    ringColor: 0x7c3aed,
    ringSpeed: 0.24,
    shieldOpacity: 0.06,
    shieldScale: 1.0,
    accentIntensity: 2.65,
  },
  security: {
    coreColor: 0x32d74b,
    ringColor: 0x22c55e,
    ringSpeed: 0.2,
    shieldOpacity: 0.52,
    shieldScale: 1.1,
    accentIntensity: 2.85,
  },
};

interface ActPose {
  yaw: number;
  pitch: number;
  distance: number;
  explode: number;
  gridOpacity: number;
}

const ACT_POSES: ActPose[] = [
  { yaw: 0.54, pitch: 0.49, distance: 7.4, explode: 0.0, gridOpacity: 0.85 }, // 0: Hero
  { yaw: -0.44, pitch: 0.56, distance: 7.3, explode: 0.44, gridOpacity: 0.72 }, // 1: Architecture
  { yaw: 0.86, pitch: 0.44, distance: 7.0, explode: 0.18, gridOpacity: 0.92 }, // 2: Telemetry & Bench
  { yaw: -0.92, pitch: 0.38, distance: 7.8, explode: 0.26, gridOpacity: 0.56 }, // 3: 15 Screens
  { yaw: 0.34, pitch: 0.36, distance: 8.1, explode: 0.12, gridOpacity: 0.8 }, // 4: Security
  { yaw: 0.0, pitch: 0.68, distance: 7.6, explode: 0.0, gridOpacity: 0.68 }, // 5: Download
];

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
  private readonly camera: THREE.PerspectiveCamera;
  private readonly pmremGenerator: THREE.PMREMGenerator;
  private readonly envRT: THREE.WebGLRenderTarget;

  private readonly rig: HardwareRig;
  private readonly gridMesh: THREE.Mesh;
  private readonly gridUniforms: TelemetryGridUniforms;
  private readonly particles: THREE.Points;
  private readonly particleUniforms: ParticleFieldUniforms;
  private readonly accentLight: THREE.PointLight;

  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerNdc = new THREE.Vector2();
  private readonly tempVec = new THREE.Vector3();
  private readonly haloWorldVec = new THREE.Vector3();
  private readonly activePointers = new Map<number, { x: number; y: number }>();

  private mode: SentinelMode = 'overview';
  private quality: QualityTier = 'high';
  private actFloat = 0;
  private scrollProgress = 0;
  private inspectMode = false;
  private autoRotate = true;
  private explodedTarget = false;
  private activeSubsystem: SubsystemId | null = null;
  private hoveredSubsystem: SubsystemId | null = null;

  // Smooth camera spherical state
  private targetYaw = ACT_POSES[0]!.yaw;
  private targetPitch = ACT_POSES[0]!.pitch;
  private targetDistance = ACT_POSES[0]!.distance;
  private currentYaw = ACT_POSES[0]!.yaw;
  private currentPitch = ACT_POSES[0]!.pitch;
  private currentDistance = ACT_POSES[0]!.distance;

  private userYawOffset = 0;
  private userPitchOffset = 0;
  private userZoomDelta = 0;
  private autoYaw = 0;
  private hoverPaused = false;
  private velYaw = 0;
  private velPitch = 0;
  private currentExplode = 0;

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

    const width = Math.max(window.innerWidth, 320);
    const height = Math.max(window.innerHeight, 320);
    const isNarrow = width < 768;
    if (isNarrow) this.quality = 'eco';

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(this.getEffectivePixelRatio());
    this.renderer.setSize(width, height, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.setClearColor(0x07090d, 1);
    this.renderer.domElement.className = 'world-canvas';
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    hostEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x07090d, 0.032);

    // Studio IBL Reflections via RoomEnvironment
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRT = this.pmremGenerator.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRT.texture;
    roomEnv.dispose();

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 110);

    // Three-point studio lighting + dynamic subsystem point light
    const ambient = new THREE.AmbientLight(0xcdd9ec, 0.48);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.9);
    keyLight.position.set(7, 11, 8);
    const rimLight = new THREE.DirectionalLight(0x78b2f5, 0.98);
    rimLight.position.set(-8, 4, -7);
    this.accentLight = new THREE.PointLight(0x0a84ff, 2.35, 19, 1.5);
    this.accentLight.position.set(0, 2.1, 0);
    this.scene.add(ambient, keyLight, rimLight, this.accentLight);

    // Hardware Rig
    this.rig = buildHardwareRig();
    this.scene.add(this.rig.root);

    // Infinite GLSL Telemetry Grid Floor
    const gridPack = createTelemetryGridMaterial(0x0a84ff);
    this.gridUniforms = gridPack.uniforms;
    this.gridMesh = new THREE.Mesh(new THREE.PlaneGeometry(46, 46, 1, 1), gridPack.material);
    this.gridMesh.rotation.x = -Math.PI / 2;
    this.gridMesh.position.y = -1.18;
    this.scene.add(this.gridMesh);

    // GLSL Particle Telemetry Field
    const pCount = isNarrow ? 480 : 1000;
    const pPos = new Float32Array(pCount * 3);
    const pSize = new Float32Array(pCount);
    const pPhase = new Float32Array(pCount);
    const pColor = new Float32Array(pCount * 3);
    const palette = [new THREE.Color(0x0a84ff), new THREE.Color(0x64b5f6), new THREE.Color(0x32d74b)];
    for (let i = 0; i < pCount; i += 1) {
      const r = 2.8 + Math.random() * 8.2;
      const theta = Math.random() * Math.PI * 2;
      pPos[i * 3] = Math.cos(theta) * r;
      pPos[i * 3 + 1] = (Math.random() - 0.38) * 4.4;
      pPos[i * 3 + 2] = Math.sin(theta) * r;
      pSize[i] = 0.25 + Math.random() * 0.45;
      pPhase[i] = Math.random() * Math.PI * 2;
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
    this.scene.add(this.particles);

    this.bindEvents();
    this.applyModeVisuals();
    this.renderFrame(performance.now());
    if (!this.reducedMotion) {
      this.startLoop();
    }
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
      this.renderFrame(performance.now());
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
      this.renderFrame(performance.now());
    }
  }

  private snapInitialStageFraming(): void {
    if (this.hasSnappedInitialStage || this.inspectMode || !this.stageTargetEl || this.disposed || this.contextLost) return;
    const w = Math.max(window.innerWidth, 320);
    const h = Math.max(window.innerHeight, 320);
    const framing = this.computeViewportFraming(w, h);
    if (framing.computedFitDist > 0 || Math.abs(framing.desiredOffX) > 0.5 || Math.abs(framing.desiredOffY) > 0.5) {
      this.hasSnappedInitialStage = true;
      this.viewOffX = framing.desiredOffX;
      this.viewOffY = framing.desiredOffY;
      this.currentDistance = Math.max(this.targetDistance, framing.computedFitDist);
      this.renderFrame(performance.now());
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
    this.callbacks.onHoverSubsystem?.(id);
    if (this.reducedMotion) this.renderFrame(performance.now());
  }

  public setAutoRotate(enabled: boolean): void {
    this.autoRotate = enabled;
    if (this.reducedMotion) this.renderFrame(performance.now());
  }

  public getAutoRotate(): boolean {
    return this.autoRotate;
  }

  public setMode(mode: SentinelMode): void {
    this.mode = mode;
    this.applyModeVisuals();
    if (this.reducedMotion) this.renderFrame(performance.now());
  }

  public setExploded(exploded: boolean): void {
    this.explodedTarget = exploded;
    if (this.reducedMotion) {
      this.currentExplode = exploded ? 1 : 0;
      this.renderFrame(performance.now());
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
    }
    if (this.reducedMotion) this.renderFrame(performance.now());
  }

  public focusSubsystem(id: SubsystemId | null, restoreActPose = true): void {
    this.activeSubsystem = id;
    if (id) {
      const spec = SUBSYSTEM_SPECS[id];
      this.setMode(spec.mode);
      this.userYawOffset = 0;
      this.userPitchOffset = 0;
      this.userZoomDelta = 0;
      this.targetYaw = spec.focusYaw;
      this.targetPitch = spec.focusPitch;
      this.targetDistance = spec.focusDistance;
    } else if (restoreActPose) {
      const pose = this.sampleActPose(this.actFloat);
      this.targetYaw = pose.yaw;
      this.targetPitch = pose.pitch;
      this.targetDistance = pose.distance;
    }
    if (this.reducedMotion) this.renderFrame(performance.now());
  }

  public zoomBy(delta: number): void {
    this.userZoomDelta = Math.max(-2.6, Math.min(4.2, this.userZoomDelta + delta));
    if (this.reducedMotion) this.renderFrame(performance.now());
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
    const pose = this.sampleActPose(this.actFloat);
    this.targetYaw = pose.yaw;
    this.targetPitch = pose.pitch;
    this.targetDistance = pose.distance;
    this.callbacks.onSelectSubsystem?.(null);
    if (this.reducedMotion) this.renderFrame(performance.now());
  }

  public setScrollState(scrollProgress: number, actFloat?: number): void {
    this.scrollProgress = Math.max(0, Math.min(1, scrollProgress));
    this.actFloat = Math.max(0, Math.min(ACT_POSES.length - 1, actFloat ?? this.scrollProgress * (ACT_POSES.length - 1)));
    if (!this.activeSubsystem && !this.inspectMode) {
      const pose = this.sampleActPose(this.actFloat);
      this.targetYaw = pose.yaw;
      this.targetPitch = pose.pitch;
      this.targetDistance = pose.distance;
    }
    if (this.reducedMotion) this.renderFrame(performance.now());
  }

  public setTelemetryDrive(next: TelemetryDriveState): void {
    this.telemetry = next;
    if (this.reducedMotion) this.renderFrame(performance.now());
  }

  public setQuality(tier: QualityTier): void {
    this.quality = tier;
    this.renderer.setPixelRatio(this.getEffectivePixelRatio());
    this.particleUniforms.uPixelRatio.value = this.getEffectivePixelRatio();
    this.particles.visible = tier === 'high' || window.innerWidth >= 480;
    this.rig.exhaustPlume.visible = tier === 'high';
    if (this.reducedMotion) this.renderFrame(performance.now());
  }

  public getQuality(): QualityTier {
    return this.quality;
  }

  public forceFrameSync(): void {
    if (!this.disposed && !this.contextLost) {
      this.renderFrame(performance.now());
    }
  }

  private sampleActPose(actFloat: number): ActPose {
    const maxIdx = ACT_POSES.length - 1;
    const clamped = Math.max(0, Math.min(maxIdx, actFloat));
    const idx0 = Math.floor(clamped);
    const idx1 = Math.min(maxIdx, idx0 + 1);
    const rawT = clamped - idx0;
    const t = rawT * rawT * (3 - 2 * rawT);
    const a = ACT_POSES[idx0]!;
    const b = ACT_POSES[idx1]!;
    return {
      yaw: THREE.MathUtils.lerp(a.yaw, b.yaw, t),
      pitch: THREE.MathUtils.lerp(a.pitch, b.pitch, t),
      distance: THREE.MathUtils.lerp(a.distance, b.distance, t),
      explode: THREE.MathUtils.lerp(a.explode, b.explode, t),
      gridOpacity: THREE.MathUtils.lerp(a.gridOpacity, b.gridOpacity, t),
    };
  }

  private getEffectivePixelRatio(): number {
    const raw = window.devicePixelRatio || 1;
    if (this.quality === 'eco') return Math.min(raw, 1.25);
    return Math.min(raw, window.innerWidth < 768 ? 1.5 : 2);
  }

  private applyModeVisuals(): void {
    const style = MODE_STYLES[this.mode];
    this.accentLight.color.setHex(style.coreColor);
    this.accentLight.intensity = style.accentIntensity;
    this.rig.outerRingMat.emissive.setHex(style.ringColor);
    this.rig.gpuDieUniforms.uColor.value.setHex(style.coreColor);
    this.rig.shieldUniforms.uColor.value.setHex(this.mode === 'security' ? 0x32d74b : style.coreColor);
    this.gridUniforms.uColor.value.setHex(style.coreColor);
    this.particleUniforms.uTint.value.setHex(style.coreColor);

    for (const chip of this.rig.cpuCoreMeshes) {
      const mat = chip.material as THREE.MeshStandardMaterial;
      mat.emissive.setHex(style.coreColor);
    }
  }

  private bindEvents(): void {
    const canvas = this.renderer.domElement;

    const onResize = () => {
      if (this.disposed || this.contextLost) return;
      const w = Math.max(window.innerWidth, 320);
      const h = Math.max(window.innerHeight, 320);
      this.renderer.setPixelRatio(this.getEffectivePixelRatio());
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.particleUniforms.uPixelRatio.value = this.getEffectivePixelRatio();
      this.particles.visible = this.quality === 'high' || w >= 480;
      if (this.reducedMotion) this.renderFrame(performance.now());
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
      if (this.hoverPaused || this.isDragging || this.isPinching) return;
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      this.parallaxX = (e.clientX / w) * 2 - 1;
      this.parallaxY = (e.clientY / h) * 2 - 1;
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
      this.callbacks.onContextRestored?.();
      this.lastFrameTime = performance.now();
      this.renderFrame(this.lastFrameTime);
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
      this.userPitchOffset = Math.max(-0.42, Math.min(0.75, this.userPitchOffset + rotY));
      this.velYaw = -rotX * 0.45;
      this.velPitch = rotY * 0.35;
      if (this.reducedMotion) this.renderFrame(performance.now());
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
      // Seamlessly hand off remaining finger without snapping camera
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
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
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
    if (this.contextLost) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) * 0.001));
    this.lastFrameTime = now;
    const t = (now - this.startTime) * 0.001;
    const style = MODE_STYLES[this.mode];
    const pose = this.sampleActPose(this.actFloat);

    // Frame-rate independent exponential smoothing
    const damp = this.reducedMotion ? 1 : 1 - Math.exp(-9.2 * dt);

    // Inertia damping when user releases orbit drag
    if (!this.isDragging && !this.isPinching) {
      const decay = Math.pow(0.06, dt);
      this.userYawOffset += this.velYaw * (dt * 60);
      this.userPitchOffset = Math.max(-0.42, Math.min(0.75, this.userPitchOffset + this.velPitch * (dt * 60)));
      this.velYaw *= decay;
      this.velPitch *= decay;
    }

    // Dynamic viewport framing across Desktop, Tablet, Portrait & Landscape Mobile
    const w = Math.max(window.innerWidth, 320);
    const h = Math.max(window.innerHeight, 320);
    const { desiredOffX, desiredOffY, computedFitDist } = this.computeViewportFraming(w, h);

    this.viewOffX += (desiredOffX - this.viewOffX) * damp;
    this.viewOffY += (desiredOffY - this.viewOffY) * damp;

    if (Math.abs(this.viewOffX) > 0.25 || Math.abs(this.viewOffY) > 0.25) {
      this.camera.setViewOffset(w, h, this.viewOffX, this.viewOffY, w, h);
    } else {
      this.camera.clearViewOffset();
    }

    // Smooth camera spherical coordinates
    if (!this.reducedMotion && this.autoRotate && !this.isDragging && !this.isPinching && !this.activeSubsystem && !this.hoverPaused) {
      this.autoYaw += dt * 0.085;
    }
    const goalYaw = this.targetYaw + this.userYawOffset + this.autoYaw + this.parallaxX * 0.09;
    const goalPitch = Math.max(0.16, Math.min(1.22, this.targetPitch + this.userPitchOffset - this.parallaxY * 0.055));
    const effectiveBaseDist = Math.max(this.targetDistance, computedFitDist);
    const goalDist = Math.max(3.9, Math.min(20.0, effectiveBaseDist + this.userZoomDelta));

    this.currentYaw += (goalYaw - this.currentYaw) * damp;
    this.currentPitch += (goalPitch - this.currentPitch) * damp;
    this.currentDistance += (goalDist - this.currentDistance) * damp;

    const cosP = Math.cos(this.currentPitch);
    this.camera.position.set(
      Math.sin(this.currentYaw) * cosP * this.currentDistance,
      Math.sin(this.currentPitch) * this.currentDistance + 0.16,
      Math.cos(this.currentYaw) * cosP * this.currentDistance,
    );
    this.camera.lookAt(0, this.currentExplode * 0.34, 0);

    // Exploded View Strata Separation
    const targetExplode = this.explodedTarget ? 1.0 : this.inspectMode ? 0.16 : pose.explode;
    this.currentExplode += (targetExplode - this.currentExplode) * damp;
    this.rig.baseLayer.position.y = -this.currentExplode * 0.58;
    this.rig.pcbLayer.position.y = -this.currentExplode * 0.12;
    this.rig.siliconLayer.position.y = this.currentExplode * 0.48;
    this.rig.coolingLayer.position.y = this.currentExplode * 1.12;
    this.rig.shieldLayer.position.y = this.currentExplode * 0.34;

    // Telemetry-driven animations
    const cpuNorm = Math.min(1, Math.max(0.05, this.telemetry.cpuPercent / 100));
    const gpuNorm = this.telemetry.dgpuSleep ? 0.03 : Math.min(1, Math.max(0.05, this.telemetry.gpuPercent / 100));
    const thermNorm = Math.min(1, Math.max(0, (this.telemetry.gpuTempC - 40) / 48));

    // Update 16 CPU cores individually
    this.rig.cpuCoreMeshes.forEach((chip, idx) => {
      const mat = chip.material as THREE.MeshStandardMaterial;
      const spreadVal = (this.telemetry.coreSpread[idx % this.telemetry.coreSpread.length] ?? 15) / 100;
      const pulse = this.reducedMotion ? 0.65 : 0.65 + 0.35 * Math.sin(t * (2.2 + cpuNorm * 4.0) + idx * 0.55);
      mat.emissiveIntensity = 0.28 + spreadVal * 1.35 * pulse;
      chip.scale.y = 0.85 + spreadVal * 0.45;
    });

    // GPU lithography shader & D3cold sleep
    this.rig.gpuDieUniforms.uTime.value = t;
    this.rig.gpuDieUniforms.uLoad.value = gpuNorm;

    // Animated PCB Bus Flow Conduits
    for (const busU of this.rig.busUniforms) {
      busU.uTime.value = t;
      busU.uSpeed.value = 0.7 + cpuNorm * 2.1 + gpuNorm * 1.1;
      busU.uIntensity.value = this.telemetry.dgpuSleep ? 0.42 : 0.65 + cpuNorm * 0.45;
    }

    // Copper heatpipe thermal warmth
    this.rig.heatpipeMat.emissive.setRGB(0.24 + thermNorm * 0.65, 0.08 + thermNorm * 0.22, 0.02);
    this.rig.heatpipeMat.emissiveIntensity = 0.28 + thermNorm * 1.1;

    // NVMe & WLAN & Battery activity LEDs
    this.rig.nvmeBarMat.emissiveIntensity = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 3.8));
    this.rig.wlanLedMat.emissiveIntensity = 0.45 + 0.55 * (0.5 + 0.5 * Math.cos(t * 2.9));
    this.rig.batteryLedMat.emissiveIntensity = this.telemetry.dgpuSleep ? 0.95 : 0.55;

    // Spinning axial fan + thermal exhaust plume proportional to fanRpmRatio & temperature
    if (!this.reducedMotion) {
      this.fanAngle += dt * (2.5 + this.telemetry.fanRpmRatio * 20.0);
      this.rig.fanRotor.rotation.y = -this.fanAngle;

      this.rig.rings[0]!.rotation.z = t * style.ringSpeed;
      this.rig.rings[1]!.rotation.z = -t * style.ringSpeed * 0.68;
      this.rig.rings[2]!.rotation.z = t * style.ringSpeed * 0.42;

      if (this.rig.exhaustPlume.visible) {
        const pos = this.rig.exhaustPositions;
        const seeds = this.rig.exhaustSeeds;
        const speed = 0.55 + this.telemetry.fanRpmRatio * 1.85;
        for (let i = 0; i < seeds.length; i += 1) {
          const life = (t * speed * 0.65 + seeds[i]!) % 1;
          pos[i * 3] = -1.06 + seeds[i]! * 2.12 + Math.sin(t * 2.2 + i) * 0.05;
          pos[i * 3 + 1] = 0.28 + life * (0.28 + thermNorm * 0.35);
          pos[i * 3 + 2] = -1.36 - life * (0.7 + this.telemetry.fanRpmRatio * 0.75);
        }
        (this.rig.exhaustPlume.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
        this.rig.exhaustMat.color.setRGB(0.22 + thermNorm * 0.76, 0.74 - thermNorm * 0.25, 0.98 - thermNorm * 0.78);
        this.rig.exhaustMat.opacity = 0.16 + this.telemetry.fanRpmRatio * 0.48;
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

    // Telemetry Grid & Particle uniforms
    this.gridUniforms.uTime.value = t;
    this.gridUniforms.uPulseStrength.value = pose.gridOpacity * (0.6 + cpuNorm * 0.5);
    this.particleUniforms.uTime.value = t;
    this.particleUniforms.uSpeed.value = 0.65 + cpuNorm * 1.1;
    this.particles.rotation.y = t * 0.022 + this.scrollProgress * 0.85;

    this.renderer.render(this.scene, this.camera);

    // Project 3D subsystem anchors to 2D coordinates for DOM pins
    if (this.callbacks.onHotspotsProjected) {
      const projected: HotspotProjection[] = [];
      (Object.keys(this.rig.subsystemAnchors) as SubsystemId[]).forEach((id) => {
        const anchor = this.rig.subsystemAnchors[id];
        anchor.getWorldPosition(this.tempVec);
        this.tempVec.project(this.camera);
        const visible = this.tempVec.z > -1 && this.tempVec.z < 1;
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
        const exitFrac = Math.min(1, Math.max(0, (rect.bottom - 70) / 150));
        const enterFrac = Math.min(1, Math.max(0, (h - 20 - rect.top) / 100));
        const blend = Math.min(exitFrac, enterFrac);

        desiredOffX = (w * 0.5 - cx) * blend;
        desiredOffY = (h * 0.5 - cy) * blend;

        // Exact angular fit for the rig inside #hero-stage open window across all aspect ratios
        const pxPerUnitMax = Math.min((rect.width * 0.82) / 4.85, (openH * 0.86) / 3.15);
        const fitDist = h / (2 * tanHalfFov * Math.max(24, pxPerUnitMax));
        computedFitDist = fitDist * (1 + this.currentExplode * 0.12) * blend;
      }
    } else if (this.inspectMode) {
      // Safe open canvas area in 3D Lab excluding top/bottom HUD overlays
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

      const pxPerUnitMax = Math.min(availW / 4.85, availH / 3.45);
      computedFitDist = (h / (2 * tanHalfFov * Math.max(24, pxPerUnitMax))) * (1 + this.currentExplode * 0.12);
      if (this.activeSubsystem && w >= 960 && h > 540) {
        computedFitDist *= 0.9;
      }
    } else if (w < 768) {
      // Background scroll choreography on narrow screens
      const pxPerUnitMax = (w * 0.84) / 4.8;
      computedFitDist = h / (2 * tanHalfFov * Math.max(24, pxPerUnitMax));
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

    this.envRT.dispose();
    this.pmremGenerator.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
