import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { SubsystemId } from '../data/content';
import {
  createShieldDomeMaterial,
  createSiliconDieMaterial,
  type ShieldDomeUniforms,
  type SiliconDieUniforms,
} from './shaders';

export interface HardwareRig {
  root: THREE.Group;
  baseLayer: THREE.Group;
  pcbLayer: THREE.Group;
  siliconLayer: THREE.Group;
  coolingLayer: THREE.Group;
  shieldLayer: THREE.Group;
  cpuCoreMeshes: THREE.Mesh[];
  fanRotor: THREE.Group;
  rings: THREE.Mesh[];
  shieldDome: THREE.Mesh;
  shieldUniforms: ShieldDomeUniforms;
  gpuDieUniforms: SiliconDieUniforms;
  heatpipeMat: THREE.MeshStandardMaterial;
  nvmeBarMat: THREE.MeshStandardMaterial;
  wlanLedMat: THREE.MeshStandardMaterial;
  outerRingMat: THREE.MeshStandardMaterial;
  subsystemAnchors: Record<SubsystemId, THREE.Object3D>;
  interactiveMeshes: THREE.Object3D[];
}

function tagInteractive(obj: THREE.Object3D, id: SubsystemId, list: THREE.Object3D[]): void {
  obj.userData.subsystemId = id;
  list.push(obj);
}

export function buildHardwareRig(): HardwareRig {
  const root = new THREE.Group();
  const baseLayer = new THREE.Group();
  const pcbLayer = new THREE.Group();
  const siliconLayer = new THREE.Group();
  const coolingLayer = new THREE.Group();
  const shieldLayer = new THREE.Group();
  const interactiveMeshes: THREE.Object3D[] = [];

  root.add(baseLayer, pcbLayer, siliconLayer, coolingLayer, shieldLayer);

  // Shared PBR Materials illuminated by RoomEnvironment
  const darkAnodizedMat = new THREE.MeshStandardMaterial({
    color: 0x161920,
    metalness: 0.82,
    roughness: 0.3,
  });
  const machinedAluminumMat = new THREE.MeshStandardMaterial({
    color: 0xb6becb,
    metalness: 0.9,
    roughness: 0.22,
  });
  const graphiteMat = new THREE.MeshStandardMaterial({
    color: 0x222630,
    metalness: 0.65,
    roughness: 0.42,
  });
  const pcbMat = new THREE.MeshStandardMaterial({
    color: 0x0d1118,
    metalness: 0.35,
    roughness: 0.58,
  });
  const goldContactMat = new THREE.MeshStandardMaterial({
    color: 0xd8a84e,
    metalness: 0.94,
    roughness: 0.2,
  });
  const heatpipeMat = new THREE.MeshStandardMaterial({
    color: 0xb87344,
    emissive: 0x3b1504,
    emissiveIntensity: 0.35,
    metalness: 0.88,
    roughness: 0.24,
  });
  const nvmeBarMat = new THREE.MeshStandardMaterial({
    color: 0x7c3aed,
    emissive: 0xa78bfa,
    emissiveIntensity: 0.85,
    metalness: 0.5,
    roughness: 0.25,
  });
  const wlanLedMat = new THREE.MeshStandardMaterial({
    color: 0x14b8a6,
    emissive: 0x2dd4bf,
    emissiveIntensity: 0.9,
    metalness: 0.4,
    roughness: 0.25,
  });
  const outerRingMat = new THREE.MeshStandardMaterial({
    color: 0x4c78a8,
    emissive: 0x0a84ff,
    emissiveIntensity: 0.5,
    metalness: 0.86,
    roughness: 0.2,
  });
  const baseCoreMat = new THREE.MeshStandardMaterial({
    color: 0x1c2736,
    emissive: 0x0a84ff,
    emissiveIntensity: 0.75,
    metalness: 0.75,
    roughness: 0.22,
  });

  // =========================================================
  // LAYER 0: Machined Unibody Chassis Base & Titanium Standoffs
  // =========================================================
  const lowerChassis = new THREE.Mesh(new RoundedBoxGeometry(3.48, 0.22, 3.48, 4, 0.08), darkAnodizedMat);
  lowerChassis.position.y = -0.34;
  baseLayer.add(lowerChassis);

  const titaniumBezel = new THREE.Mesh(new RoundedBoxGeometry(3.16, 0.07, 3.16, 4, 0.03), machinedAluminumMat);
  titaniumBezel.position.y = -0.2;
  baseLayer.add(titaniumBezel);

  // Subtle recessed light-guide edge ring on chassis
  const chassisRimBar = new THREE.Mesh(new RoundedBoxGeometry(3.52, 0.028, 3.52, 2, 0.012), outerRingMat);
  chassisRimBar.position.y = -0.34;
  baseLayer.add(chassisRimBar);

  const postGeom = new THREE.CylinderGeometry(0.068, 0.068, 0.34, 16);
  const boltGeom = new THREE.CylinderGeometry(0.036, 0.036, 0.04, 6);
  for (const px of [-1.34, 1.34]) {
    for (const pz of [-1.34, 1.34]) {
      const post = new THREE.Mesh(postGeom, machinedAluminumMat);
      post.position.set(px, -0.09, pz);
      const bolt = new THREE.Mesh(boltGeom, goldContactMat);
      bolt.position.set(px, 0.09, pz);
      baseLayer.add(post, bolt);
    }
  }

  // =========================================================
  // LAYER 1: Multi-Layer PCB, M.2 NVMe SSD & WLAN/Battery Pack
  // =========================================================
  const pcbBoard = new THREE.Mesh(new RoundedBoxGeometry(2.96, 0.085, 2.96, 3, 0.03), pcbMat);
  pcbBoard.position.y = -0.105;
  pcbLayer.add(pcbBoard);

  // Gold edge I/O pin array along front edge
  const pinGeom = new THREE.BoxGeometry(0.055, 0.025, 0.14);
  const pinInstanced = new THREE.InstancedMesh(pinGeom, goldContactMat, 18);
  const pinMatrix = new THREE.Matrix4();
  for (let i = 0; i < 18; i += 1) {
    pinMatrix.makeTranslation(-1.02 + i * 0.12, -0.058, 1.44);
    pinInstanced.setMatrixAt(i, pinMatrix);
  }
  pcbLayer.add(pinInstanced);

  // Copper bus trace rails across PCB
  const traceMat = new THREE.MeshStandardMaterial({
    color: 0x3b4e68,
    metalness: 0.78,
    roughness: 0.28,
  });
  for (let i = 0; i < 6; i += 1) {
    const trace = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.01, 2.1), traceMat);
    trace.position.set(-0.7 + i * 0.24, -0.058, 0.05);
    pcbLayer.add(trace);
  }

  // M.2 2280 NVMe SSD Assembly (Front-Right Quadrant)
  const nvmeGroup = new THREE.Group();
  nvmeGroup.position.set(0.95, -0.025, 0.68);
  const nvmeSubstrate = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.036, 1.18, 2, 0.01), graphiteMat);
  const nvmeController = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.045, 0.24, 2, 0.008), machinedAluminumMat);
  nvmeController.position.set(0, 0.035, -0.34);
  const nvmeNandA = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.042, 0.34, 2, 0.008), darkAnodizedMat);
  nvmeNandA.position.set(0, 0.034, 0.02);
  const nvmeNandB = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.042, 0.32, 2, 0.008), darkAnodizedMat);
  nvmeNandB.position.set(0, 0.034, 0.39);
  const nvmeLedBar = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.022, 0.05, 2, 0.008), nvmeBarMat);
  nvmeLedBar.position.set(0, 0.055, -0.51);
  nvmeGroup.add(nvmeSubstrate, nvmeController, nvmeNandA, nvmeNandB, nvmeLedBar);
  tagInteractive(nvmeSubstrate, 'nvme', interactiveMeshes);
  tagInteractive(nvmeController, 'nvme', interactiveMeshes);
  tagInteractive(nvmeNandA, 'nvme', interactiveMeshes);
  tagInteractive(nvmeNandB, 'nvme', interactiveMeshes);
  pcbLayer.add(nvmeGroup);

  // Dual-Cell Battery & WLAN Module (Front-Left & Side-Left Quadrant)
  const wlanGroup = new THREE.Group();
  wlanGroup.position.set(-1.04, -0.01, -0.2);
  const batteryPack = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.1, 1.32, 3, 0.02), darkAnodizedMat);
  batteryPack.position.set(0, 0.02, 0.22);
  const batteryCellSeam = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.02, 0.04), machinedAluminumMat);
  batteryCellSeam.position.set(0, 0.04, 0.22);
  const wlanShield = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.06, 0.44, 2, 0.012), machinedAluminumMat);
  wlanShield.position.set(0.02, 0.02, -0.78);
  const wlanLed = new THREE.Mesh(new RoundedBoxGeometry(0.28, 0.025, 0.06, 2, 0.01), wlanLedMat);
  wlanLed.position.set(0.02, 0.055, -0.78);
  const antennaPostA = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.09, 12), goldContactMat);
  antennaPostA.position.set(-0.1, 0.075, -0.92);
  const antennaPostB = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.09, 12), goldContactMat);
  antennaPostB.position.set(0.14, 0.075, -0.92);
  wlanGroup.add(batteryPack, batteryCellSeam, wlanShield, wlanLed, antennaPostA, antennaPostB);
  tagInteractive(batteryPack, 'network', interactiveMeshes);
  tagInteractive(wlanShield, 'network', interactiveMeshes);
  pcbLayer.add(wlanGroup);

  // =========================================================
  // LAYER 2: 16-Core CPU Compute Array + Discrete GPU & VRAM
  // =========================================================
  const cpuSocket = new THREE.Mesh(new RoundedBoxGeometry(1.16, 0.07, 1.16, 3, 0.02), graphiteMat);
  cpuSocket.position.set(-0.24, 0.01, 0.56);
  siliconLayer.add(cpuSocket);
  tagInteractive(cpuSocket, 'cpu', interactiveMeshes);

  const cpuCoreMeshes: THREE.Mesh[] = [];
  const coreGeom = new RoundedBoxGeometry(0.205, 0.088, 0.205, 2, 0.015);
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      const chip = new THREE.Mesh(coreGeom, baseCoreMat.clone());
      chip.position.set(-0.6 + col * 0.24, 0.078, 0.2 + row * 0.24);
      cpuCoreMeshes.push(chip);
      siliconLayer.add(chip);
      tagInteractive(chip, 'cpu', interactiveMeshes);
    }
  }

  // Discrete GPU Package + Glossy Lithography Die + 4 GDDR6 Modules
  const gpuGroup = new THREE.Group();
  gpuGroup.position.set(0.68, 0.02, -0.44);
  const gpuSubstrate = new THREE.Mesh(new RoundedBoxGeometry(1.06, 0.065, 0.98, 3, 0.02), darkAnodizedMat);
  const gpuDiePack = createSiliconDieMaterial(0x0a84ff);
  const gpuDie = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.07, 0.44, 2, 0.012), gpuDiePack.material);
  gpuDie.position.set(0, 0.052, 0);
  gpuGroup.add(gpuSubstrate, gpuDie);
  tagInteractive(gpuSubstrate, 'gpu', interactiveMeshes);
  tagInteractive(gpuDie, 'gpu', interactiveMeshes);

  const vramGeom = new RoundedBoxGeometry(0.15, 0.05, 0.24, 2, 0.01);
  const vramOffsets: Array<[number, number, number]> = [
    [-0.36, 0.042, -0.18],
    [-0.36, 0.042, 0.18],
    [0.36, 0.042, -0.18],
    [0.36, 0.042, 0.18],
  ];
  for (const [vx, vy, vz] of vramOffsets) {
    const vram = new THREE.Mesh(vramGeom, machinedAluminumMat);
    vram.position.set(vx, vy, vz);
    gpuGroup.add(vram);
    tagInteractive(vram, 'gpu', interactiveMeshes);
  }
  siliconLayer.add(gpuGroup);

  // =========================================================
  // LAYER 3: Vapor Chamber Heatpipes, Fin Stack & Axial Fan
  // =========================================================
  // Copper heatpipes sweeping symmetrically from CPU & GPU toward rear exhaust fin stack
  const pipeCurves: THREE.CatmullRomCurve3[] = [
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.32, 0.18, 0.56),
      new THREE.Vector3(-0.62, 0.24, 0.12),
      new THREE.Vector3(-0.74, 0.28, -0.48),
      new THREE.Vector3(-0.88, 0.28, -1.08),
    ]),
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.14, 0.18, 0.48),
      new THREE.Vector3(-0.22, 0.25, -0.08),
      new THREE.Vector3(-0.34, 0.28, -0.62),
      new THREE.Vector3(-0.42, 0.28, -1.08),
    ]),
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.68, 0.18, -0.44),
      new THREE.Vector3(0.68, 0.27, -0.78),
      new THREE.Vector3(0.56, 0.28, -1.08),
    ]),
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.52, 0.18, -0.34),
      new THREE.Vector3(0.18, 0.28, -0.58),
      new THREE.Vector3(0.12, 0.28, -1.08),
    ]),
  ];

  for (const curve of pipeCurves) {
    const pipe = new THREE.Mesh(new THREE.TubeGeometry(curve, 36, 0.042, 12, false), heatpipeMat);
    coolingLayer.add(pipe);
    tagInteractive(pipe, 'thermals', interactiveMeshes);
  }

  // Instanced 28-Fin Aluminum Exhaust Stack along rear edge
  const finCount = 28;
  const finGeom = new THREE.BoxGeometry(0.022, 0.24, 0.36);
  const finStack = new THREE.InstancedMesh(finGeom, machinedAluminumMat, finCount);
  const finMatrix = new THREE.Matrix4();
  for (let i = 0; i < finCount; i += 1) {
    finMatrix.makeTranslation(-1.14 + i * 0.084, 0.28, -1.14);
    finStack.setMatrixAt(i, finMatrix);
  }
  coolingLayer.add(finStack);
  tagInteractive(finStack, 'thermals', interactiveMeshes);

  // Precision Shrouded 9-Blade Axial Telemetry Fan
  const fanHousing = new THREE.Group();
  fanHousing.position.set(-0.32, 0.3, -0.74);
  const shroudRing = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.038, 16, 48), darkAnodizedMat);
  shroudRing.rotation.x = Math.PI / 2;
  fanHousing.add(shroudRing);
  tagInteractive(shroudRing, 'thermals', interactiveMeshes);

  const fanRotor = new THREE.Group();
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, 0.07, 24), machinedAluminumMat);
  fanRotor.add(hub);
  const bladeGeom = new THREE.BoxGeometry(0.24, 0.016, 0.075);
  for (let b = 0; b < 9; b += 1) {
    const bladeWrap = new THREE.Group();
    bladeWrap.rotation.y = (b / 9) * Math.PI * 2;
    const blade = new THREE.Mesh(bladeGeom, graphiteMat);
    blade.position.set(0.22, 0, 0);
    blade.rotation.x = 0.42;
    bladeWrap.add(blade);
    fanRotor.add(bladeWrap);
  }
  fanHousing.add(fanRotor);
  coolingLayer.add(fanHousing);

  // =========================================================
  // LAYER 4: Concentric Telemetry Rings & Security Shield Dome
  // =========================================================
  const rings: THREE.Mesh[] = [];
  const ringSpecs: Array<{ radius: number; tube: number; tilt: [number, number, number]; mat: THREE.Material }> = [
    { radius: 2.34, tube: 0.022, tilt: [Math.PI * 0.42, 0.22, 0], mat: outerRingMat },
    { radius: 2.74, tube: 0.015, tilt: [-Math.PI * 0.35, -0.32, 0.18], mat: machinedAluminumMat },
    { radius: 3.16, tube: 0.011, tilt: [Math.PI * 0.21, 0.45, -0.28], mat: graphiteMat },
  ];
  for (const spec of ringSpecs) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(spec.radius, spec.tube, 18, 108), spec.mat);
    ring.rotation.set(...spec.tilt);
    rings.push(ring);
    shieldLayer.add(ring);
    tagInteractive(ring, 'shield', interactiveMeshes);
  }

  // Telemetry tick nodes along primary outer ring
  const tickGeom = new THREE.SphereGeometry(0.048, 14, 14);
  const tickMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0x0a84ff,
    emissiveIntensity: 0.9,
    metalness: 0.6,
    roughness: 0.2,
  });
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2;
    const node = new THREE.Mesh(tickGeom, tickMat);
    node.position.set(Math.cos(angle) * 2.34, Math.sin(angle) * 2.34, 0);
    rings[0]!.add(node);
  }

  // Fresnel + Hex Scanline Security Boundary Dome
  const shieldPack = createShieldDomeMaterial(0x32d74b);
  const shieldDome = new THREE.Mesh(new THREE.SphereGeometry(2.58, 40, 28), shieldPack.material);
  shieldLayer.add(shieldDome);

  // =========================================================
  // Subsystem 3D Projection Anchors (follow exploded layers!)
  // =========================================================
  const makeAnchor = (parent: THREE.Object3D, x: number, y: number, z: number): THREE.Object3D => {
    const anchor = new THREE.Object3D();
    anchor.position.set(x, y, z);
    parent.add(anchor);
    return anchor;
  };

  const subsystemAnchors: Record<SubsystemId, THREE.Object3D> = {
    cpu: makeAnchor(siliconLayer, -0.24, 0.25, 0.56),
    gpu: makeAnchor(siliconLayer, 0.68, 0.24, -0.44),
    nvme: makeAnchor(pcbLayer, 0.96, 0.2, 0.72),
    thermals: makeAnchor(coolingLayer, -0.18, 0.48, -1.04),
    network: makeAnchor(pcbLayer, -1.08, 0.24, 0.36),
    shield: makeAnchor(shieldLayer, 1.72, 1.28, -1.2),
  };

  return {
    root,
    baseLayer,
    pcbLayer,
    siliconLayer,
    coolingLayer,
    shieldLayer,
    cpuCoreMeshes,
    fanRotor,
    rings,
    shieldDome,
    shieldUniforms: shieldPack.uniforms,
    gpuDieUniforms: gpuDiePack.uniforms,
    heatpipeMat,
    nvmeBarMat,
    wlanLedMat,
    outerRingMat,
    subsystemAnchors,
    interactiveMeshes,
  };
}
