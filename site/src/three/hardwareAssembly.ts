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
  // PBR Industrial Hardware Materials (Apple Mac Studio / Aerospace Billet Spec)
  // =========================================================
  const darkAnodizedMat = new THREE.MeshStandardMaterial({
    color: textures ? new THREE.Color(0xffffff) : new THREE.Color(0x141820),
    map: textures?.darkAnodized.map ?? null,
    normalMap: textures?.darkAnodized.normalMap ?? null,
    roughnessMap: textures?.darkAnodized.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.36, 0.36),
    metalness: 0.42,
    roughness: textures ? 0.94 : 0.32,
    envMap: env,
    envMapIntensity: 0.82,
  });

  const machinedAluminumMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.82, 0.85, 0.89),
    map: textures?.machinedAluminum.map ?? null,
    normalMap: textures?.machinedAluminum.normalMap ?? null,
    roughnessMap: textures?.machinedAluminum.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.3, 0.3),
    metalness: 1.0,
    roughness: textures ? 0.92 : 0.21,
    envMap: env,
    envMapIntensity: 0.96,
  });

  const brushedTitaniumMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.46, 0.49, 0.54),
    map: textures?.brushedTitanium.map ?? null,
    normalMap: textures?.brushedTitanium.normalMap ?? null,
    roughnessMap: textures?.brushedTitanium.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.38, 0.38),
    metalness: 1.0,
    roughness: textures ? 0.95 : 0.26,
    envMap: env,
    envMapIntensity: 0.88,
  });

  const graphiteMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.09, 0.11, 0.14),
    normalMap: textures?.darkAnodized.normalMap ?? null,
    roughnessMap: textures?.darkAnodized.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.32, 0.32),
    metalness: 0.34,
    roughness: textures ? 0.96 : 0.38,
    envMap: env,
    envMapIntensity: 0.64,
  });

  const pcbMat = new THREE.MeshStandardMaterial({
    color: textures ? new THREE.Color(0xffffff) : new THREE.Color(0x0a0e14),
    map: textures?.pcbBoard.map ?? null,
    normalMap: textures?.pcbBoard.normalMap ?? null,
    roughnessMap: textures?.pcbBoard.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.48, 0.48),
    metalness: 0.2,
    roughness: 0.84,
    envMap: env,
    envMapIntensity: 0.62,
  });

  const goldContactMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.92, 0.68, 0.26),
    normalMap: textures?.machinedAluminum.normalMap ?? null,
    roughnessMap: textures?.machinedAluminum.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.24, 0.24),
    metalness: 1.0,
    roughness: textures ? 0.94 : 0.2,
    envMap: env,
    envMapIntensity: 0.95,
  });

  const heatpipeMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.74, 0.34, 0.18),
    map: textures?.copperHeatpipe.map ?? null,
    normalMap: textures?.copperHeatpipe.normalMap ?? null,
    roughnessMap: textures?.copperHeatpipe.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.34, 0.34),
    emissive: 0x160702,
    emissiveIntensity: 0.05,
    metalness: 1.0,
    roughness: textures ? 0.88 : 0.22,
    envMap: env,
    envMapIntensity: 0.88,
  });

  const nvmeBarMat = new THREE.MeshStandardMaterial({
    color: 0x3b3556,
    emissive: 0xa78bfa,
    emissiveIntensity: 0.38,
    metalness: 0.68,
    roughness: 0.22,
    envMap: env,
    envMapIntensity: 0.8,
  });

  const wlanLedMat = new THREE.MeshStandardMaterial({
    color: 0x26444b,
    emissive: 0x5eead4,
    emissiveIntensity: 0.42,
    metalness: 0.62,
    roughness: 0.22,
    envMap: env,
    envMapIntensity: 0.8,
  });

  const batteryLedMat = new THREE.MeshStandardMaterial({
    color: 0x26322d,
    emissive: 0x32d74b,
    emissiveIntensity: 0.36,
    metalness: 0.62,
    roughness: 0.24,
    envMap: env,
    envMapIntensity: 0.78,
  });

  const outerRingMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.32, 0.36, 0.41),
    normalMap: textures?.brushedTitanium.normalMap ?? null,
    roughnessMap: textures?.brushedTitanium.roughnessMap ?? null,
    normalScale: new THREE.Vector2(0.24, 0.24),
    emissive: 0xe84c22,
    emissiveIntensity: 0.05,
    metalness: 0.96,
    roughness: textures ? 0.8 : 0.22,
    envMap: env,
    envMapIntensity: 0.9,
  });

  const baseCoreMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.16, 0.19, 0.23),
    map: textures?.brushedTitanium.map ?? null,
    normalMap: textures?.brushedTitanium.normalMap ?? null,
    roughnessMap: textures?.brushedTitanium.roughnessMap ?? null,
    emissive: 0x38bdf8,
    emissiveIntensity: 0.06,
    metalness: 0.94,
    roughness: textures ? 0.82 : 0.18,
    envMap: env,
    envMapIntensity: 0.94,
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
  // LAYER 0: CNC Billet Unibody Monolith Plinth & Milled Side Louvers
  // =========================================================
  const lowerSkirt = new THREE.Mesh(new RoundedBoxGeometry(3.46, 0.3, 3.46, 5, 0.12), darkAnodizedMat);
  lowerSkirt.position.y = -0.34;
  baseLayer.add(lowerSkirt);

  const lowerFootTrim = new THREE.Mesh(new RoundedBoxGeometry(3.26, 0.06, 3.26, 4, 0.08), graphiteMat);
  lowerFootTrim.position.y = -0.47;
  baseLayer.add(lowerFootTrim);

  // Diamond-chamfered brushed titanium upper housing rim framing the internal hardware cavity
  const titaniumCollar = new THREE.Mesh(new RoundedBoxGeometry(3.24, 0.09, 3.24, 4, 0.045), machinedAluminumMat);
  titaniumCollar.position.y = -0.175;
  baseLayer.add(titaniumCollar);

  // Milled CNC perimeter intake louvers around left, right & rear skirts
  const sideLouverGeom = new RoundedBoxGeometry(0.035, 0.11, 0.055, 2, 0.008);
  const sideLouverInst = new THREE.InstancedMesh(sideLouverGeom, brushedTitaniumMat, 36);
  const lMat = new THREE.Matrix4();
  let lIdx = 0;
  for (let i = 0; i < 12; i += 1) {
    const z = -1.1 + i * 0.2;
    lMat.makeTranslation(-1.73, -0.33, z);
    sideLouverInst.setMatrixAt(lIdx++, lMat);
    lMat.makeTranslation(1.73, -0.33, z);
    sideLouverInst.setMatrixAt(lIdx++, lMat);
  }
  for (let i = 0; i < 12; i += 1) {
    const x = -1.1 + i * 0.2;
    lMat.makeRotationY(Math.PI * 0.5);
    lMat.setPosition(x, -0.33, -1.73);
    sideLouverInst.setMatrixAt(lIdx++, lMat);
  }
  baseLayer.add(sideLouverInst);

  // Four precision titanium corner retention posts & knurled hex shoulder fasteners
  const postGeom = new THREE.CylinderGeometry(0.072, 0.078, 0.32, 20);
  const boltGeom = new THREE.CylinderGeometry(0.038, 0.038, 0.032, 6);
  for (const px of [-1.36, 1.36]) {
    for (const pz of [-1.36, 1.36]) {
      const post = new THREE.Mesh(postGeom, brushedTitaniumMat);
      post.position.set(px, -0.07, pz);
      const bolt = new THREE.Mesh(boltGeom, goldContactMat);
      bolt.position.set(px, 0.1, pz);
      baseLayer.add(post, bolt);
    }
  }

  // =========================================================
  // LAYER 1: Multi-Layer Substrate, Fluted VRM Rails, M.2 Armor & RF Vault
  // =========================================================
  const pcbBoard = new THREE.Mesh(new RoundedBoxGeometry(2.96, 0.075, 2.96, 3, 0.03), pcbMat);
  pcbBoard.position.y = -0.105;
  pcbLayer.add(pcbBoard);

  // Recessed brushed titanium cavity deck bezel framing PCB
  const deckRimF = new THREE.Mesh(new RoundedBoxGeometry(3.04, 0.024, 0.06, 2, 0.008), brushedTitaniumMat);
  deckRimF.position.set(0, -0.068, 1.48);
  const deckRimB = new THREE.Mesh(new RoundedBoxGeometry(3.04, 0.024, 0.06, 2, 0.008), brushedTitaniumMat);
  deckRimB.position.set(0, -0.068, -1.48);
  pcbLayer.add(deckRimF, deckRimB);

  // Grounding contact pads & gold-plated retention bezels
  const cpuPad = new THREE.Mesh(new RoundedBoxGeometry(1.3, 0.014, 1.3, 2, 0.005), contactPadMat);
  cpuPad.position.set(-0.24, -0.062, 0.56);
  const cpuStandoffBezel = new THREE.Mesh(new RoundedBoxGeometry(1.24, 0.012, 1.24, 2, 0.004), goldContactMat);
  cpuStandoffBezel.position.set(-0.24, -0.056, 0.56);
  pcbLayer.add(cpuPad, cpuStandoffBezel);

  const gpuPad = new THREE.Mesh(new RoundedBoxGeometry(1.14, 0.014, 1.06, 2, 0.005), contactPadMat);
  gpuPad.position.set(0.68, -0.062, -0.44);
  const gpuStandoffBezel = new THREE.Mesh(new RoundedBoxGeometry(1.08, 0.012, 1.0, 2, 0.004), brushedTitaniumMat);
  gpuStandoffBezel.position.set(0.68, -0.056, -0.44);
  pcbLayer.add(gpuPad, gpuStandoffBezel);

  // Flush gold edge I/O pin array along front slot
  const pinGeom = new THREE.BoxGeometry(0.052, 0.018, 0.13);
  const pinInstanced = new THREE.InstancedMesh(pinGeom, goldContactMat, 18);
  const pinMatrix = new THREE.Matrix4();
  for (let i = 0; i < 18; i += 1) {
    pinMatrix.makeTranslation(-1.02 + i * 0.12, -0.062, 1.42);
    pinInstanced.setMatrixAt(i, pinMatrix);
  }
  pcbLayer.add(pinInstanced);

  // Precision fluted black-anodized VRM heatsink bars (replacing clunky cube inductors)
  const vrmFrontRail = new THREE.Mesh(new RoundedBoxGeometry(0.96, 0.088, 0.15, 3, 0.016), darkAnodizedMat);
  vrmFrontRail.position.set(-0.24, -0.032, 1.24);
  const vrmFrontCap = new THREE.Mesh(new RoundedBoxGeometry(0.92, 0.014, 0.04, 2, 0.004), machinedAluminumMat);
  vrmFrontCap.position.set(-0.24, 0.015, 1.24);
  const vrmSideRail = new THREE.Mesh(new RoundedBoxGeometry(0.15, 0.088, 0.82, 3, 0.016), darkAnodizedMat);
  vrmSideRail.position.set(1.28, -0.032, -0.44);
  const vrmSideCap = new THREE.Mesh(new RoundedBoxGeometry(0.04, 0.014, 0.78, 2, 0.004), machinedAluminumMat);
  vrmSideCap.position.set(1.28, 0.015, -0.44);
  pcbLayer.add(vrmFrontRail, vrmFrontCap, vrmSideRail, vrmSideCap);
  tagInteractive(vrmFrontRail, 'cpu', interactiveMeshes);
  tagInteractive(vrmSideRail, 'gpu', interactiveMeshes);

  // Fluted VRM fin slits
  const slitGeom = new THREE.BoxGeometry(0.012, 0.03, 0.156);
  const vrmSlits = new THREE.InstancedMesh(slitGeom, brushedTitaniumMat, 14);
  const sMat = new THREE.Matrix4();
  for (let i = 0; i < 14; i += 1) {
    sMat.makeTranslation(-0.66 + i * 0.064, 0.006, 1.24);
    vrmSlits.setMatrixAt(i, sMat);
  }
  pcbLayer.add(vrmSlits);

  // Low-profile cylindrical solid-state polymer capacitors
  const capGeom = new THREE.CylinderGeometry(0.03, 0.03, 0.072, 16);
  for (let i = 0; i < 5; i += 1) {
    const cap = new THREE.Mesh(capGeom, machinedAluminumMat);
    cap.position.set(-0.58 + i * 0.17, -0.032, 1.09);
    pcbLayer.add(cap);
  }

  // Sculpted Grooved M.2 2280 NVMe CNC Armor Block (Front-Right Quadrant)
  const nvmeGroup = new THREE.Group();
  nvmeGroup.position.set(0.95, -0.026, 0.68);
  const nvmeContactPad = new THREE.Mesh(new RoundedBoxGeometry(0.64, 0.014, 1.32, 2, 0.006), contactPadMat);
  nvmeContactPad.position.set(0, -0.036, -0.02);
  const nvmeSlot = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.056, 0.12, 2, 0.01), graphiteMat);
  nvmeSlot.position.set(0, -0.008, -0.6);
  const nvmeSubstrate = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.036, 1.18, 2, 0.01), darkAnodizedMat);
  const nvmeArmor = new THREE.Mesh(new RoundedBoxGeometry(0.52, 0.052, 1.02, 3, 0.014), darkAnodizedMat);
  nvmeArmor.position.set(0, 0.034, 0.04);
  const nvmeBadge = new THREE.Mesh(new RoundedBoxGeometry(0.32, 0.01, 0.56, 2, 0.004), brushedTitaniumMat);
  nvmeBadge.position.set(0, 0.062, 0.12);
  // Milled longitudinal fins along NVMe armor
  for (let r = -2; r <= 2; r += 1) {
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.012, 0.88), machinedAluminumMat);
    ridge.position.set(r * 0.092, 0.062, 0.04);
    nvmeGroup.add(ridge);
  }
  const nvmeScrew = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.03, 14), goldContactMat);
  nvmeScrew.position.set(0, 0.032, 0.57);
  const nvmeLedBar = new THREE.Mesh(new RoundedBoxGeometry(0.24, 0.008, 0.016, 2, 0.003), nvmeBarMat);
  nvmeLedBar.position.set(0, 0.062, -0.42);
  nvmeGroup.add(nvmeContactPad, nvmeSlot, nvmeSubstrate, nvmeArmor, nvmeBadge, nvmeScrew, nvmeLedBar);
  tagInteractive(nvmeSubstrate, 'nvme', interactiveMeshes);
  tagInteractive(nvmeArmor, 'nvme', interactiveMeshes);
  tagInteractive(nvmeBadge, 'nvme', interactiveMeshes);
  tagInteractive(nvmeSlot, 'nvme', interactiveMeshes);
  pcbLayer.add(nvmeGroup);

  // Dark Anodized Dual Power Cell & Shielded WLAN RF Vault (Left Wing)
  const wlanGroup = new THREE.Group();
  wlanGroup.position.set(-1.04, -0.018, -0.2);
  const batteryContactPad = new THREE.Mesh(new RoundedBoxGeometry(0.62, 0.014, 1.38, 2, 0.006), contactPadMat);
  batteryContactPad.position.set(0, -0.046, 0.22);
  const batteryPack = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.088, 1.32, 4, 0.022), darkAnodizedMat);
  batteryPack.position.set(0, 0.012, 0.22);
  const batteryRibA = new THREE.Mesh(new RoundedBoxGeometry(0.57, 0.016, 0.036, 2, 0.004), brushedTitaniumMat);
  batteryRibA.position.set(0, 0.048, 0.22);
  const batteryBar = new THREE.Mesh(new RoundedBoxGeometry(0.014, 0.008, 0.24, 2, 0.003), batteryLedMat);
  batteryBar.position.set(-0.22, 0.06, 0.52);

  const wlanCollar = new THREE.Mesh(new RoundedBoxGeometry(0.46, 0.02, 0.48, 2, 0.006), graphiteMat);
  wlanCollar.position.set(0.02, -0.028, -0.78);
  const wlanShield = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.05, 0.44, 3, 0.012), brushedTitaniumMat);
  wlanShield.position.set(0.02, 0.014, -0.78);
  const wlanLed = new THREE.Mesh(new RoundedBoxGeometry(0.11, 0.008, 0.014, 2, 0.003), wlanLedMat);
  wlanLed.position.set(0.02, 0.043, -0.66);
  const antennaPostA = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.08, 14), goldContactMat);
  antennaPostA.position.set(-0.1, 0.062, -0.92);
  const antennaPostB = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.08, 14), goldContactMat);
  antennaPostB.position.set(0.14, 0.062, -0.92);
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

  // Subtle Flush Micro-Optical PCB Bus Channels (flat against substrate plane)
  const busUniforms: BusFlowUniforms[] = [];
  const busRoutes: Array<{ pts: [number, number, number][]; color: number }> = [
    {
      pts: [
        [-0.08, -0.052, 0.32],
        [0.22, -0.052, 0.06],
        [0.44, -0.052, -0.18],
      ],
      color: 0x38bdf8,
    },
    {
      pts: [
        [0.24, -0.052, 0.64],
        [0.54, -0.052, 0.68],
        [0.72, -0.052, 0.68],
      ],
      color: 0xe84c22,
    },
    {
      pts: [
        [-0.78, -0.052, 0.14],
        [-0.56, -0.052, 0.36],
        [-0.4, -0.052, 0.46],
      ],
      color: 0xcbd5e1,
    },
  ];
  for (const route of busRoutes) {
    const curve = new THREE.CatmullRomCurve3(route.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const flowPack = createBusFlowMaterial(route.color);
    const conduit = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.006, 8, false), flowPack.material);
    pcbLayer.add(conduit);
    busUniforms.push(flowPack.uniforms);
  }

  // =========================================================
  // LAYER 2: Nickel IHS 16-Core Silicon Package + Discrete GPU Die Array
  // =========================================================
  const cpuSocket = new THREE.Mesh(new RoundedBoxGeometry(1.16, 0.058, 1.16, 3, 0.018), graphiteMat);
  cpuSocket.position.set(-0.24, -0.008, 0.56);
  siliconLayer.add(cpuSocket);
  tagInteractive(cpuSocket, 'cpu', interactiveMeshes);

  // Precision milled brushed-aluminum Ryzen-style IHS retention collar & perimeter SMD array
  const cpuFrame = new THREE.Mesh(new RoundedBoxGeometry(1.22, 0.032, 1.22, 3, 0.012), machinedAluminumMat);
  cpuFrame.position.set(-0.24, -0.014, 0.56);
  siliconLayer.add(cpuFrame);
  tagInteractive(cpuFrame, 'cpu', interactiveMeshes);

  const smdGeom = new THREE.BoxGeometry(0.038, 0.012, 0.022);
  const smdInst = new THREE.InstancedMesh(smdGeom, goldContactMat, 24);
  const smdM = new THREE.Matrix4();
  let smdI = 0;
  for (let i = 0; i < 6; i += 1) {
    const off = -0.4 + i * 0.16;
    smdM.makeTranslation(-0.24 + off, 0.022, 1.11);
    smdInst.setMatrixAt(smdI++, smdM);
    smdM.makeTranslation(-0.24 + off, 0.022, 0.01);
    smdInst.setMatrixAt(smdI++, smdM);
    smdM.makeRotationY(Math.PI * 0.5);
    smdM.setPosition(0.31, 0.022, 0.56 + off);
    smdInst.setMatrixAt(smdI++, smdM);
    smdM.setPosition(-0.79, 0.022, 0.56 + off);
    smdInst.setMatrixAt(smdI++, smdM);
  }
  siliconLayer.add(smdInst);

  const cpuCoreMeshes: THREE.Mesh[] = [];
  const coreGeom = new RoundedBoxGeometry(0.185, 0.024, 0.185, 2, 0.006);
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      const chip = new THREE.Mesh(coreGeom, baseCoreMat.clone());
      chip.position.set(-0.6 + col * 0.24, 0.034, 0.2 + row * 0.24);
      cpuCoreMeshes.push(chip);
      siliconLayer.add(chip);
      tagInteractive(chip, 'cpu', interactiveMeshes);
    }
  }

  // Discrete GPU Package + Iridescent Lithography Wafer Die + 4 GDDR6 Modules
  const gpuGroup = new THREE.Group();
  gpuGroup.position.set(0.68, -0.004, -0.44);
  const gpuSubstrate = new THREE.Mesh(new RoundedBoxGeometry(1.06, 0.056, 0.98, 3, 0.018), darkAnodizedMat);
  const gpuDieShim = new THREE.Mesh(new RoundedBoxGeometry(0.58, 0.024, 0.54, 3, 0.01), machinedAluminumMat);
  gpuDieShim.position.set(0, 0.03, 0);
  const gpuDiePack = createSiliconDieMaterial(0x38bdf8);
  const gpuDie = new THREE.Mesh(new RoundedBoxGeometry(0.48, 0.042, 0.44, 3, 0.01), gpuDiePack.material);
  gpuDie.position.set(0, 0.044, 0);
  gpuGroup.add(gpuSubstrate, gpuDieShim, gpuDie);
  tagInteractive(gpuSubstrate, 'gpu', interactiveMeshes);
  tagInteractive(gpuDieShim, 'gpu', interactiveMeshes);
  tagInteractive(gpuDie, 'gpu', interactiveMeshes);

  const vramGeom = new RoundedBoxGeometry(0.15, 0.038, 0.24, 3, 0.008);
  const vramOffsets: Array<[number, number, number]> = [
    [-0.36, 0.036, -0.18],
    [-0.36, 0.036, 0.18],
    [0.36, 0.036, -0.18],
    [0.36, 0.036, 0.18],
  ];
  for (const [vx, vy, vz] of vramOffsets) {
    const vram = new THREE.Mesh(vramGeom, graphiteMat);
    vram.position.set(vx, vy, vz);
    gpuGroup.add(vram);
    tagInteractive(vram, 'gpu', interactiveMeshes);
  }
  siliconLayer.add(gpuGroup);

  // =========================================================
  // LAYER 3: Sculpted Vapor-Chamber Bridge, Stamped Copper Channels & CNC Turbine Cowl
  // =========================================================
  // Low-profile satin titanium thermal collector blocks + copper contact plates
  const cpuColdPlate = new THREE.Mesh(new RoundedBoxGeometry(0.56, 0.046, 0.48, 4, 0.012), brushedTitaniumMat);
  cpuColdPlate.position.set(-0.24, 0.088, 0.56);
  const cpuClampCap = new THREE.Mesh(new RoundedBoxGeometry(0.42, 0.018, 0.34, 3, 0.006), darkAnodizedMat);
  cpuClampCap.position.set(-0.24, 0.118, 0.56);

  const gpuColdPlate = new THREE.Mesh(new RoundedBoxGeometry(0.5, 0.046, 0.44, 4, 0.012), brushedTitaniumMat);
  gpuColdPlate.position.set(0.68, 0.088, -0.44);
  const gpuClampCap = new THREE.Mesh(new RoundedBoxGeometry(0.36, 0.018, 0.3, 3, 0.006), darkAnodizedMat);
  gpuClampCap.position.set(0.68, 0.118, -0.44);
  coolingLayer.add(cpuColdPlate, cpuClampCap, gpuColdPlate, gpuClampCap);
  tagInteractive(cpuColdPlate, 'thermals', interactiveMeshes);
  tagInteractive(gpuColdPlate, 'thermals', interactiveMeshes);

  // Sculpted machined vapor bridge manifold chassis tying CPU, GPU & turbine into one cohesive shroud
  const vaporSpine = new THREE.Mesh(new RoundedBoxGeometry(1.76, 0.034, 1.38, 4, 0.014), darkAnodizedMat);
  vaporSpine.position.set(0.08, 0.11, -0.22);
  vaporSpine.rotation.y = 0.24;
  coolingLayer.add(vaporSpine);
  tagInteractive(vaporSpine, 'thermals', interactiveMeshes);

  // Paired low-slung flat sintered-copper heatpipes hugging flush along the vapor deck (NO floating loops!)
  const pipeCurves: THREE.CatmullRomCurve3[] = [
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.34, 0.128, 0.52),
      new THREE.Vector3(-0.62, 0.138, 0.1),
      new THREE.Vector3(-0.78, 0.148, -0.48),
      new THREE.Vector3(-0.88, 0.168, -1.04),
    ]),
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.16, 0.128, 0.48),
      new THREE.Vector3(-0.26, 0.138, -0.02),
      new THREE.Vector3(-0.36, 0.148, -0.58),
      new THREE.Vector3(-0.44, 0.168, -1.04),
    ]),
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.7, 0.128, -0.42),
      new THREE.Vector3(0.7, 0.146, -0.74),
      new THREE.Vector3(0.58, 0.168, -1.04),
    ]),
    new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.56, 0.128, -0.34),
      new THREE.Vector3(0.24, 0.146, -0.62),
      new THREE.Vector3(0.14, 0.168, -1.04),
    ]),
  ];

  for (const curve of pipeCurves) {
    const pipe = new THREE.Mesh(new THREE.TubeGeometry(curve, 44, 0.022, 14, false), heatpipeMat);
    coolingLayer.add(pipe);
    tagInteractive(pipe, 'thermals', interactiveMeshes);
  }

  // Ultra-Dense 68-Fin Machined Aluminum Exhaust Radiator + Anodized Top Cowl
  const finCount = 68;
  const finGeom = new THREE.BoxGeometry(0.009, 0.22, 0.42);
  const finStack = new THREE.InstancedMesh(finGeom, machinedAluminumMat, finCount);
  const finMatrix = new THREE.Matrix4();
  for (let i = 0; i < finCount; i += 1) {
    finMatrix.makeTranslation(-1.18 + i * 0.035, 0.2, -1.16);
    finStack.setMatrixAt(i, finMatrix);
  }
  const exhaustCowl = new THREE.Mesh(new RoundedBoxGeometry(2.44, 0.026, 0.46, 3, 0.008), darkAnodizedMat);
  exhaustCowl.position.set(-0.01, 0.315, -1.16);
  const cowlChamferTrim = new THREE.Mesh(new RoundedBoxGeometry(2.44, 0.012, 0.024, 2, 0.004), brushedTitaniumMat);
  cowlChamferTrim.position.set(-0.01, 0.324, -0.94);
  coolingLayer.add(finStack, exhaustCowl, cowlChamferTrim);
  tagInteractive(finStack, 'thermals', interactiveMeshes);
  tagInteractive(exhaustCowl, 'thermals', interactiveMeshes);

  // Flush-Mounted CNC 13-Blade Radial Blower & Diamond-Cut Aluminum Intake Shroud
  const fanHousing = new THREE.Group();
  fanHousing.position.set(-0.28, 0.18, -0.68);
  const shroudPlate = new THREE.Mesh(new RoundedBoxGeometry(1.04, 0.032, 0.98, 4, 0.02), darkAnodizedMat);
  shroudPlate.position.y = -0.056;
  const shroudWall = new THREE.Mesh(
    new THREE.CylinderGeometry(0.44, 0.45, 0.11, 64, 1, true),
    darkAnodizedMat,
  );
  const shroudOuter = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.022, 16, 64), brushedTitaniumMat);
  shroudOuter.rotation.x = Math.PI / 2;
  shroudOuter.position.y = 0.052;
  const shroudBevel = new THREE.Mesh(new THREE.TorusGeometry(0.418, 0.009, 14, 64), machinedAluminumMat);
  shroudBevel.rotation.x = Math.PI / 2;
  shroudBevel.position.y = 0.062;
  const statorArmGeom = new THREE.BoxGeometry(0.84, 0.012, 0.024);
  const statorA = new THREE.Mesh(statorArmGeom, graphiteMat);
  statorA.position.y = -0.042;
  const statorB = new THREE.Mesh(statorArmGeom, graphiteMat);
  statorB.position.y = -0.042;
  statorB.rotation.y = Math.PI * 0.5;
  fanHousing.add(shroudPlate, shroudWall, shroudOuter, shroudBevel, statorA, statorB);
  tagInteractive(shroudOuter, 'thermals', interactiveMeshes);
  tagInteractive(shroudPlate, 'thermals', interactiveMeshes);

  const fanRotor = new THREE.Group();
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.125, 0.062, 36), machinedAluminumMat);
  const hubCap = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.068, 28), darkAnodizedMat);
  fanRotor.add(hub, hubCap);
  tagInteractive(hub, 'thermals', interactiveMeshes);

  const bladeGeom = new RoundedBoxGeometry(0.27, 0.011, 0.054, 2, 0.004);
  for (let b = 0; b < 13; b += 1) {
    const bladeWrap = new THREE.Group();
    bladeWrap.rotation.y = (b / 13) * Math.PI * 2;
    const blade = new THREE.Mesh(bladeGeom, graphiteMat);
    blade.position.set(0.225, 0, 0);
    blade.rotation.x = 0.44;
    blade.rotation.z = -0.05;
    bladeWrap.add(blade);
    fanRotor.add(bladeWrap);
    tagInteractive(blade, 'thermals', interactiveMeshes);
  }
  fanHousing.add(fanRotor);
  coolingLayer.add(fanHousing);

  // Subtle Thermal Exhaust Plume particles
  const plumeCount = 38;
  const exhaustPositions = new Float32Array(plumeCount * 3);
  const exhaustSeeds = new Float32Array(plumeCount);
  for (let i = 0; i < plumeCount; i += 1) {
    exhaustSeeds[i] = i / plumeCount;
    exhaustPositions[i * 3] = -1.08 + (i / plumeCount) * 2.16;
    exhaustPositions[i * 3 + 1] = 0.22;
    exhaustPositions[i * 3 + 2] = -1.38;
  }
  const exhaustGeom = new THREE.BufferGeometry();
  exhaustGeom.setAttribute('position', new THREE.BufferAttribute(exhaustPositions, 3));
  const exhaustMat = new THREE.PointsMaterial({
    color: 0xe87949,
    size: 0.042,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const exhaustPlume = new THREE.Points(exhaustGeom, exhaustMat);
  coolingLayer.add(exhaustPlume);

  // =========================================================
  // LAYER 4: Single Precision Vernier Containment Track & Fresnel Optical Dome
  // =========================================================
  const rings: THREE.Mesh[] = [];
  const primaryRing = new THREE.Mesh(new THREE.TorusGeometry(2.08, 0.0055, 14, 128), outerRingMat);
  primaryRing.rotation.set(Math.PI * 0.5, 0, 0);
  primaryRing.position.y = -0.22;
  rings.push(primaryRing);
  shieldLayer.add(primaryRing);
  tagInteractive(primaryRing, 'shield', interactiveMeshes);

  const tickGeom = new RoundedBoxGeometry(0.036, 0.01, 0.01, 2, 0.002);
  const tickMat = new THREE.MeshStandardMaterial({
    color: linearColor(0.62, 0.65, 0.7),
    emissive: 0xe84c22,
    emissiveIntensity: 0.12,
    metalness: 0.95,
    roughness: 0.24,
    envMap: env,
    envMapIntensity: 0.85,
  });
  for (let i = 0; i < 8; i += 1) {
    const angle = (i / 8) * Math.PI * 2;
    const node = new THREE.Mesh(tickGeom, tickMat);
    node.position.set(Math.cos(angle) * 2.08, Math.sin(angle) * 2.08, 0);
    node.rotation.z = angle;
    primaryRing.add(node);
  }

  // Grounded Flush Substrate Telemetry Traces (zero floating mid-air loops)
  const telemetryArcUniforms: BusFlowUniforms[] = [];
  const telemetryArcRoutes: Array<{ pts: [number, number, number][]; color: number }> = [
    {
      pts: [
        [-0.24, -0.054, 0.56],
        [-0.78, -0.054, 0.96],
        [-1.32, -0.054, 1.32],
      ],
      color: 0x38bdf8,
    },
    {
      pts: [
        [0.68, -0.054, -0.44],
        [1.12, -0.054, -0.78],
        [1.4, -0.054, -1.24],
      ],
      color: 0xe84c22,
    },
  ];
  for (const arc of telemetryArcRoutes) {
    const curve = new THREE.CatmullRomCurve3(arc.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    const arcPack = createBusFlowMaterial(arc.color);
    arcPack.uniforms.uSpeed.value = 0.75;
    arcPack.uniforms.uIntensity.value = 0.22;
    const arcMesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.0045, 8, false), arcPack.material);
    pcbLayer.add(arcMesh);
    telemetryArcUniforms.push(arcPack.uniforms);
  }

  // Fresnel Optical Containment Dome (active mostly in Security inspection)
  const shieldPack = createShieldDomeMaterial(0x32d74b);
  const shieldDome = new THREE.Mesh(new THREE.SphereGeometry(2.54, 40, 28), shieldPack.material);
  shieldLayer.add(shieldDome);

  // Sweeping Optical Scan Plane across the hardware strata
  const scanPack = createScanBeamMaterial(0x38bdf8);
  const scanBeamMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6, 1, 1), scanPack.material);
  scanBeamMesh.rotation.x = -Math.PI / 2;
  scanBeamMesh.position.y = 0.19;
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
  // Subsystem 3D Projection Anchors (follow exploded layers)
  // =========================================================
  const makeAnchor = (parent: THREE.Object3D, x: number, y: number, z: number): THREE.Object3D => {
    const anchor = new THREE.Object3D();
    anchor.position.set(x, y, z);
    parent.add(anchor);
    return anchor;
  };

  const subsystemAnchors: Record<SubsystemId, THREE.Object3D> = {
    cpu: makeAnchor(siliconLayer, -0.24, 0.16, 0.56),
    gpu: makeAnchor(siliconLayer, 0.68, 0.16, -0.44),
    nvme: makeAnchor(pcbLayer, 0.96, 0.14, 0.68),
    thermals: makeAnchor(coolingLayer, -0.22, 0.36, -0.92),
    network: makeAnchor(pcbLayer, -1.06, 0.12, -0.72),
    shield: makeAnchor(shieldLayer, 1.48, 0.18, -1.08),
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
