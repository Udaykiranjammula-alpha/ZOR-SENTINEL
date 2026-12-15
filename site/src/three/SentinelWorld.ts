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
    shieldOpacity: 0.035,
    shieldScale: 1.0,
    accentIntensity: 2.3,
  },
  compute: {
    coreColor: 0x38bdf8,
    ringColor: 0x0a84ff,
    ringSpeed: 0.48,
    shieldOpacity: 0.06,
    shieldScale: 0.96,
    accentIntensity: 3.1,
  },
  thermal: {
    coreColor: 0xf59e0b,
    ringColor: 0xc26c1d,
    ringSpeed: 0.4,
    shieldOpacity: 0.07,
    shieldScale: 1.03,
    accentIntensity: 3.2,
  },
  storage: {
    coreColor: 0xa78bfa,
    ringColor: 0x7c3aed,
    ringSpeed: 0.24,
    shieldOpacity: 0.06,
    shieldScale: 1.0,
    accentIntensity: 2.6,
  },
  security: {
    coreColor: 0x32d74b,
    ringColor: 0x22c55e,
    ringSpeed: 0.2,
    shieldOpacity: 0.54,
    shieldScale: 1.12,
    accentIntensity: 2.8,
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
  { yaw: 0.58, pitch: 0.48, distance: 7.4, explode: 0.0, gridOpacity: 0.85 }, // 0: Hero
  { yaw: -0.46, pitch: 0.58, distance: 7.2, explode: 0.42, gridOpacity: 0.7 }, // 1: Architecture
  { yaw: 0.88, pitch: 0.42, distance: 6.9, explode: 0.18, gridOpacity: 0.9 }, // 2: Telemetry & Bench
  { yaw: -0.95, pitch: 0.36, distance: 7.8, explode: 0.28, gridOpacity: 0.55 }, // 3: 15 Screens
  { yaw: 0.32, pitch: 0.34, distance: 8.1, explode: 0.1, gridOpacity: 0.78 }, // 4: Security
  { yaw: 0.0, pitch: 0.72, distance: 7.6, explode: 0.0, gridOpacity: 0.65 }, // 5: Download
];

export class SentinelWorld {
  private stageTargetEl: HTMLElement | null = null;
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
  private readonly activePointers = new Map<number, { x: number; y: number }>();

  private mode: SentinelMode = 'overview';
  private quality: QualityTier = 'high';
  private actIndex = 0;
  private scrollProgress = 0;
  private inspectMode = false;
  private explodedTarget = false;
  private activeSubsystem: SubsystemId | null = null;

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

  // Dynamic viewport center offset for Hero stage alignment
  private viewOffX = 0;
  private viewOffY = 0;

  // Pointer & pinch tracking
  private isDragging = false;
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
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setClearColor(0x07090d, 1);
    this.renderer.domElement.className = 'world-canvas';
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    hostEl.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x07090d, 0.036);

    // Studio IBL Reflections via RoomEnvironment
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.envRT = this.pmremGenerator.fromScene(roomEnv, 0.04);
    this.scene.environment = this.envRT.texture;
    roomEnv.dispose();

    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 90);

    // Three-point studio lighting + dynamic subsystem point light
    const ambient = new THREE.AmbientLight(0xcdd9ec, 0.45);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.85);
    keyLight.position.set(7, 11, 8);
    const rimLight = new THREE.DirectionalLight(0x78b2f5, 0.95);
    rimLight.position.set(-8, 4, -7);
    this.accentLight = new THREE.PointLight(0x0a84ff, 2.3, 18, 1.5);
    this.accentLight.position.set(0, 2.1, 0);
    this.scene.add(ambient, keyLight, rimLight, this.accentLight);

    // Hardware Rig
    this.rig = buildHardwareRig();
    this.scene.add(this.rig.root);

    // Infinite GLSL Telemetry Grid Floor
    const gridPack = createTelemetryGridMaterial(0x0a84ff);
    this.gridUniforms = gridPack.uniforms;
    this.gridMesh = new THREE.Mesh(new THREE.PlaneGeometry(42, 42, 1, 1), gridPack.material);
    this.gridMesh.rotation.x = -Math.PI / 2;
    this.gridMesh.position.y = -1.15;
    this.scene.add(this.gridMesh);

    // GLSL Particle Telemetry Field
    const pCount = isNarrow ? 520 : 1000;
    const pPos = new Float32Array(pCount * 3);
    const pSize = new Float32Array(pCount);
    const pPhase = new Float32Array(pCount);
    const pColor = new Float32Array(pCount * 3);
    const palette = [new THREE.Color(0x0a84ff), new THREE.Color(0x64b5f6), new THREE.Color(0x32d74b)];
    for (let i = 0; i < pCount; i += 1) {
      const r = 2.8 + Math.random() * 7.8;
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
      // Do not steal clicks from buttons inside the stage HUD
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
  }

  public setHoverPaused(paused: boolean, snapInertia = false): void {
    this.hoverPaused = paused;
    if (paused && snapInertia) {
      this.velYaw = 0;
      this.velPitch = 0;
    }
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
    this.renderer.domElement.style.pointerEvents = enabled ? 'auto' : 'none';
    if (!enabled) {
      this.userZoomDelta = 0;
    }
    if (this.reducedMotion) this.renderFrame(performance.now());
  }

  public focusSubsystem(id: SubsystemId | null): void {
    this.activeSubsystem = id;
    if (id) {
      const spec = SUBSYSTEM_SPECS[id];
      this.setMode(spec.mode);
      // Reset manual orbit offsets cleanly to glide to the focused angle
      this.userYawOffset = 0;
      this.userPitchOffset = 0;
      this.userZoomDelta = 0;
      this.targetYaw = spec.focusYaw;
      this.targetPitch = spec.focusPitch;
      this.targetDistance = spec.focusDistance;
    } else {
      const pose = ACT_POSES[this.actIndex] ?? ACT_POSES[0]!;
      this.targetYaw = pose.yaw;
      this.targetPitch = pose.pitch;
      this.targetDistance = pose.distance;
    }
    if (this.reducedMotion) this.renderFrame(performance.now());
  }

  public zoomBy(delta: number): void {
    this.userZoomDelta = Math.max(-2.6, Math.min(3.4, this.userZoomDelta + delta));
    if (this.reducedMotion) this.renderFrame(performance.now());
  }

  public resetCamera(): void {
    this.activeSubsystem = null;
    this.userYawOffset = 0;
    this.userPitchOffset = 0;
    this.userZoomDelta = 0;
    this.autoYaw = 0;
    this.velYaw = 0;
    this.velPitch = 0;
    const pose = ACT_POSES[this.actIndex] ?? ACT_POSES[0]!;
    this.targetYaw = pose.yaw;
    this.targetPitch = pose.pitch;
    this.targetDistance = pose.distance;
    this.callbacks.onSelectSubsystem?.(null);
    if (this.reducedMotion) this.renderFrame(performance.now());
  }

  public setScrollState(actIndex: number, progress: number): void {
    this.actIndex = Math.max(0, Math.min(ACT_POSES.length - 1, actIndex));
    this.scrollProgress = Math.max(0, Math.min(1, progress));
    if (!this.activeSubsystem && !this.inspectMode) {
      const pose = ACT_POSES[this.actIndex]!;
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
    if (this.reducedMotion) this.renderFrame(performance.now());
  }

  public getQuality(): QualityTier {
    return this.quality;
  }

  private getEffectivePixelRatio(): number {
    const raw = window.devicePixelRatio || 1;
    if (this.quality === 'eco') return Math.min(raw, 1.15);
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
      if (this.disposed) return;
      const w = Math.max(window.innerWidth, 320);
      const h = Math.max(window.innerHeight, 320);
      this.renderer.setPixelRatio(this.getEffectivePixelRatio());
      this.renderer.setSize(w, h, false);
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.particleUniforms.uPixelRatio.value = this.getEffectivePixelRatio();
      if (this.reducedMotion) this.renderFrame(performance.now());
    };
    window.addEventListener('resize', onResize);

    // Direct canvas interaction when Inspect Mode is active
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

    // Gentle global cursor parallax (frozen while aiming inside stage/pins for rock-solid clicking)
    const onGlobalPointer = (e: PointerEvent) => {
      if (this.hoverPaused || this.isDragging) return;
      const w = window.innerWidth || 1;
      const h = window.innerHeight || 1;
      this.parallaxX = (e.clientX / w) * 2 - 1;
      this.parallaxY = (e.clientY / h) * 2 - 1;
    };

    const onVisibility = () => {
      if (document.hidden) {
        this.stopLoop();
      } else if (!this.reducedMotion && !this.disposed) {
        this.lastFrameTime = performance.now();
        this.startLoop();
      }
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      this.stopLoop();
      this.callbacks.onContextLost?.();
    };

    canvas.addEventListener('pointerdown', onCanvasDown);
    canvas.addEventListener('pointermove', onCanvasMove);
    canvas.addEventListener('wheel', onCanvasWheel, { passive: false });
    canvas.addEventListener('webglcontextlost', onContextLost);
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
      this.dragDist = 0;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;
    } else if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      this.lastPinchDist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
    }
  }

  private handlePointerMove(e: PointerEvent, targetEl: HTMLElement): void {
    if (this.activePointers.has(e.pointerId)) {
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (this.activePointers.size === 2) {
      const pts = Array.from(this.activePointers.values());
      const dist = Math.hypot(pts[0]!.x - pts[1]!.x, pts[0]!.y - pts[1]!.y);
      const delta = this.lastPinchDist - dist;
      this.lastPinchDist = dist;
      this.zoomBy(delta * 0.015);
      return;
    }

    if (this.isDragging) {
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
    this.callbacks.onHoverSubsystem?.(hit);
  }

  private handlePointerUp(e: PointerEvent): void {
    this.activePointers.delete(e.pointerId);
    if (this.isDragging && this.activePointers.size === 0) {
      this.isDragging = false;
      if (this.dragDist < 7) {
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
    const dt = Math.min(0.05, (now - this.lastFrameTime) * 0.001);
    this.lastFrameTime = now;
    const t = (now - this.startTime) * 0.001;
    const style = MODE_STYLES[this.mode];
    const pose = ACT_POSES[this.actIndex] ?? ACT_POSES[0]!;

    // Inertia damping when user releases orbit drag
    if (!this.isDragging) {
      this.userYawOffset += this.velYaw;
      this.userPitchOffset = Math.max(-0.42, Math.min(0.75, this.userPitchOffset + this.velPitch));
      this.velYaw *= 0.91;
      this.velPitch *= 0.91;
    }

    // Dynamic viewport framing: center 3D rig neatly inside Hero stage frame on Act 0!
    const w = Math.max(window.innerWidth, 320);
    const h = Math.max(window.innerHeight, 320);
    let desiredOffX = 0;
    let desiredOffY = 0;
    let stageScaleAdjust = 1.0;

    if (!this.inspectMode && this.stageTargetEl && window.scrollY < h * 0.85) {
      const rect = this.stageTargetEl.getBoundingClientRect();
      if (rect.width > 120 && rect.height > 120 && rect.bottom > 40 && rect.top < h - 20) {
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.5;
        const blend = Math.max(0, 1 - window.scrollY / (h * 0.65));
        desiredOffX = (w * 0.5 - cx) * blend;
        desiredOffY = (h * 0.5 - cy) * blend;

        // Adapt camera distance so rig fits cleanly inside narrow or short stage windows
        const minDim = Math.min(rect.width, rect.height);
        stageScaleAdjust = Math.max(1.0, Math.min(1.52, 470 / minDim));
      }
    } else if (w < 640) {
      stageScaleAdjust = 1.32;
      if (this.inspectMode) {
        desiredOffY = 48;
      }
    }

    const damp = this.reducedMotion ? 1 : 0.12;
    this.viewOffX += (desiredOffX - this.viewOffX) * damp;
    this.viewOffY += (desiredOffY - this.viewOffY) * damp;

    if (Math.abs(this.viewOffX) > 0.25 || Math.abs(this.viewOffY) > 0.25) {
      this.camera.setViewOffset(w, h, this.viewOffX, this.viewOffY, w, h);
    } else {
      this.camera.clearViewOffset();
    }

    // Smooth camera spherical coordinates
    if (!this.reducedMotion && !this.isDragging && !this.activeSubsystem && !this.hoverPaused) {
      this.autoYaw += dt * 0.085;
    }
    const goalYaw = this.targetYaw + this.userYawOffset + this.autoYaw + this.parallaxX * 0.1;
    const goalPitch = Math.max(0.16, Math.min(1.22, this.targetPitch + this.userPitchOffset - this.parallaxY * 0.06));
    const goalDist = Math.max(3.9, Math.min(12.2, (this.targetDistance + this.userZoomDelta) * stageScaleAdjust));

    this.currentYaw += (goalYaw - this.currentYaw) * damp;
    this.currentPitch += (goalPitch - this.currentPitch) * damp;
    this.currentDistance += (goalDist - this.currentDistance) * damp;

    const cosP = Math.cos(this.currentPitch);
    this.camera.position.set(
      Math.sin(this.currentYaw) * cosP * this.currentDistance,
      Math.sin(this.currentPitch) * this.currentDistance + 0.18,
      Math.cos(this.currentYaw) * cosP * this.currentDistance,
    );
    this.camera.lookAt(0, this.currentExplode * 0.35, 0);

    // Exploded View Strata Separation
    const targetExplode = this.explodedTarget ? 1.0 : this.inspectMode ? 0.18 : pose.explode;
    this.currentExplode += (targetExplode - this.currentExplode) * damp;
    this.rig.baseLayer.position.y = -this.currentExplode * 0.62;
    this.rig.pcbLayer.position.y = -this.currentExplode * 0.12;
    this.rig.siliconLayer.position.y = this.currentExplode * 0.52;
    this.rig.coolingLayer.position.y = this.currentExplode * 1.24;
    this.rig.shieldLayer.position.y = this.currentExplode * 0.36;

    // Telemetry-driven animations
    const cpuNorm = Math.min(1, Math.max(0.05, this.telemetry.cpuPercent / 100));
    const gpuNorm = this.telemetry.dgpuSleep ? 0.03 : Math.min(1, Math.max(0.05, this.telemetry.gpuPercent / 100));
    const thermNorm = Math.min(1, Math.max(0, (this.telemetry.gpuTempC - 40) / 48));

    // Update 16 CPU cores individually
    this.rig.cpuCoreMeshes.forEach((chip, idx) => {
      const mat = chip.material as THREE.MeshStandardMaterial;
      const spreadVal = (this.telemetry.coreSpread[idx % this.telemetry.coreSpread.length] ?? 15) / 100;
      const pulse = this.reducedMotion ? 0.6 : 0.65 + 0.35 * Math.sin(t * (2.2 + cpuNorm * 4.0) + idx * 0.55);
      mat.emissiveIntensity = 0.28 + spreadVal * 1.35 * pulse;
      chip.scale.y = 0.85 + spreadVal * 0.45;
    });

    // GPU lithography shader & D3cold sleep
    this.rig.gpuDieUniforms.uTime.value = t;
    this.rig.gpuDieUniforms.uLoad.value = gpuNorm;

    // Copper heatpipe thermal warmth
    this.rig.heatpipeMat.emissive.setRGB(0.24 + thermNorm * 0.65, 0.08 + thermNorm * 0.22, 0.02);
    this.rig.heatpipeMat.emissiveIntensity = 0.28 + thermNorm * 1.1;

    // NVMe & WLAN activity LEDs
    this.rig.nvmeBarMat.emissiveIntensity = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(t * 3.8));
    this.rig.wlanLedMat.emissiveIntensity = 0.45 + 0.55 * (0.5 + 0.5 * Math.cos(t * 2.9));

    // Spinning axial fan proportional to fanRpmRatio
    if (!this.reducedMotion) {
      this.fanAngle += dt * (2.5 + this.telemetry.fanRpmRatio * 20.0);
      this.rig.fanRotor.rotation.y = -this.fanAngle;

      this.rig.rings[0]!.rotation.z = t * style.ringSpeed;
      this.rig.rings[1]!.rotation.z = -t * style.ringSpeed * 0.68;
      this.rig.rings[2]!.rotation.z = t * style.ringSpeed * 0.42;
    }

    // Ring & Shield Dome scale + opacity transitions
    const curScale = this.rig.rings[0]!.scale.x;
    const goalRingScale = style.shieldScale + this.currentExplode * 0.14;
    this.rig.rings[0]!.scale.setScalar(curScale + (goalRingScale - curScale) * damp);

    this.rig.shieldUniforms.uTime.value = t;
    const curShieldOp = this.rig.shieldUniforms.uOpacity.value;
    const goalShieldOp = this.activeSubsystem === 'shield' ? 0.64 : style.shieldOpacity;
    this.rig.shieldUniforms.uOpacity.value = curShieldOp + (goalShieldOp - curShieldOp) * damp;

    // Telemetry Grid & Particle uniforms
    this.gridUniforms.uTime.value = t;
    this.gridUniforms.uPulseStrength.value = pose.gridOpacity * (0.6 + cpuNorm * 0.5);
    this.particleUniforms.uTime.value = t;
    this.particleUniforms.uSpeed.value = 0.65 + cpuNorm * 1.1;
    this.particles.rotation.y = t * 0.022 + this.scrollProgress * 0.8;

    this.renderer.render(this.scene, this.camera);

    // Project 3D subsystem anchors to 2D coordinates for DOM pins
    if (this.callbacks.onHotspotsProjected) {
      this.rig.root.updateMatrixWorld(true);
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
