import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { SubsystemId } from '../data/content';
import {
  createBusFlowMaterial,
  createScanBeamMaterial,
  createShieldDomeMaterial,
  createSiliconDieMaterial,
  type BusFlowUniforms,
  type ScanBeamUniforms,
  type ShieldDomeUniforms,
  type SiliconDieUniforms,
} from './shaders';
import type { TextureBundle } from './textures';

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
  focusHalo: THREE.Mesh;
  focusHaloMat: THREE.MeshBasicMaterial;
  exhaustPlume: THREE.Points;
  exhaustPositions: Float32Array;
  exhaustSeeds: Float32Array;
  exhaustMat: THREE.PointsMaterial;
  shieldUniforms: ShieldDomeUniforms;
  gpuDieUniforms: SiliconDieUniforms;
  busUniforms: BusFlowUniforms[];
  scanBeamMesh: THREE.Mesh;
  scanBeamUniforms: ScanBeamUniforms;
  telemetryArcUniforms: BusFlowUniforms[];
  heatpipeMat: THREE.MeshStandardMaterial;
  nvmeBarMat: THREE.MeshStandardMaterial;
  wlanLedMat: THREE.MeshStandardMaterial;
  batteryLedMat: THREE.MeshStandardMaterial;
  outerRingMat: THREE.MeshStandardMaterial;
  subsystemAnchors: Record<SubsystemId, THREE.Object3D>;
  interactiveMeshes: THREE.Object3D[];
}

function tagInteractive(obj: THREE.Object3D, id: SubsystemId, list: THREE.Object3D[]): void {
  obj.userData.subsystemId = id;
  list.push(obj);
}

function linearColor(r: number, g: number, b: number): THREE.Color {
  return new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
}

export function buildHardwareRig(textures?: TextureBundle, envMap?: THREE.Texture): HardwareRig {
  const root = new THREE.Group();
  const baseLayer = new THREE.Group();
  const pcbLayer = new THREE.Group();
  const siliconLayer = new THREE.Group();
  const coolingLayer = new THREE.Group();
  const shieldLayer = new THREE.Group();
  const interactiveMeshes: THREE.Object3D[] = [];

  root.add(baseLayer, pcbLayer, siliconLayer, coolingLayer, shieldLayer);

  const env = envMap ?? null;

  // =========================================================
  // PBR Materials: True Conductors (metalness 1.0, linear F0)
  // and Textured Anodized / Composite Non-Conductors
  // =========================================================
  const darkAnodizedMat = new THREE.MeshStandardMaterial({
    color: textures ? new THREE.Color(0xffffff) : new THREE.Color(0x161920),
    map: textures?.darkAnodized.map ?? null,
    normalMap: textures?.darkAnodized.normalMap ?? null,
    roughnessMap: textures?.darkAnodized.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.42, 0.42),
    metalness: 0.28,
    roughness: textures ? 1.0 : 0.34,
    envMap: env,
    envMapIntensity: 0.72,
  });

  const machinedAluminumMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.84, 0.87, 0.9),
    map: textures?.machinedAluminum.map ?? null,
    normalMap: textures?.machinedAluminum.normalMap ?? null,
    roughnessMap: textures?.machinedAluminum.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.35, 0.35),
    metalness: 1.0,
    roughness: textures ? 1.0 : 0.22,
    envMap: env,
    envMapIntensity: 0.94,
  });

  const brushedTitaniumMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.54, 0.56, 0.6),
    map: textures?.brushedTitanium.map ?? null,
    normalMap: textures?.brushedTitanium.normalMap ?? null,
    roughnessMap: textures?.brushedTitanium.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.45, 0.45),
    metalness: 1.0,
    roughness: textures ? 1.0 : 0.28,
    envMap: env,
    envMapIntensity: 0.82,
  });

  const graphiteMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.11, 0.13, 0.17),
    normalMap: textures?.darkAnodized.normalMap ?? null,
    roughnessMap: textures?.darkAnodized.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.38, 0.38),
    metalness: 0.24,
    roughness: textures ? 1.0 : 0.42,
    envMap: env,
    envMapIntensity: 0.58,
  });

  const pcbMat = new THREE.MeshStandardMaterial({
    color: textures ? new THREE.Color(0xffffff) : new THREE.Color(0x0d1118),
    map: textures?.pcbBoard.map ?? null,
    normalMap: textures?.pcbBoard.normalMap ?? null,
    roughnessMap: textures?.pcbBoard.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.55, 0.55),
    metalness: 0.18,
    roughness: 0.85,
    envMap: env,
    envMapIntensity: 0.64,
  });

  const goldContactMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.95, 0.72, 0.28),
    normalMap: textures?.machinedAluminum.normalMap ?? null,
    roughnessMap: textures?.machinedAluminum.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.28, 0.28),
    metalness: 1.0,
    roughness: textures ? 1.0 : 0.2,
    envMap: env,
    envMapIntensity: 0.98,
  });

  const heatpipeMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.76, 0.36, 0.2),
    map: textures?.copperHeatpipe.map ?? null,
    normalMap: textures?.copperHeatpipe.normalMap ?? null,
    roughnessMap: textures?.copperHeatpipe.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.36, 0.36),
    emissive: 0x1a0803,
    emissiveIntensity: 0.08,
    metalness: 1.0,
    roughness: textures ? 0.92 : 0.23,
    envMap: env,
    envMapIntensity: 0.86,
  });

  const nvmeBarMat = new THREE.MeshStandardMaterial({
    color: 0x3b3556,
    emissive: 0xa78bfa,
    emissiveIntensity: 0.48,
    metalness: 0.6,
    roughness: 0.24,
    envMap: env,
    envMapIntensity: 0.8,
  });

  const wlanLedMat = new THREE.MeshStandardMaterial({
    color: 0x26444b,
    emissive: 0x5eead4,
    emissiveIntensity: 0.52,
    metalness: 0.55,
    roughness: 0.24,
    envMap: env,
    envMapIntensity: 0.8,
  });

  const batteryLedMat = new THREE.MeshStandardMaterial({
    color: 0x2a3330,
    emissive: 0x32d74b,
    emissiveIntensity: 0.42,
    metalness: 0.55,
    roughness: 0.28,
    envMap: env,
    envMapIntensity: 0.78,
  });

  const outerRingMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.36, 0.39, 0.44),
    normalMap: textures?.brushedTitanium.normalMap ?? null,
    roughnessMap: textures?.brushedTitanium.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.28, 0.28),
    emissive: 0xe84c22,
    emissiveIntensity: 0.06,
    metalness: 0.96,
    roughness: textures ? 0.82 : 0.22,
    envMap: env,
    envMapIntensity: 0.88,
  });

  const baseCoreMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.22, 0.25, 0.29),
    map: textures?.brushedTitanium.map ?? null,
    normalMap: textures?.brushedTitanium.normalMap ?? null,
    roughnessMap: textures?.brushedTitanium.roughnessMap ?? null,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.08,
    metalness: 0.92,
    roughness: textures ? 0.88 : 0.2,
    envMap: env,
    envMapIntensity: 0.92,
  });

  const contactPadMat = new THREE.MeshStandardMaterial({
    color: 0x05070c,
    metalness: 0.05,
    roughness: 0.94,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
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

  // Rear vent louver slots along -Z edge
  const ventGeom = new RoundedBoxGeometry(0.14, 0.07, 0.04, 2, 0.008);
  const ventInst = new THREE.InstancedMesh(ventGeom, graphiteMat, 12);
  const ventMatrix = new THREE.Matrix4();
  for (let i = 0; i < 12; i += 1) {
    ventMatrix.makeTranslation(-1.1 + i * 0.2, -0.33, -1.73);
    ventInst.setMatrixAt(i, ventMatrix);
  }
  baseLayer.add(ventInst);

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
  // LAYER 1: Multi-Layer PCB, VRM Bank, NVMe SSD, WLAN & Battery
  // =========================================================
  const pcbBoard = new THREE.Mesh(new RoundedBoxGeometry(2.96, 0.085, 2.96, 3, 0.03), pcbMat);
  pcbBoard.position.y = -0.105;
  pcbLayer.add(pcbBoard);

  // Grounding contact shadow pads & solder-standoff bezels on PCB surface
  const cpuPad = new THREE.Mesh(new RoundedBoxGeometry(1.28, 0.014, 1.28, 2, 0.005), contactPadMat);
  cpuPad.position.set(-0.24, -0.059, 0.56);
  const cpuStandoffBezel = new THREE.Mesh(new RoundedBoxGeometry(1.22, 0.01, 1.22, 2, 0.004), goldContactMat);
  cpuStandoffBezel.position.set(-0.24, -0.055, 0.56);
  pcbLayer.add(cpuPad, cpuStandoffBezel);

  const gpuPad = new THREE.Mesh(new RoundedBoxGeometry(1.14, 0.014, 1.06, 2, 0.005), contactPadMat);
  gpuPad.position.set(0.68, -0.059, -0.44);
  const gpuStandoffBezel = new THREE.Mesh(new RoundedBoxGeometry(1.08, 0.01, 1.0, 2, 0.004), brushedTitaniumMat);
  gpuStandoffBezel.position.set(0.68, -0.055, -0.44);
  pcbLayer.add(gpuPad, gpuStandoffBezel);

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
    color: linearColor(0.75, 0.52, 0.34),
    metalness: 0.95,
    roughness: 0.26,
    envMap: env,
    envMapIntensity: 0.84,
  });
  for (let i = 0; i < 6; i += 1) {
    const trace = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.01, 2.1), traceMat);
    trace.position.set(-0.7 + i * 0.24, -0.058, 0.05);
    pcbLayer.add(trace);
  }

  // VRM Choke Inductors & Solid Capacitors (CPU & GPU power delivery)
  const chokeGeom = new RoundedBoxGeometry(0.11, 0.075, 0.11, 2, 0.01);
  const capGeom = new THREE.CylinderGeometry(0.034, 0.034, 0.085, 14);
  for (let i = 0; i < 5; i += 1) {
    const choke = new THREE.Mesh(chokeGeom, graphiteMat);
    choke.position.set(-0.66 + i * 0.17, -0.025, 1.24);
    const cap = new THREE.Mesh(capGeom, machinedAluminumMat);
    cap.position.set(-0.66 + i * 0.17, -0.02, 1.09);
    pcbLayer.add(choke, cap);
    tagInteractive(choke, 'cpu', interactiveMeshes);
  }
  for (let i = 0; i < 4; i += 1) {
    const choke = new THREE.Mesh(chokeGeom, graphiteMat);
    choke.position.set(1.28, -0.025, -0.76 + i * 0.18);
    const cap = new THREE.Mesh(capGeom, machinedAluminumMat);
    cap.position.set(1.14, -0.02, -0.76 + i * 0.18);
    pcbLayer.add(choke, cap);
    tagInteractive(choke, 'gpu', interactiveMeshes);
  }

  // M.2 2280 NVMe SSD Assembly (Front-Right Quadrant)
  const nvmeGroup = new THREE.Group();
  nvmeGroup.position.set(0.95, -0.025, 0.68);
  const nvmeContactPad = new THREE.Mesh(new RoundedBoxGeometry(0.64, 0.014, 1.32, 2, 0.006), contactPadMat);
  nvmeContactPad.position.set(0, -0.032, -0.02);
  const nvmeStandoff = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.054, 0.034, 12), brushedTitaniumMat);
  nvmeStandoff.position.set(0, -0.016, 0.56);
  const nvmeSlot = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.055, 0.12, 2, 0.01), darkAnodizedMat);
  nvmeSlot.position.set(0, -0.005, -0.6);
  const nvmeGoldTab = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.02, 0.06), goldContactMat);
  nvmeGoldTab.position.set(0, 0.005, -0.56);
  const nvmeSubstrate = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.036, 1.18, 2, 0.01), graphiteMat);
  const nvmeController = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.048, 0.24, 3, 0.01), machinedAluminumMat);
  nvmeController.position.set(0, 0.036, -0.34);
  const nvmeNandA = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.042, 0.34, 3, 0.01), darkAnodizedMat);
  nvmeNandA.position.set(0, 0.034, 0.02);
  const nvmeNandB = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.042, 0.32, 3, 0.01), darkAnodizedMat);
  nvmeNandB.position.set(0, 0.034, 0.39);
  const nvmeScrew = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.03, 12), goldContactMat);
  nvmeScrew.position.set(0, 0.032, 0.56);
  const nvmeHeatsinkCover = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.018, 0.82, 2, 0.005), brushedTitaniumMat);
  nvmeHeatsinkCover.position.set(0, 0.056, 0.06);
  const nvmeLedBar = new THREE.Mesh(new RoundedBoxGeometry(0.18, 0.008, 0.016, 2, 0.003), nvmeBarMat);
  nvmeLedBar.position.set(0, 0.064, -0.44);
  nvmeGroup.add(
    nvmeContactPad,
    nvmeStandoff,
    nvmeSlot,
    nvmeGoldTab,
    nvmeSubstrate,
    nvmeController,
    nvmeNandA,
    nvmeNandB,
    nvmeHeatsinkCover,
    nvmeScrew,
    nvmeLedBar,
  );
  tagInteractive(nvmeSubstrate, 'nvme', interactiveMeshes);
  tagInteractive(nvmeController, 'nvme', interactiveMeshes);
  tagInteractive(nvmeNandA, 'nvme', interactiveMeshes);
  tagInteractive(nvmeNandB, 'nvme', interactiveMeshes);
  tagInteractive(nvmeHeatsinkCover, 'nvme', interactiveMeshes);
  tagInteractive(nvmeSlot, 'nvme', interactiveMeshes);
  pcbLayer.add(nvmeGroup);

  // Precision Dark-Anodized Dual Power Cell & Shielded WLAN RF Module
  const wlanGroup = new THREE.Group();
  wlanGroup.position.set(-1.04, -0.01, -0.2);
  const batteryContactPad = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.014, 1.38, 2, 0.006), contactPadMat);
  batteryContactPad.position.set(0, -0.046, 0.22);
  const wlanContactPad = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.014, 0.5, 2, 0.006), contactPadMat);
  wlanContactPad.position.set(0.02, -0.046, -0.78);
  const wlanCollar = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.018, 0.48, 2, 0.006), brushedTitaniumMat);
  wlanCollar.position.set(0.02, -0.028, -0.78);
  const batteryPack = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.095, 1.32, 4, 0.022), darkAnodizedMat);
  batteryPack.position.set(0, 0.02, 0.22);
  const batteryCellSeam = new THREE.Mesh(new THREE.BoxGeometry(0.57, 0.014, 0.03), brushedTitaniumMat);
  batteryCellSeam.position.set(0, 0.046, 0.22);
  const batteryBar = new THREE.Mesh(new RoundedBoxGeometry(0.018, 0.009, 0.22, 2, 0.003), batteryLedMat);
  batteryBar.position.set(-0.22, 0.071, 0.52);
  const wlanShield = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.056, 0.44, 3, 0.014), brushedTitaniumMat);
  wlanShield.position.set(0.02, 0.02, -0.78);
  const wlanLed = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.009, 0.016, 2, 0.003), wlanLedMat);
  wlanLed.position.set(0.02, 0.052, -0.66);
  const antennaPostA = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.09, 12), goldContactMat);
  antennaPostA.position.set(-0.1, 0.075, -0.92);
  const antennaPostB = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.09, 12), goldContactMat);
  antennaPostB.position.set(0.14, 0.075, -0.92);
  // Subtle curved coax lead wires from WLAN posts
  const coaxCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.1, 0.11, -0.92),
    new THREE.Vector3(-0.22, 0.14, -1.04),
    new THREE.Vector3(-0.34, 0.08, -1.16),
  ]);
  const coaxLead = new THREE.Mesh(new THREE.TubeGeometry(coaxCurve, 16, 0.012, 8, false), graphiteMat);
  wlanGroup.add(
    batteryContactPad,
    wlanContactPad,
    wlanCollar,
    batteryPack,
    batteryCellSeam,
    batteryBar,
    wlanShield,
    wlanLed,
    antennaPostA,
    antennaPostB,
    coaxLead,
  );
  tagInteractive(batteryPack, 'network', interactiveMeshes);
  tagInteractive(wlanShield, 'network', interactiveMeshes);
  tagInteractive(batteryBar, 'network', interactiveMeshes);
  pcbLayer.add(wlanGroup);

  // Restrained Precision Micro-Optical Bus Conduits across PCB
  const busUniforms: BusFlowUniforms[] = [];
  const busRoutes: Array<{ pts: [number, number, number][]; color: number }> = [
    {
      pts: [
        [-0.08, -0.044, 0.32],
        [0.22, -0.04, 0.06],
        [0.44, -0.04, -0.18],
      ],
      color: 0x38bdf8,
    },
    {
      pts: [
        [0.24, -0.044, 0.64],
        [0.54, -0.044, 0.68],
        [0.72, -0.04, 0.68],
      ],
      color: 0xe84c22,
    },
    {
      pts: [
        [-0.78, -0.044, 0.14],
        [-0.56, -0.044, 0.36],
        [-0.4, -0.04, 0.46],
      ],
      color: 0xcbd5e1,
    },
  ];
  for (const route of busRoutes) {
    const curve = new THREE.CatmullRomCurve3(route.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const flowPack = createBusFlowMaterial(route.color);
    const conduit = new THREE.Mesh(new THREE.TubeGeometry(curve, 28, 0.011, 8, false), flowPack.material);
    pcbLayer.add(conduit);
    busUniforms.push(flowPack.uniforms);
  }

  // =========================================================
  // LAYER 2: 16-Core CPU Compute Array + Discrete GPU & VRAM
  // =========================================================
  const cpuSocket = new THREE.Mesh(new RoundedBoxGeometry(1.16, 0.07, 1.16, 3, 0.02), graphiteMat);
  cpuSocket.position.set(-0.24, 0.01, 0.56);
  siliconLayer.add(cpuSocket);
  tagInteractive(cpuSocket, 'cpu', interactiveMeshes);

  // Machined metallic socket retention frame around CPU array
  const cpuFrame = new THREE.Mesh(new RoundedBoxGeometry(1.22, 0.032, 1.22, 3, 0.014), brushedTitaniumMat);
  cpuFrame.position.set(-0.24, -0.005, 0.56);
  siliconLayer.add(cpuFrame);
  tagInteractive(cpuFrame, 'cpu', interactiveMeshes);

  const cpuCoreMeshes: THREE.Mesh[] = [];
  const coreGeom = new RoundedBoxGeometry(0.182, 0.028, 0.182, 2, 0.008);
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      const chip = new THREE.Mesh(coreGeom, baseCoreMat.clone());
      chip.position.set(-0.6 + col * 0.24, 0.056, 0.2 + row * 0.24);
      cpuCoreMeshes.push(chip);
      siliconLayer.add(chip);
      tagInteractive(chip, 'cpu', interactiveMeshes);
    }
  }

  // Discrete GPU Package + Glossy Lithography Die + 4 GDDR6 Modules
  const gpuGroup = new THREE.Group();
  gpuGroup.position.set(0.68, 0.02, -0.44);
  const gpuSubstrate = new THREE.Mesh(new RoundedBoxGeometry(1.06, 0.065, 0.98, 3, 0.02), darkAnodizedMat);
  const gpuDieShim = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.03, 0.52, 3, 0.012), brushedTitaniumMat);
  gpuDieShim.position.set(0, 0.038, 0);
  const gpuDiePack = createSiliconDieMaterial(0x38bdf8);
  const gpuDie = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.07, 0.44, 3, 0.014), gpuDiePack.material);
  gpuDie.position.set(0, 0.056, 0);
  gpuGroup.add(gpuSubstrate, gpuDieShim, gpuDie);
  tagInteractive(gpuSubstrate, 'gpu', interactiveMeshes);
  tagInteractive(gpuDieShim, 'gpu', interactiveMeshes);
  tagInteractive(gpuDie, 'gpu', interactiveMeshes);

  const vramGeom = new RoundedBoxGeometry(0.15, 0.05, 0.24, 3, 0.012);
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
  // LAYER 3: Vapor Chamber Heatpipes, High-Density CNC Fin Stack & Turbine
  // =========================================================
  const cpuColdPlate = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.044, 0.42, 4, 0.012), brushedTitaniumMat);
  cpuColdPlate.position.set(-0.24, 0.125, 0.56);
  const cpuColdCap = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.018, 0.28, 3, 0.006), heatpipeMat);
  cpuColdCap.position.set(-0.24, 0.15, 0.56);
  const gpuColdPlate = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.044, 0.38, 4, 0.012), brushedTitaniumMat);
  gpuColdPlate.position.set(0.68, 0.125, -0.44);
  const gpuColdCap = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.018, 0.24, 3, 0.006), heatpipeMat);
  gpuColdCap.position.set(0.68, 0.15, -0.44);
  coolingLayer.add(cpuColdPlate, cpuColdCap, gpuColdPlate, gpuColdCap);
  tagInteractive(cpuColdPlate, 'thermals', interactiveMeshes);
  tagInteractive(gpuColdPlate, 'thermals', interactiveMeshes);

  // Quadruple low-profile swept sintered copper vapor heatpipes
  const pipeCurves: THREE.CatmullRomCurve3[] = [
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.32, 0.155, 0.56),
      new THREE.Vector3(-0.64, 0.18, 0.14),
      new THREE.Vector3(-0.78, 0.22, -0.48),
      new THREE.Vector3(-0.88, 0.25, -1.08),
    ]),
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.16, 0.155, 0.52),
      new THREE.Vector3(-0.22, 0.18, -0.02),
      new THREE.Vector3(-0.34, 0.22, -0.58),
      new THREE.Vector3(-0.42, 0.25, -1.08),
    ]),
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.68, 0.155, -0.44),
      new THREE.Vector3(0.68, 0.2, -0.78),
      new THREE.Vector3(0.56, 0.25, -1.08),
    ]),
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.54, 0.155, -0.36),
      new THREE.Vector3(0.2, 0.2, -0.62),
      new THREE.Vector3(0.12, 0.25, -1.08),
    ]),
  ];

  for (const curve of pipeCurves) {
    const pipe = new THREE.Mesh(new THREE.TubeGeometry(curve, 44, 0.025, 14, false), heatpipeMat);
    coolingLayer.add(pipe);
    tagInteractive(pipe, 'thermals', interactiveMeshes);
  }

  // High-Density 52-Fin Machined Aluminum Vapor Exhaust Stack + Anodized Rails
  const finCount = 52;
  const finGeom = new THREE.BoxGeometry(0.011, 0.24, 0.42);
  const finStack = new THREE.InstancedMesh(finGeom, machinedAluminumMat, finCount);
  const finMatrix = new THREE.Matrix4();
  for (let i = 0; i < finCount; i += 1) {
    finMatrix.makeTranslation(-1.14 + i * 0.044, 0.26, -1.14);
    finStack.setMatrixAt(i, finMatrix);
  }
  const finTopRailL = new THREE.Mesh(new RoundedBoxGeometry(2.36, 0.018, 0.04, 2, 0.005), brushedTitaniumMat);
  finTopRailL.position.set(-0.02, 0.39, -0.96);
  const finTopRailR = new THREE.Mesh(new RoundedBoxGeometry(2.36, 0.018, 0.04, 2, 0.005), darkAnodizedMat);
  finTopRailR.position.set(-0.02, 0.39, -1.32);
  coolingLayer.add(finStack, finTopRailL, finTopRailR);
  tagInteractive(finStack, 'thermals', interactiveMeshes);
  tagInteractive(finTopRailL, 'thermals', interactiveMeshes);

  // Precision Stepped CNC 11-Blade Axial Turbine Assembly with Grounded Stator Housing
  const fanHousing = new THREE.Group();
  fanHousing.position.set(-0.32, 0.21, -0.72);
  const shroudWall = new THREE.Mesh(
    new THREE.CylinderGeometry(0.455, 0.465, 0.145, 56, 1, true),
    darkAnodizedMat,
  );
  const shroudBasePlate = new THREE.Mesh(
    new RoundedBoxGeometry(0.98, 0.024, 0.96, 3, 0.01),
    graphiteMat,
  );
  shroudBasePlate.position.y = -0.082;
  const shroudOuter = new THREE.Mesh(new THREE.TorusGeometry(0.455, 0.026, 16, 60), darkAnodizedMat);
  shroudOuter.rotation.x = Math.PI / 2;
  shroudOuter.position.y = 0.068;
  const shroudBevel = new THREE.Mesh(new THREE.TorusGeometry(0.435, 0.01, 14, 60), machinedAluminumMat);
  shroudBevel.rotation.x = Math.PI / 2;
  shroudBevel.position.y = 0.078;
  const statorArmGeom = new THREE.BoxGeometry(0.86, 0.014, 0.028);
  const statorArmA = new THREE.Mesh(statorArmGeom, graphiteMat);
  statorArmA.position.y = -0.056;
  const statorArmB = new THREE.Mesh(statorArmGeom, graphiteMat);
  statorArmB.position.y = -0.056;
  statorArmB.rotation.y = Math.PI * 0.5;
  fanHousing.add(shroudWall, shroudBasePlate, shroudOuter, shroudBevel, statorArmA, statorArmB);
  tagInteractive(shroudOuter, 'thermals', interactiveMeshes);
  tagInteractive(shroudWall, 'thermals', interactiveMeshes);

  const fanRotor = new THREE.Group();
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.125, 0.072, 32), machinedAluminumMat);
  const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.08, 24), brushedTitaniumMat);
  fanRotor.add(hub, hubCap);
  tagInteractive(hub, 'thermals', interactiveMeshes);

  const bladeGeom = new RoundedBoxGeometry(0.27, 0.012, 0.064, 2, 0.004);
  for (let b = 0; b < 11; b += 1) {
    const bladeWrap = new THREE.Group();
    bladeWrap.rotation.y = (b / 11) * Math.PI * 2;
    const blade = new THREE.Mesh(bladeGeom, graphiteMat);
    blade.position.set(0.23, 0, 0);
    blade.rotation.x = 0.46;
    blade.rotation.z = -0.06;
    bladeWrap.add(blade);
    fanRotor.add(bladeWrap);
    tagInteractive(blade, 'thermals', interactiveMeshes);
  }
  fanHousing.add(fanRotor);
  coolingLayer.add(fanHousing);

  // Subtle Thermal Exhaust Haze Plume behind rear fin stack
  const plumeCount = 42;
  const exhaustPositions = new Float32Array(plumeCount * 3);
  const exhaustSeeds = new Float32Array(plumeCount);
  for (let i = 0; i < plumeCount; i += 1) {
    exhaustSeeds[i] = i / plumeCount;
    exhaustPositions[i * 3] = -1.05 + (i / plumeCount) * 2.1;
    exhaustPositions[i * 3 + 1] = 0.28;
    exhaustPositions[i * 3 + 2] = -1.35;
  }
  const exhaustGeom = new THREE.BufferGeometry();
  exhaustGeom.setAttribute('position', new THREE.BufferAttribute(exhaustPositions, 3));
  const exhaustMat = new THREE.PointsMaterial({
    color: 0xe87949,
    size: 0.048,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const exhaustPlume = new THREE.Points(exhaustGeom, exhaustMat);
  coolingLayer.add(exhaustPlume);

  // =========================================================
  // LAYER 4: Precision Flush Vernier Containment Rings & Optical Security Shell
  // =========================================================
  const rings: THREE.Mesh[] = [];
  const ringSpecs: Array<{ radius: number; tube: number; tilt: [number, number, number]; yOff: number; mat: THREE.Material }> = [
    { radius: 2.12, tube: 0.006, tilt: [Math.PI * 0.5, 0, 0], yOff: -0.22, mat: outerRingMat },
    { radius: 2.34, tube: 0.005, tilt: [Math.PI * 0.496, 0.03, 0.015], yOff: -0.14, mat: brushedTitaniumMat },
  ];
  for (const spec of ringSpecs) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(spec.radius, spec.tube, 14, 128), spec.mat);
    ring.rotation.set(...spec.tilt);
    ring.position.y = spec.yOff;
    rings.push(ring);
    shieldLayer.add(ring);
    tagInteractive(ring, 'shield', interactiveMeshes);
  }

  // Subtle Engraved Precision Index Posts around primary bezel ring
  const tickGeom = new RoundedBoxGeometry(0.045, 0.012, 0.012, 2, 0.003);
  const tickMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.62, 0.65, 0.7),
    emissive: 0xe84c22,
    emissiveIntensity: 0.14,
    metalness: 0.95,
    roughness: 0.24,
    envMap: env,
    envMapIntensity: 0.85,
  });
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2;
    const node = new THREE.Mesh(tickGeom, tickMat);
    node.position.set(Math.cos(angle) * 2.12, Math.sin(angle) * 2.12, 0);
    node.rotation.z = angle;
    rings[0]!.add(node);
  }

  // Grounded Flush PCB Signal Hairlines (hugging board top plane cleanly without floating loops)
  const telemetryArcUniforms: BusFlowUniforms[] = [];
  const telemetryArcRoutes: Array<{ pts: [number, number, number][]; color: number }> = [
    {
      pts: [
        [-0.24, -0.048, 0.56],
        [-0.78, -0.048, 0.96],
        [-1.32, -0.048, 1.32],
      ],
      color: 0x38bdf8,
    },
    {
      pts: [
        [0.68, -0.048, -0.44],
        [1.12, -0.048, -0.78],
        [1.4, -0.048, -1.24],
      ],
      color: 0xe84c22,
    },
  ];
  for (const arc of telemetryArcRoutes) {
    const curve = new THREE.CatmullRomCurve3(arc.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const arcPack = createBusFlowMaterial(arc.color);
    arcPack.uniforms.uSpeed.value = 0.75;
    arcPack.uniforms.uIntensity.value = 0.26;
    const arcMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 32, 0.0055, 8, false), arcPack.material);
    pcbLayer.add(arcMesh);
    telemetryArcUniforms.push(arcPack.uniforms);
  }

  // Fresnel Optical Containment Dome (active mostly in Security inspection)
  const shieldPack = createShieldDomeMaterial(0x32d74b);
  const shieldDome = new THREE.Mesh(new THREE.SphereGeometry(2.58, 40, 28), shieldPack.material);
  shieldLayer.add(shieldDome);

  // Sweeping Optical Scan Plane across the hardware strata
  const scanPack = createScanBeamMaterial(0x38bdf8);
  const scanBeamMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 3.7, 1, 1), scanPack.material);
  scanBeamMesh.rotation.x = -Math.PI / 2;
  scanBeamMesh.position.y = 0.22;
  scanBeamMesh.renderOrder = 4;
  root.add(scanBeamMesh);

  // Subtle Interactive Focus Halo Ring for hovered/selected subsystem
  const focusHaloMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const focusHalo = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.36, 36), focusHaloMat);
  focusHalo.rotation.x = -Math.PI / 2;
  root.add(focusHalo);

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
    cpu: makeAnchor(siliconLayer, -0.24, 0.22, 0.56),
    gpu: makeAnchor(siliconLayer, 0.68, 0.22, -0.44),
    nvme: makeAnchor(pcbLayer, 0.96, 0.18, 0.68),
    thermals: makeAnchor(coolingLayer, -0.18, 0.44, -0.98),
    network: makeAnchor(pcbLayer, -1.06, 0.16, -0.72),
    shield: makeAnchor(shieldLayer, 1.56, 0.24, -1.16),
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
    focusHalo,
    focusHaloMat,
    exhaustPlume,
    exhaustPositions,
    exhaustSeeds,
    exhaustMat,
    shieldUniforms: shieldPack.uniforms,
    gpuDieUniforms: gpuDiePack.uniforms,
    busUniforms,
    scanBeamMesh,
    scanBeamUniforms: scanPack.uniforms,
    telemetryArcUniforms,
    heatpipeMat,
    nvmeBarMat,
    wlanLedMat,
    batteryLedMat,
    outerRingMat,
    subsystemAnchors,
    interactiveMeshes,
  };
}
