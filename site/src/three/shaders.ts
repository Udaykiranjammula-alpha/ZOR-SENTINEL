import * as THREE from 'three';

export interface TelemetryGridUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uColor: THREE.IUniform<THREE.Color>;
  uSecondaryColor: THREE.IUniform<THREE.Color>;
  uPulseStrength: THREE.IUniform<number>;
}

export function createTelemetryGridMaterial(accentHex = 0x0a84ff): {
  material: THREE.ShaderMaterial;
  uniforms: TelemetryGridUniforms;
} {
  const uniforms: TelemetryGridUniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(accentHex) },
    uSecondaryColor: { value: new THREE.Color(0x1f3552) },
    uPulseStrength: { value: 0.75 },
  };

  const vertexShader = /* glsl */ `
    varying vec3 vWorldPos;
    varying vec2 vUv;

    void main() {
      vUv = uv;
      vec4 worldPos = modelMatrix * vec4(position, 1.0);
      vWorldPos = worldPos.xyz;
      gl_Position = projectionMatrix * viewMatrix * worldPos;
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform float uTime;
    uniform vec3 uColor;
    uniform vec3 uSecondaryColor;
    uniform float uPulseStrength;

    varying vec3 vWorldPos;
    varying vec2 vUv;

    float gridLine(vec2 coord, float scale, float width) {
      vec2 scaled = coord * scale;
      vec2 dist = abs(fract(scaled - 0.5) - 0.5);
      vec2 line = 1.0 - smoothstep(0.0, width, dist);
      return max(line.x, line.y);
    }

    void main() {
      vec2 p = vWorldPos.xz;
      float radial = length(p);

      /* Analytical two-tier precision circuit grid */
      float minor = gridLine(p, 1.5, 0.045);
      float major = gridLine(p, 0.375, 0.022);

      /* Axis hairlines */
      float axisX = 1.0 - smoothstep(0.0, 0.032, abs(p.x));
      float axisZ = 1.0 - smoothstep(0.0, 0.032, abs(p.y));
      float axis = max(axisX, axisZ);

      /* Outward telemetry scan pulse ring */
      float wavePos = mod(uTime * 2.15, 16.0);
      float waveBand = exp(-pow(radial - wavePos, 2.0) * 1.45) * uPulseStrength;

      /* Crisp distance fade so horizon dissolves cleanly into fog */
      float fade = 1.0 - smoothstep(4.5, 18.5, radial);

      vec3 baseCol = uSecondaryColor * (minor * 0.32 + major * 0.72);
      vec3 accentCol = uColor * (major * 0.45 + axis * 0.65 + waveBand * (0.45 + minor * 0.9 + major * 1.1));
      vec3 col = baseCol + accentCol;

      float alpha = clamp((minor * 0.22 + major * 0.45 + axis * 0.5 + waveBand * 0.6) * fade, 0.0, 0.92);
      if (alpha < 0.006) discard;

      gl_FragColor = vec4(col, alpha);
    }
  `;

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  return { material, uniforms };
}

export interface SiliconDieUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uColor: THREE.IUniform<THREE.Color>;
  uLoad: THREE.IUniform<number>;
}

export function createSiliconDieMaterial(accentHex = 0x0a84ff): {
  material: THREE.ShaderMaterial;
  uniforms: SiliconDieUniforms;
} {
  const uniforms: SiliconDieUniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(accentHex) },
    uLoad: { value: 0.35 },
  };

  const vertexShader = /* glsl */ `
    varying vec2 vUv;
    varying vec3 vNormalDir;
    varying vec3 vViewDir;

    void main() {
      vUv = uv;
      vec4 worldPos = modelMatrix * vec4(position, 1.0);
      vNormalDir = normalize(mat3(modelMatrix) * normal);
      vViewDir = normalize(cameraPosition - worldPos.xyz);
      gl_Position = projectionMatrix * viewMatrix * worldPos;
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform float uTime;
    uniform vec3 uColor;
    uniform float uLoad;

    varying vec2 vUv;
    varying vec3 vNormalDir;
    varying vec3 vViewDir;

    float reticleGrid(vec2 coord, float scale, float lineWidth) {
      vec2 cell = abs(fract(coord * scale) - 0.5);
      return 1.0 - smoothstep(0.0, lineWidth, min(cell.x, cell.y));
    }

    void main() {
      float load = clamp(uLoad, 0.0, 1.5);

      /* Multi-tier nanometer die-reticle lithography grid */
      float macroBlock = reticleGrid(vUv, 6.0, 0.055);
      float subTile = reticleGrid(vUv, 24.0, 0.045);
      float nanoGrid = reticleGrid(vUv, 64.0, 0.075);

      /* Central crossbar die bus lanes */
      float busX = 1.0 - smoothstep(0.0, 0.022, abs(vUv.x - 0.5));
      float busY = 1.0 - smoothstep(0.0, 0.022, abs(vUv.y - 0.5));
      float busMask = max(busX, busY);

      /* Data bus packet waves flowing across die lithography */
      float waveSpeed = 2.2 + load * 5.2;
      float packetA = 0.5 + 0.5 * sin(vUv.x * 34.0 - uTime * waveSpeed);
      float packetB = 0.5 + 0.5 * cos(vUv.y * 28.0 + uTime * (waveSpeed * 0.78));
      float packet = smoothstep(0.68, 0.99, packetA * packetB);
      float busPulse = smoothstep(0.65, 1.0, sin((vUv.x + vUv.y) * 20.0 - uTime * (3.2 + load * 4.5))) * busMask;

      /* Thin-film iridescent Fresnel rim */
      vec3 n = normalize(vNormalDir);
      vec3 v = normalize(vViewDir);
      float ndotv = max(dot(n, v), 0.0);
      float fresnel = pow(1.0 - ndotv, 2.6);
      vec3 thinFilm = 0.5 + 0.5 * cos(6.28318 * (ndotv * 1.15 + vec3(0.0, 0.33, 0.67)));
      vec3 iridTint = mix(uColor, thinFilm * vec3(0.75, 0.92, 1.1), 0.42);

      /* Dark silicon wafer substrate + HDR-capable active compute emission */
      vec3 siliconBase = vec3(0.032, 0.044, 0.068) + vec3(0.015, 0.024, 0.04) * nanoGrid;
      float hdrBoost = 1.0 + smoothstep(0.25, 1.0, load) * 1.15;
      vec3 traceGlow = uColor * (
        macroBlock * (0.34 + load * 0.62) +
        subTile * (0.16 + load * 0.38) +
        nanoGrid * (0.06 + load * 0.14)
      ) * hdrBoost;
      vec3 packetGlow = mix(uColor, vec3(0.82, 0.95, 1.0), 0.48) * (
        packet * (0.42 + load * 1.18) +
        busPulse * (0.55 + load * 1.15)
      ) * hdrBoost;
      vec3 rimGlow = iridTint * fresnel * (0.78 + load * 0.32);

      vec3 finalColor = siliconBase + traceGlow + packetGlow + rimGlow;
      gl_FragColor = vec4(finalColor, 1.0);
    }
  `;

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
  });

  return { material, uniforms };
}

export interface ShieldDomeUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uColor: THREE.IUniform<THREE.Color>;
  uOpacity: THREE.IUniform<number>;
}

export function createShieldDomeMaterial(colorHex = 0x32d74b): {
  material: THREE.ShaderMaterial;
  uniforms: ShieldDomeUniforms;
} {
  const uniforms: ShieldDomeUniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(colorHex) },
    uOpacity: { value: 0.2 },
  };

  const vertexShader = /* glsl */ `
    varying vec3 vNormalW;
    varying vec3 vViewW;
    varying vec3 vLocalPos;

    void main() {
      vLocalPos = position;
      vec4 worldPos = modelMatrix * vec4(position, 1.0);
      vNormalW = normalize(mat3(modelMatrix) * normal);
      vViewW = normalize(cameraPosition - worldPos.xyz);
      gl_Position = projectionMatrix * viewMatrix * worldPos;
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform float uTime;
    uniform vec3 uColor;
    uniform float uOpacity;

    varying vec3 vNormalW;
    varying vec3 vViewW;
    varying vec3 vLocalPos;

    void main() {
      float ndotv = abs(dot(normalize(vNormalW), normalize(vViewW)));
      float fresnel = pow(1.0 - ndotv, 2.4);

      /* Subtle latitude scan bands & diagonal telemetry interference */
      float scan = 0.5 + 0.5 * sin(vLocalPos.y * 14.0 - uTime * 2.6);
      float lattice = smoothstep(0.82, 0.98, sin(vLocalPos.x * 11.0 + vLocalPos.z * 11.0 + uTime * 0.9));

      float alpha = (fresnel * 0.72 + scan * 0.14 + lattice * 0.22) * uOpacity;
      if (alpha < 0.005) discard;

      vec3 col = uColor * (0.8 + fresnel * 0.9 + lattice * 0.6);
      gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.78));
    }
  `;

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  return { material, uniforms };
}

export interface BusFlowUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uColor: THREE.IUniform<THREE.Color>;
  uSpeed: THREE.IUniform<number>;
  uIntensity: THREE.IUniform<number>;
}

export function createBusFlowMaterial(colorHex = 0x38bdf8): {
  material: THREE.ShaderMaterial;
  uniforms: BusFlowUniforms;
} {
  const uniforms: BusFlowUniforms = {
    uTime: { value: 0 },
    uColor: { value: new THREE.Color(colorHex) },
    uSpeed: { value: 1.4 },
    uIntensity: { value: 0.75 },
  };

  const vertexShader = /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform float uTime;
    uniform vec3 uColor;
    uniform float uSpeed;
    uniform float uIntensity;

    varying vec2 vUv;

    void main() {
      float flowA = fract(vUv.x * 3.0 - uTime * uSpeed);
      float flowB = fract(vUv.x * 3.0 - uTime * uSpeed + 0.5);
      float pulseA = smoothstep(0.0, 0.12, flowA) * (1.0 - smoothstep(0.12, 0.42, flowA));
      float pulseB = smoothstep(0.0, 0.12, flowB) * (1.0 - smoothstep(0.12, 0.42, flowB));
      float pulse = max(pulseA, pulseB * 0.65);

      float baseGlow = 0.2;
      float alpha = clamp((baseGlow + pulse * 0.95) * uIntensity, 0.0, 0.95);
      vec3 col = mix(uColor, vec3(0.92, 0.97, 1.0), pulse * 0.55);
      gl_FragColor = vec4(col, alpha);
    }
  `;

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  return { material, uniforms };
}

export interface ParticleFieldUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uPixelRatio: THREE.IUniform<number>;
  uSpeed: THREE.IUniform<number>;
  uTint: THREE.IUniform<THREE.Color>;
}

export function createParticleFieldMaterial(): {
  material: THREE.ShaderMaterial;
  uniforms: ParticleFieldUniforms;
} {
  const uniforms: ParticleFieldUniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: 1 },
    uSpeed: { value: 1.0 },
    uTint: { value: new THREE.Color(0x0a84ff) },
  };

  const vertexShader = /* glsl */ `
    attribute float aSize;
    attribute float aPhase;
    attribute vec3 aColor;

    uniform float uTime;
    uniform float uPixelRatio;
    uniform float uSpeed;

    varying vec3 vColor;
    varying float vAlpha;

    void main() {
      vColor = aColor;
      vec3 pos = position;

      float drift = uTime * 0.18 * uSpeed + aPhase;
      pos.y += sin(drift) * 0.24;
      pos.x += cos(drift * 0.7) * 0.08;
      pos.z += sin(drift * 0.65) * 0.08;

      vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
      gl_Position = projectionMatrix * mvPos;

      float dist = max(1.0, -mvPos.z);
      gl_PointSize = clamp(aSize * uPixelRatio * (185.0 / dist), 1.5, 18.0);
      vAlpha = 0.42 + 0.35 * sin(uTime * 1.4 + aPhase * 3.0);
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform vec3 uTint;

    varying vec3 vColor;
    varying float vAlpha;

    void main() {
      vec2 c = gl_PointCoord - vec2(0.5);
      float d = length(c);
      if (d > 0.5) discard;

      float glow = pow(1.0 - d * 2.0, 1.85);
      vec3 col = mix(vColor, uTint, 0.25);
      gl_FragColor = vec4(col, glow * vAlpha);
    }
  `;

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  return { material, uniforms };
}

export interface ScanBeamUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTime: THREE.IUniform<number>;
  uProgress: THREE.IUniform<number>;
  uColor: THREE.IUniform<THREE.Color>;
  uIntensity: THREE.IUniform<number>;
}

export function createScanBeamMaterial(accentHex = 0x38bdf8): {
  material: THREE.ShaderMaterial;
  uniforms: ScanBeamUniforms;
} {
  const uniforms: ScanBeamUniforms = {
    uTime: { value: 0 },
    uProgress: { value: 0 },
    uColor: { value: new THREE.Color(accentHex) },
    uIntensity: { value: 0 },
  };

  const vertexShader = /* glsl */ `
    varying vec2 vUv;

    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform float uTime;
    uniform float uProgress;
    uniform vec3 uColor;
    uniform float uIntensity;

    varying vec2 vUv;

    void main() {
      float env = sin(clamp(uProgress, 0.0, 1.0) * 3.14159265) * max(uIntensity, 0.0);
      if (env < 0.002) discard;

      /* Sweeping laser edge across UV space with crisp directional trail */
      float delta = vUv.y - uProgress;
      float beamLine = exp(-pow(delta * 42.0, 2.0));
      float trail = smoothstep(-0.24, 0.0, delta) * step(delta, 0.012);

      /* Fine optical calibration ticks along the sweep edge */
      float ticks = smoothstep(0.65, 0.98, sin(vUv.x * 78.0 + uTime * 2.4)) * 0.35 + 0.65;

      /* Soft radial/edge window so beam frame never shows hard quad seams */
      float edgeMaskX = smoothstep(0.0, 0.1, vUv.x) * smoothstep(1.0, 0.9, vUv.x);
      float edgeMaskY = smoothstep(0.0, 0.06, vUv.y) * smoothstep(1.0, 0.94, vUv.y);
      float edgeMask = edgeMaskX * edgeMaskY;

      float energy = (beamLine * 1.45 + trail * 0.26 * ticks) * env * edgeMask;
      if (energy < 0.004) discard;

      vec3 coreTint = mix(uColor, vec3(0.88, 0.97, 1.0), beamLine * 0.65);
      vec3 col = coreTint * (0.9 + beamLine * 0.85);

      gl_FragColor = vec4(col, clamp(energy, 0.0, 0.92));
    }
  `;

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });

  return { material, uniforms };
}

export interface WispUniforms {
  [uniform: string]: THREE.IUniform<unknown>;
  uTex: THREE.IUniform<THREE.Texture>;
  uPx: THREE.IUniform<number>;
}

export function createWispMaterial(
  wispTex: THREE.Texture,
  viewportHeightPx: number,
): {
  material: THREE.ShaderMaterial;
  uniforms: WispUniforms;
} {
  const uniforms: WispUniforms = {
    uTex: { value: wispTex },
    uPx: { value: viewportHeightPx },
  };

  const vertexShader = /* glsl */ `
    attribute float aAlpha;
    attribute float aSize;

    uniform float uPx;

    varying float vAlpha;

    void main() {
      vAlpha = aAlpha;
      vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = clamp(uPx * aSize / max(-mvPos.z, 0.4), 1.0, 64.0);
      gl_Position = projectionMatrix * mvPos;
    }
  `;

  const fragmentShader = /* glsl */ `
    uniform sampler2D uTex;

    varying float vAlpha;

    void main() {
      if (vAlpha <= 0.001) discard;
      vec4 tex = texture2D(uTex, gl_PointCoord);
      float alpha = tex.a * vAlpha;
      if (alpha <= 0.002) discard;
      gl_FragColor = vec4(tex.rgb, alpha);
    }
  `;

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });

  return { material, uniforms };
}
