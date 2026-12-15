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

/** Smooth bellmouth intake venturi profile spun cleanly via LatheGeometry */
function createVenturiBellmouthGeometry(innerR: number, outerR: number, height: number): THREE.LatheGeometry {
  const pts: THREE.Vector2[] = [
    new THREE.Vector2(outerR, -height * 0.5),
    new THREE.Vector2(outerR, height * 0.34),
    new THREE.Vector2(outerR - 0.014, height * 0.48),
    new THREE.Vector2(innerR + 0.022, height * 0.5),
    new THREE.Vector2(innerR + 0.005, height * 0.32),
    new THREE.Vector2(innerR, 0),
    new THREE.Vector2(innerR + 0.008, -height * 0.5),
    new THREE.Vector2(outerR, -height * 0.5),
  ];
  const geom = new THREE.LatheGeometry(pts, 72);
  geom.computeVertexNormals();
  return geom;
}

/** Aerodynamic swept turbofan blade via thin beveled ExtrudeGeometry */
function createSweptBladeGeometry(): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(0.085, -0.02);
  shape.bezierCurveTo(0.17, -0.032, 0.28, -0.022, 0.365, 0.006);
  shape.bezierCurveTo(0.376, 0.016, 0.372, 0.036, 0.352, 0.044);
  shape.bezierCurveTo(0.27, 0.028, 0.17, 0.016, 0.085, 0.018);
  shape.closePath();

  const geom = new THREE.ExtrudeGeometry(shape, {
    depth: 0.008,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 16,
  });
  geom.center();
  return geom;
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
  // Precision Apple Studio & Aerospace CNC Material Calibration
  // =========================================================
  const darkAnodizedMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.055, 0.062, 0.076),
    normalMap: textures?.darkAnodized.normalMap ?? null,
    roughnessMap: textures?.darkAnodized.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.24, 0.24),
    metalness: 0.65,
    roughness: textures ? 0.84 : 0.32,
    envMap: env,
    envMapIntensity: 0.96,
  });

  const machinedAluminumMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.84, 0.87, 0.91),
    map: textures?.machinedAluminum.map ?? null,
    normalMap: textures?.machinedAluminum.normalMap ?? null,
    roughnessMap: textures?.machinedAluminum.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.2, 0.2),
    metalness: 1.0,
    roughness: textures ? 0.8 : 0.18,
    envMap: env,
    envMapIntensity: 1.05,
  });

  const brushedTitaniumMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.42, 0.45, 0.51),
    map: textures?.brushedTitanium.map ?? null,
    normalMap: textures?.brushedTitanium.normalMap ?? null,
    roughnessMap: textures?.brushedTitanium.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.28, 0.28),
    metalness: 1.0,
    roughness: textures ? 0.84 : 0.22,
    envMap: env,
    envMapIntensity: 0.98,
  });

  const graphiteMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.048, 0.056, 0.07),
    normalMap: textures?.darkAnodized.normalMap ?? null,
    roughnessMap: textures?.darkAnodized.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.24, 0.24),
    metalness: 0.52,
    roughness: textures ? 0.88 : 0.34,
    envMap: env,
    envMapIntensity: 0.78,
  });

  const pcbMat = new THREE.MeshStandardMaterial({
    color: textures ? new THREE.Color(0xffffff) : new THREE.Color(0x090d12),
    map: textures?.pcbBoard.map ?? null,
    normalMap: textures?.pcbBoard.normalMap ?? null,
    roughnessMap: textures?.pcbBoard.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.4, 0.4),
    metalness: 0.18,
    roughness: 0.86,
    envMap: env,
    envMapIntensity: 0.58,
  });

  const goldContactMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.92, 0.7, 0.3),
    normalMap: textures?.machinedAluminum.normalMap ?? null,
    roughnessMap: textures?.machinedAluminum.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.22, 0.22),
    metalness: 1.0,
    roughness: textures ? 0.86 : 0.19,
    envMap: env,
    envMapIntensity: 0.96,
  });

  const heatpipeMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.76, 0.39, 0.22),
    map: textures?.copperHeatpipe.map ?? null,
    normalMap: textures?.copperHeatpipe.normalMap ?? null,
    roughnessMap: textures?.copperHeatpipe.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.28, 0.28),
    emissive: 0x120501,
    emissiveIntensity: 0.04,
    metalness: 1.0,
    roughness: textures ? 0.82 : 0.21,
    envMap: env,
    envMapIntensity: 0.94,
  });

  const sapphireGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x0b121c,
    metalness: 0.06,
    roughness: 0.07,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.26,
    reflectivity: 0.95,
    envMap: env,
    envMapIntensity: 1.35,
    depthWrite: false,
  });

  const nvmeBarMat = new THREE.MeshStandardMaterial({
    color: 0x3b3556,
    emissive: 0xa78bfa,
    emissiveIntensity: 0.35,
    metalness: 0.7,
    roughness: 0.22,
    envMap: env,
    envMapIntensity: 0.8,
  });

  const wlanLedMat = new THREE.MeshStandardMaterial({
    color: 0x26444b,
    emissive: 0x5eead4,
    emissiveIntensity: 0.38,
    metalness: 0.65,
    roughness: 0.22,
    envMap: env,
    envMapIntensity: 0.8,
  });

  const batteryLedMat = new THREE.MeshStandardMaterial({
    color: 0x26322d,
    emissive: 0x32d74b,
    emissiveIntensity: 0.34,
    metalness: 0.65,
    roughness: 0.24,
    envMap: env,
    envMapIntensity: 0.78,
  });

  const outerRingMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.32, 0.35, 0.41),
    normalMap: textures?.brushedTitanium.normalMap ?? null,
    roughnessMap: textures?.brushedTitanium.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.2, 0.2),
    emissive: 0xe84c22,
    emissiveIntensity: 0.02,
    metalness: 0.96,
    roughness: textures ? 0.74 : 0.2,
    envMap: env,
    envMapIntensity: 0.92,
  });

  const coreHairlineMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.62, 0.76, 0.88),
    emissive: new THREE.Color(0x38bdf8),
    emissiveIntensity: 0.62,
    metalness: 0.2,
    roughness: 0.2,
  });

  const baseCoreMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.045, 0.055, 0.075),
    map: textures?.brushedTitanium.map ?? null,
    normalMap: textures?.brushedTitanium.normalMap ?? null,
    roughnessMap: textures?.brushedTitanium.roughnessMap ?? null,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.025,
    metalness: 0.95,
    roughness: textures ? 0.78 : 0.18,
    envMap: env,
    envMapIntensity: 0.96,
  });

  const contactPadMat = new THREE.MeshStandardMaterial({
    color: 0x040609,
    metalness: 0.05,
    roughness: 0.96,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  });

  // =========================================================
  // LAYER 0: Sculpted Stepped CNC Billet Chassis & Precision Intake Plinth
  // =========================================================
  const lowerFootTrim = new THREE.Mesh(new RoundedBoxGeometry(3.22, 0.06, 3.22, 6, 0.12), graphiteMat);
  lowerFootTrim.position.y = -0.46;
  baseLayer.add(lowerFootTrim);

  const lowerSkirt = new THREE.Mesh(new RoundedBoxGeometry(3.48, 0.28, 3.48, 6, 0.16), darkAnodizedMat);
  lowerSkirt.position.y = -0.33;
  baseLayer.add(lowerSkirt);

  // Sculpted diamond-chamfered brushed aluminum unibody rim
  const titaniumCollar = new THREE.Mesh(new RoundedBoxGeometry(3.26, 0.085, 3.26, 6, 0.11), brushedTitaniumMat);
  titaniumCollar.position.y = -0.175;
  baseLayer.add(titaniumCollar);

  const topDeckLip = new THREE.Mesh(new RoundedBoxGeometry(3.14, 0.025, 3.14, 5, 0.08), machinedAluminumMat);
  topDeckLip.position.y = -0.132;
  baseLayer.add(topDeckLip);

  // Precision milled CNC perimeter intake louvers around all four chamfer skirts
  const sideLouverGeom = new RoundedBoxGeometry(0.032, 0.095, 0.048, 2, 0.008);
  const sideLouverInst = new THREE.InstancedMesh(sideLouverGeom, machinedAluminumMat, 48);
  const lMat = new THREE.Matrix4();
  let lIdx = 0;
  for (let i = 0; i < 12; i += 1) {
    const pos = -1.1 + i * 0.2;
    lMat.makeTranslation(-1.735, -0.33, pos);
    sideLouverInst.setMatrixAt(lIdx++, lMat);
    lMat.makeTranslation(1.735, -0.33, pos);
    sideLouverInst.setMatrixAt(lIdx++, lMat);
    lMat.makeRotationY(Math.PI * 0.5);
    lMat.setPosition(pos, -0.33, -1.735);
    sideLouverInst.setMatrixAt(lIdx++, lMat);
    lMat.setPosition(pos, -0.33, 1.735);
    sideLouverInst.setMatrixAt(lIdx++, lMat);
  }
  baseLayer.add(sideLouverInst);

  // Four flush brushed-titanium corner pillars with countersunk brass fasteners
  const postGeom = new THREE.CylinderGeometry(0.068, 0.072, 0.28, 24);
  const boltGeom = new THREE.CylinderGeometry(0.032, 0.032, 0.02, 6);
  for (const px of [-1.36, 1.36]) {
    for (const pz of [-1.36, 1.36]) {
      const post = new THREE.Mesh(postGeom, brushedTitaniumMat);
      post.position.set(px, -0.055, pz);
      const bolt = new THREE.Mesh(boltGeom, goldContactMat);
      bolt.position.set(px, 0.092, pz);
      baseLayer.add(post, bolt);
    }
  }

  // =========================================================
  // LAYER 1: Orthogonal Substrate Cavity, Fluted VRM, Grooved NVMe & RF Vault
  // =========================================================
  const pcbBoard = new THREE.Mesh(new RoundedBoxGeometry(2.94, 0.07, 2.94, 4, 0.06), pcbMat);
  pcbBoard.position.y = -0.105;
  pcbLayer.add(pcbBoard);

  // Precision cavity isolation bezel rails along front & side perimeters
  const deckRimF = new THREE.Mesh(new RoundedBoxGeometry(2.86, 0.026, 0.052, 2, 0.008), brushedTitaniumMat);
  deckRimF.position.set(0, -0.066, 1.41);
  const deckRimB = new THREE.Mesh(new RoundedBoxGeometry(2.86, 0.026, 0.052, 2, 0.008), brushedTitaniumMat);
  deckRimB.position.set(0, -0.066, -1.41);
  pcbLayer.add(deckRimF, deckRimB);

  const cpuPad = new THREE.Mesh(new RoundedBoxGeometry(1.28, 0.012, 1.28, 2, 0.004), contactPadMat);
  cpuPad.position.set(-0.24, -0.064, 0.56);
  const cpuStandoffBezel = new THREE.Mesh(new RoundedBoxGeometry(1.22, 0.012, 1.22, 2, 0.004), goldContactMat);
  cpuStandoffBezel.position.set(-0.24, -0.058, 0.56);
  pcbLayer.add(cpuPad, cpuStandoffBezel);

  const gpuPad = new THREE.Mesh(new RoundedBoxGeometry(1.12, 0.012, 1.04, 2, 0.004), contactPadMat);
  gpuPad.position.set(0.68, -0.064, -0.4);
  const gpuStandoffBezel = new THREE.Mesh(new RoundedBoxGeometry(1.06, 0.012, 0.98, 2, 0.004), brushedTitaniumMat);
  gpuStandoffBezel.position.set(0.68, -0.058, -0.4);
  pcbLayer.add(gpuPad, gpuStandoffBezel);

  // Micro-milled fluted anodized VRM heatsink bars
  const vrmFrontRail = new THREE.Mesh(new RoundedBoxGeometry(0.96, 0.072, 0.13, 3, 0.014), darkAnodizedMat);
  vrmFrontRail.position.set(-0.24, -0.04, 1.23);
  const vrmFrontCap = new THREE.Mesh(new RoundedBoxGeometry(0.92, 0.012, 0.036, 2, 0.004), machinedAluminumMat);
  vrmFrontCap.position.set(-0.24, 0.0, 1.23);
  const vrmSideRail = new THREE.Mesh(new RoundedBoxGeometry(0.13, 0.072, 0.78, 3, 0.014), darkAnodizedMat);
  vrmSideRail.position.set(1.26, -0.04, -0.4);
  const vrmSideCap = new THREE.Mesh(new RoundedBoxGeometry(0.036, 0.012, 0.74, 2, 0.004), machinedAluminumMat);
  vrmSideCap.position.set(1.26, 0.0, -0.4);
  pcbLayer.add(vrmFrontRail, vrmFrontCap, vrmSideRail, vrmSideCap);
  tagInteractive(vrmFrontRail, 'cpu', interactiveMeshes);
  tagInteractive(vrmSideRail, 'gpu', interactiveMeshes);

  const slitGeom = new THREE.BoxGeometry(0.01, 0.022, 0.136);
  const vrmSlits = new THREE.InstancedMesh(slitGeom, brushedTitaniumMat, 14);
  const sMat = new THREE.Matrix4();
  for (let i = 0; i < 14; i += 1) {
    sMat.makeTranslation(-0.66 + i * 0.064, -0.008, 1.23);
    vrmSlits.setMatrixAt(i, sMat);
  }
  pcbLayer.add(vrmSlits);

  // Grooved CNC M.2 2280 NVMe Thermal Armor Block
  const nvmeGroup = new THREE.Group();
  nvmeGroup.position.set(0.94, -0.028, 0.66);
  const nvmeContactPad = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.012, 1.28, 2, 0.005), contactPadMat);
  nvmeContactPad.position.set(0, -0.034, -0.02);
  const nvmeSlot = new THREE.Mesh(new RoundedBoxGeometry(0.6, 0.05, 0.11, 2, 0.01), graphiteMat);
  nvmeSlot.position.set(0, -0.01, -0.58);
  const nvmeSubstrate = new THREE.Mesh(new RoundedBoxGeometry(0.54, 0.032, 1.14, 2, 0.01), darkAnodizedMat);
  const nvmeArmor = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.046, 0.98, 3, 0.012), darkAnodizedMat);
  nvmeArmor.position.set(0, 0.03, 0.04);
  const nvmeBadge = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.01, 0.52, 2, 0.004), brushedTitaniumMat);
  nvmeBadge.position.set(0, 0.056, 0.12);
  for (let r = -2; r <= 2; r += 1) {
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.01, 0.84), machinedAluminumMat);
    ridge.position.set(r * 0.088, 0.056, 0.04);
    nvmeGroup.add(ridge);
  }
  const nvmeScrew = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.026, 16), goldContactMat);
  nvmeScrew.position.set(0, 0.028, 0.55);
  const nvmeLedBar = new THREE.Mesh(new RoundedBoxGeometry(0.22, 0.007, 0.014, 2, 0.003), nvmeBarMat);
  nvmeLedBar.position.set(0, 0.056, -0.4);
  nvmeGroup.add(nvmeContactPad, nvmeSlot, nvmeSubstrate, nvmeArmor, nvmeBadge, nvmeScrew, nvmeLedBar);
  tagInteractive(nvmeSubstrate, 'nvme', interactiveMeshes);
  tagInteractive(nvmeArmor, 'nvme', interactiveMeshes);
  tagInteractive(nvmeBadge, 'nvme', interactiveMeshes);
  tagInteractive(nvmeSlot, 'nvme', interactiveMeshes);
  pcbLayer.add(nvmeGroup);

  // Dark Anodized Dual Battery Pack & Shielded WLAN Module
  const wlanGroup = new THREE.Group();
  wlanGroup.position.set(-1.02, -0.02, -0.18);
  const batteryContactPad = new THREE.Mesh(new RoundedBoxGeometry(0.6, 0.012, 1.32, 2, 0.005), contactPadMat);
  batteryContactPad.position.set(0, -0.044, 0.22);
  const batteryPack = new THREE.Mesh(new RoundedBoxGeometry(0.54, 0.082, 1.26, 4, 0.02), darkAnodizedMat);
  batteryPack.position.set(0, 0.008, 0.22);
  const batteryRibA = new THREE.Mesh(new RoundedBoxGeometry(0.55, 0.014, 0.03, 2, 0.004), brushedTitaniumMat);
  batteryRibA.position.set(0, 0.044, 0.22);
  const batteryBar = new THREE.Mesh(new RoundedBoxGeometry(0.012, 0.007, 0.22, 2, 0.003), batteryLedMat);
  batteryBar.position.set(-0.21, 0.052, 0.5);

  const wlanCollar = new THREE.Mesh(new RoundedBoxGeometry(0.44, 0.018, 0.46, 2, 0.005), graphiteMat);
  wlanCollar.position.set(0.02, -0.028, -0.76);
  const wlanShield = new THREE.Mesh(new RoundedBoxGeometry(0.4, 0.046, 0.42, 3, 0.012), brushedTitaniumMat);
  wlanShield.position.set(0.02, 0.012, -0.76);
  const wlanLed = new THREE.Mesh(new RoundedBoxGeometry(0.1, 0.007, 0.012, 2, 0.003), wlanLedMat);
  wlanLed.position.set(0.02, 0.038, -0.64);
  const antennaPostA = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.07, 14), goldContactMat);
  antennaPostA.position.set(-0.1, 0.056, -0.9);
  const antennaPostB = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.07, 14), goldContactMat);
  antennaPostB.position.set(0.14, 0.056, -0.9);
  wlanGroup.add(
    batteryContactPad,
    batteryPack,
    batteryRibA,
    batteryBar,
    wlanCollar,
    wlanShield,
    wlanLed,
    antennaPostA,
    antennaPostB,
  );
  tagInteractive(batteryPack, 'network', interactiveMeshes);
  tagInteractive(wlanShield, 'network', interactiveMeshes);
  tagInteractive(batteryBar, 'network', interactiveMeshes);
  pcbLayer.add(wlanGroup);

  // Subtle Flush Micro-Optical Substrate Channels
  const busUniforms: BusFlowUniforms[] = [];
  const busRoutes: Array<{ pts: [number, number, number][]; color: number }> = [
    {
      pts: [
        [-0.08, -0.054, 0.32],
        [0.22, -0.054, 0.06],
        [0.44, -0.054, -0.18],
      ],
      color: 0x38bdf8,
    },
    {
      pts: [
        [0.24, -0.054, 0.64],
        [0.54, -0.054, 0.66],
        [0.72, -0.054, 0.66],
      ],
      color: 0xe84c22,
    },
    {
      pts: [
        [-0.78, -0.054, 0.14],
        [-0.56, -0.054, 0.36],
        [-0.4, -0.054, 0.46],
      ],
      color: 0xcbd5e1,
    },
  ];
  for (const route of busRoutes) {
    const curve = new THREE.CatmullRomCurve3(route.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const flowPack = createBusFlowMaterial(route.color);
    const conduit = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.0055, 8, false), flowPack.material);
    pcbLayer.add(conduit);
    busUniforms.push(flowPack.uniforms);
  }

  // =========================================================
  // LAYER 2: Sapphire-Windowed Ryzen Silicon IHS + Discrete GPU Wafer
  // =========================================================
  const cpuSocket = new THREE.Mesh(new RoundedBoxGeometry(1.16, 0.052, 1.16, 3, 0.016), graphiteMat);
  cpuSocket.position.set(-0.24, -0.012, 0.56);
  siliconLayer.add(cpuSocket);
  tagInteractive(cpuSocket, 'cpu', interactiveMeshes);

  const cpuFrame = new THREE.Mesh(new RoundedBoxGeometry(1.22, 0.028, 1.22, 3, 0.012), machinedAluminumMat);
  cpuFrame.position.set(-0.24, -0.016, 0.56);
  siliconLayer.add(cpuFrame);
  tagInteractive(cpuFrame, 'cpu', interactiveMeshes);

  const smdGeom = new THREE.BoxGeometry(0.036, 0.01, 0.02);
  const smdInst = new THREE.InstancedMesh(smdGeom, goldContactMat, 24);
  const smdM = new THREE.Matrix4();
  let smdI = 0;
  for (let i = 0; i < 6; i += 1) {
    const off = -0.4 + i * 0.16;
    smdM.makeTranslation(-0.24 + off, 0.016, 1.11);
    smdInst.setMatrixAt(smdI++, smdM);
    smdM.makeTranslation(-0.24 + off, 0.016, 0.01);
    smdInst.setMatrixAt(smdI++, smdM);
    smdM.makeRotationY(Math.PI * 0.5);
    smdM.setPosition(0.31, 0.016, 0.56 + off);
    smdInst.setMatrixAt(smdI++, smdM);
    smdM.setPosition(-0.79, 0.016, 0.56 + off);
    smdInst.setMatrixAt(smdI++, smdM);
  }
  siliconLayer.add(smdInst);

  const cpuCoreMeshes: THREE.Mesh[] = [];
  const coreGeom = new RoundedBoxGeometry(0.184, 0.02, 0.184, 2, 0.005);
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      const chip = new THREE.Mesh(coreGeom, baseCoreMat.clone());
      chip.position.set(-0.6 + col * 0.24, 0.028, 0.2 + row * 0.24);
      cpuCoreMeshes.push(chip);
      siliconLayer.add(chip);
      tagInteractive(chip, 'cpu', interactiveMeshes);
    }
  }

  // Crystal smoked-sapphire optical inspection lid framed above the 16-core die bay
  const cpuSapphirePane = new THREE.Mesh(new RoundedBoxGeometry(1.06, 0.014, 1.06, 3, 0.006), sapphireGlassMat);
  cpuSapphirePane.position.set(-0.24, 0.056, 0.56);
  cpuSapphirePane.renderOrder = 3;
  siliconLayer.add(cpuSapphirePane);

  // Discrete GPU Package + Iridescent Lithography Wafer Die + GDDR6 Array
  const gpuGroup = new THREE.Group();
  gpuGroup.position.set(0.68, -0.008, -0.4);
  const gpuSubstrate = new THREE.Mesh(new RoundedBoxGeometry(1.04, 0.052, 0.96, 3, 0.016), darkAnodizedMat);
  const gpuDieShim = new THREE.Mesh(new RoundedBoxGeometry(0.58, 0.022, 0.54, 3, 0.01), machinedAluminumMat);
  gpuDieShim.position.set(0, 0.028, 0);
  const gpuDiePack = createSiliconDieMaterial(0x38bdf8);
  const gpuDie = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.036, 0.44, 3, 0.01), gpuDiePack.material);
  gpuDie.position.set(0, 0.038, 0);
  const gpuSapphirePane = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.012, 0.52, 2, 0.005), sapphireGlassMat);
  gpuSapphirePane.position.set(0, 0.062, 0);
  gpuSapphirePane.renderOrder = 3;
  gpuGroup.add(gpuSubstrate, gpuDieShim, gpuDie, gpuSapphirePane);
  tagInteractive(gpuSubstrate, 'gpu', interactiveMeshes);
  tagInteractive(gpuDieShim, 'gpu', interactiveMeshes);
  tagInteractive(gpuDie, 'gpu', interactiveMeshes);

  const vramGeom = new RoundedBoxGeometry(0.15, 0.034, 0.23, 3, 0.008);
  const vramOffsets: Array<[number, number, number]> = [
    [-0.36, 0.032, -0.17],
    [-0.36, 0.032, 0.17],
    [0.36, 0.032, -0.17],
    [0.36, 0.032, 0.17],
  ];
  for (const [vx, vy, vz] of vramOffsets) {
    const vram = new THREE.Mesh(vramGeom, graphiteMat);
    vram.position.set(vx, vy, vz);
    gpuGroup.add(vram);
    tagInteractive(vram, 'gpu', interactiveMeshes);
  }
  siliconLayer.add(gpuGroup);

  // =========================================================
  // LAYER 3: Cylindrical Precision CNC Radial Fin Turbine & Copper Vapor Core
  // =========================================================
  const cpuColdPlate = new THREE.Mesh(new RoundedBoxGeometry(0.54, 0.04, 0.44, 4, 0.012), brushedTitaniumMat);
  cpuColdPlate.position.set(-0.24, 0.088, 0.54);
  const cpuClampCap = new THREE.Mesh(new RoundedBoxGeometry(0.38, 0.016, 0.3, 3, 0.006), darkAnodizedMat);
  cpuClampCap.position.set(-0.24, 0.114, 0.54);

  const gpuColdPlate = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.04, 0.4, 4, 0.012), brushedTitaniumMat);
  gpuColdPlate.position.set(0.68, 0.088, -0.4);
  const gpuClampCap = new THREE.Mesh(new RoundedBoxGeometry(0.34, 0.016, 0.28, 3, 0.006), darkAnodizedMat);
  gpuClampCap.position.set(0.68, 0.114, -0.4);
  coolingLayer.add(cpuColdPlate, cpuClampCap, gpuColdPlate, gpuClampCap);
  tagInteractive(cpuColdPlate, 'thermals', interactiveMeshes);
  tagInteractive(gpuColdPlate, 'thermals', interactiveMeshes);

  // Machined Saddle Plinth anchoring the Cylindrical Turbine Core onto the chassis rear
  const zTurbine = -0.82;
  const saddleBase = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.92, 0.12, 64), darkAnodizedMat);
  saddleBase.position.set(0, 0.11, zTurbine);
  const saddleBezel = new THREE.Mesh(new THREE.CylinderGeometry(0.82, 0.86, 0.036, 64), brushedTitaniumMat);
  saddleBezel.position.set(0, 0.185, zTurbine);
  const saddleRim = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.011, 16, 80), machinedAluminumMat);
  saddleRim.rotation.x = Math.PI * 0.5;
  saddleRim.position.set(0, 0.204, zTurbine);
  coolingLayer.add(saddleBase, saddleBezel, saddleRim);
  tagInteractive(saddleBase, 'thermals', interactiveMeshes);

  // Swept Sintered-Copper Vapor Chamber Pipes arching from CPU/GPU dies into the turbine core
  const pipeCurves: THREE.CatmullRomCurve3[] = [
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.34, 0.118, 0.52),
      new THREE.Vector3(-0.56, 0.14, 0.12),
      new THREE.Vector3(-0.52, 0.42, -0.34),
      new THREE.Vector3(-0.38, 0.88, -0.58),
    ]),
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.14, 0.118, 0.52),
      new THREE.Vector3(-0.22, 0.15, 0.06),
      new THREE.Vector3(-0.26, 0.48, -0.38),
      new THREE.Vector3(-0.22, 0.96, -0.64),
    ]),
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.6, 0.118, -0.4),
      new THREE.Vector3(0.46, 0.24, -0.52),
      new THREE.Vector3(0.32, 0.64, -0.54),
      new THREE.Vector3(0.24, 0.98, -0.64),
    ]),
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.74, 0.118, -0.4),
      new THREE.Vector3(0.76, 0.28, -0.66),
      new THREE.Vector3(0.64, 0.72, -0.68),
      new THREE.Vector3(0.42, 0.98, -0.74),
    ]),
  ];
  for (const curve of pipeCurves) {
    const pipe = new THREE.Mesh(new THREE.TubeGeometry(curve, 52, 0.022, 16, false), heatpipeMat);
    coolingLayer.add(pipe);
    tagInteractive(pipe, 'thermals', interactiveMeshes);
  }

  // Central Copper Thermal Vapor Column Inside Cylindrical Exchanger
  const vaporColumn = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.29, 0.96, 48), heatpipeMat);
  vaporColumn.position.set(0, 0.68, zTurbine);
  coolingLayer.add(vaporColumn);
  tagInteractive(vaporColumn, 'thermals', interactiveMeshes);

  // 20 Stacked Machined Aluminum Radial Heatsink Discs (Heavy CNC Billets, zero moire shimmer)
  const finDiscCount = 20;
  const finDiscGeom = new THREE.CylinderGeometry(0.66, 0.66, 0.017, 64);
  const finDiscInst = new THREE.InstancedMesh(finDiscGeom, machinedAluminumMat, finDiscCount);
  const dm = new THREE.Matrix4();
  for (let i = 0; i < finDiscCount; i += 1) {
    const fy = 0.27 + (i / (finDiscCount - 1)) * 0.76;
    dm.makeTranslation(0, fy, zTurbine);
    finDiscInst.setMatrixAt(i, dm);
  }
  coolingLayer.add(finDiscInst);
  tagInteractive(finDiscInst, 'thermals', interactiveMeshes);

  // Partial Open-Front Cylindrical Acoustic Shroud: 220-deg rear Dark Anodized Ribs + Top/Bottom Collars
  const ribCount = 22;
  const ribGeom = new RoundedBoxGeometry(0.032, 0.88, 0.056, 2, 0.008);
  const ribInst = new THREE.InstancedMesh(ribGeom, darkAnodizedMat, ribCount);
  const ribPos = new THREE.Vector3();
  const ribQuat = new THREE.Quaternion();
  const ribScale = new THREE.Vector3(1, 1, 1);
  const ribMat4 = new THREE.Matrix4();
  const ribEuler = new THREE.Euler();
  const arcStart = Math.PI * 0.62;
  const arcSpan = Math.PI * 1.38;
  for (let i = 0; i < ribCount; i += 1) {
    const theta = arcStart + (i / (ribCount - 1)) * arcSpan;
    const rx = Math.sin(theta) * 0.74;
    const rz = zTurbine + Math.cos(theta) * 0.74;
    ribPos.set(rx, 0.66, rz);
    ribEuler.set(0, theta, 0);
    ribQuat.setFromEuler(ribEuler);
    ribMat4.compose(ribPos, ribQuat, ribScale);
    ribInst.setMatrixAt(i, ribMat4);
  }
  coolingLayer.add(ribInst);
  tagInteractive(ribInst, 'thermals', interactiveMeshes);

  // Upper Precision Machined Compression Ring & Thin Cryo Optical Collar
  const upperCollarBase = new THREE.Mesh(new THREE.CylinderGeometry(0.77, 0.79, 0.09, 64), darkAnodizedMat);
  upperCollarBase.position.set(0, 1.12, zTurbine);
  const upperCollarRim = new THREE.Mesh(new THREE.CylinderGeometry(0.73, 0.77, 0.045, 64), brushedTitaniumMat);
  upperCollarRim.position.set(0, 1.18, zTurbine);
  const collarBevel = new THREE.Mesh(new THREE.TorusGeometry(0.73, 0.012, 18, 96), machinedAluminumMat);
  collarBevel.rotation.x = Math.PI * 0.5;
  collarBevel.position.set(0, 1.202, zTurbine);
  const collarOpticLine = new THREE.Mesh(new THREE.TorusGeometry(0.768, 0.0045, 12, 96), coreHairlineMat);
  collarOpticLine.rotation.x = Math.PI * 0.5;
  collarOpticLine.position.set(0, 1.115, zTurbine);
  coolingLayer.add(upperCollarBase, upperCollarRim, collarBevel, collarOpticLine);
  tagInteractive(upperCollarRim, 'thermals', interactiveMeshes);

  // Turned CNC Lathe Bellmouth Intake Crown + 13 Swept Aerospace Blades (Crowned atop cylinder)
  const fanHousing = new THREE.Group();
  fanHousing.position.set(0, 1.24, zTurbine);
  fanHousing.rotation.x = 0.08;
  fanHousing.scale.setScalar(1.24);
  const fanCradle = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.52, 0.075, 64), darkAnodizedMat);
  fanCradle.position.y = -0.02;
  const venturiShroud = new THREE.Mesh(createVenturiBellmouthGeometry(0.405, 0.475, 0.115), brushedTitaniumMat);
  const shroudRingTrim = new THREE.Mesh(new THREE.TorusGeometry(0.455, 0.01, 18, 84), machinedAluminumMat);
  shroudRingTrim.rotation.x = Math.PI / 2;
  shroudRingTrim.position.y = 0.056;
  const statorArmGeom = new THREE.BoxGeometry(0.8, 0.01, 0.022);
  const statorA = new THREE.Mesh(statorArmGeom, graphiteMat);
  statorA.position.y = -0.044;
  const statorB = new THREE.Mesh(statorArmGeom, graphiteMat);
  statorB.position.y = -0.044;
  statorB.rotation.y = Math.PI * 0.5;
  fanHousing.add(fanCradle, venturiShroud, shroudRingTrim, statorA, statorB);
  tagInteractive(venturiShroud, 'thermals', interactiveMeshes);

  const fanRotor = new THREE.Group();
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.122, 0.06, 48), machinedAluminumMat);
  const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.066, 36), darkAnodizedMat);
  const hubCenterPin = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.072, 24), goldContactMat);
  fanRotor.add(hub, hubCap, hubCenterPin);
  tagInteractive(hub, 'thermals', interactiveMeshes);

  const bladeGeom = createSweptBladeGeometry();
  for (let b = 0; b < 13; b += 1) {
    const bladeWrap = new THREE.Group();
    bladeWrap.rotation.y = (b / 13) * Math.PI * 2;
    const blade = new THREE.Mesh(bladeGeom, graphiteMat);
    blade.position.set(0.225, 0, 0);
    blade.rotation.x = 0.52;
    bladeWrap.add(blade);
    fanRotor.add(bladeWrap);
    tagInteractive(blade, 'thermals', interactiveMeshes);
  }
  fanHousing.add(fanRotor);
  coolingLayer.add(fanHousing);

  // Subtle Thermal Exhaust Plume rising silently above turbine intake crown
  const plumeCount = 32;
  const exhaustPositions = new Float32Array(plumeCount * 3);
  const exhaustSeeds = new Float32Array(plumeCount);
  for (let i = 0; i < plumeCount; i += 1) {
    const a = (i / plumeCount) * Math.PI * 2;
    exhaustSeeds[i] = i / plumeCount;
    exhaustPositions[i * 3] = Math.cos(a) * 0.36;
    exhaustPositions[i * 3 + 1] = 1.32;
    exhaustPositions[i * 3 + 2] = zTurbine + Math.sin(a) * 0.36;
  }
  const exhaustGeom = new THREE.BufferGeometry();
  exhaustGeom.setAttribute('position', new THREE.BufferAttribute(exhaustPositions, 3));
  const exhaustMat = new THREE.PointsMaterial({
    color: 0xe87949,
    size: 0.032,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const exhaustPlume = new THREE.Points(exhaustGeom, exhaustMat);
  coolingLayer.add(exhaustPlume);

  // =========================================================
  // LAYER 4: Calibrated Perimeter Vernier Track & Fresnel Optical Containment Dome
  // =========================================================
  const rings: THREE.Mesh[] = [];
  const primaryRing = new THREE.Mesh(new THREE.TorusGeometry(2.14, 0.0038, 16, 144), outerRingMat);
  primaryRing.rotation.set(Math.PI * 0.5, 0, 0);
  primaryRing.position.y = -0.22;
  rings.push(primaryRing);
  shieldLayer.add(primaryRing);
  tagInteractive(primaryRing, 'shield', interactiveMeshes);

  const tickGeom = new RoundedBoxGeometry(0.032, 0.009, 0.009, 2, 0.002);
  const tickMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.58, 0.62, 0.68),
    emissive: 0xe84c22,
    emissiveIntensity: 0.08,
    metalness: 0.95,
    roughness: 0.24,
    envMap: env,
    envMapIntensity: 0.85,
  });
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2;
    const node = new THREE.Mesh(tickGeom, tickMat);
    node.position.set(Math.cos(angle) * 2.14, Math.sin(angle) * 2.14, 0);
    node.rotation.z = angle;
    primaryRing.add(node);
  }

  // Grounded Flush Substrate Telemetry Traces
  const telemetryArcUniforms: BusFlowUniforms[] = [];
  const telemetryArcRoutes: Array<{ pts: [number, number, number][]; color: number }> = [
    {
      pts: [
        [-0.24, -0.056, 0.56],
        [-0.78, -0.056, 0.96],
        [-1.3, -0.056, 1.3],
      ],
      color: 0x38bdf8,
    },
    {
      pts: [
        [0.68, -0.056, -0.4],
        [1.12, -0.056, -0.76],
        [1.38, -0.056, -1.22],
      ],
      color: 0xe84c22,
    },
  ];
  for (const arc of telemetryArcRoutes) {
    const curve = new THREE.CatmullRomCurve3(arc.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const arcPack = createBusFlowMaterial(arc.color);
    arcPack.uniforms.uSpeed.value = 0.75;
    arcPack.uniforms.uIntensity.value = 0.2;
    const arcMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.0045, 8, false), arcPack.material);
    pcbLayer.add(arcMesh);
    telemetryArcUniforms.push(arcPack.uniforms);
  }

  // Fresnel Optical Containment Dome
  const shieldPack = createShieldDomeMaterial(0x32d74b);
  const shieldDome = new THREE.Mesh(new THREE.SphereGeometry(2.54, 40, 28), shieldPack.material);
  shieldLayer.add(shieldDome);

  // Sweeping Optical Scan Plane across the hardware strata
  const scanPack = createScanBeamMaterial(0x38bdf8);
  const scanBeamMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.5, 3.5, 1, 1), scanPack.material);
  scanBeamMesh.rotation.x = -Math.PI / 2;
  scanBeamMesh.position.y = 0.16;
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
  // Subsystem 3D Projection Anchors
  // =========================================================
  const makeAnchor = (parent: THREE.Object3D, x: number, y: number, z: number): THREE.Object3D => {
    const anchor = new THREE.Object3D();
    anchor.position.set(x, y, z);
    parent.add(anchor);
    return anchor;
  };

  const subsystemAnchors: Record<SubsystemId, THREE.Object3D> = {
    cpu: makeAnchor(siliconLayer, -0.24, 0.14, 0.56),
    gpu: makeAnchor(siliconLayer, 0.68, 0.14, -0.4),
    nvme: makeAnchor(pcbLayer, 0.94, 0.12, 0.66),
    thermals: makeAnchor(coolingLayer, 0, 1.24, -0.82),
    network: makeAnchor(pcbLayer, -1.02, 0.1, -0.7),
    shield: makeAnchor(shieldLayer, 1.62, -0.14, -1.32),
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
