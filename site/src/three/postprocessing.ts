import * as THREE from 'three';

export interface PostProcessConfig {
  enabled: boolean;
  msaaSamples: number;
  bloomLevels: number;
  bloomThreshold: number;
  bloomKnee: number;
  bloomStrength: number;
  caStrength: number;
  vignetteStrength: number;
  grainStrength: number;
  exposure: number;
}

interface BloomLevel {
  a: THREE.WebGLRenderTarget;
  b: THREE.WebGLRenderTarget;
  w: number;
  h: number;
}

const DEFAULT_CONFIG: PostProcessConfig = {
  enabled: true,
  msaaSamples: 4,
  bloomLevels: 4,
  bloomThreshold: 0.94,
  bloomKnee: 0.36,
  bloomStrength: 0.16,
  caStrength: 0.16,
  vignetteStrength: 0.56,
  grainStrength: 0.012,
  exposure: 1.06,
};

const QUAD_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;

  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

function clampInt(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(v)));
}

function probeHalfFloatColorBuffer(renderer: THREE.WebGLRenderer): boolean {
  if (!renderer.capabilities.isWebGL2) return false;
  const gl = renderer.getContext() as WebGL2RenderingContext | null;
  if (!gl || typeof gl.checkFramebufferStatus !== 'function') return false;

  gl.getExtension('EXT_color_buffer_half_float');
  gl.getExtension('EXT_color_buffer_float');

  const prevFbo = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
  const prevTex = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture | null;

  const tex = gl.createTexture();
  const fbo = gl.createFramebuffer();
  if (!tex || !fbo) {
    if (tex) gl.deleteTexture(tex);
    if (fbo) gl.deleteFramebuffer(fbo);
    return false;
  }

  let complete = false;
  try {
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 2, 2, 0, gl.RGBA, gl.HALF_FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  } catch {
    complete = false;
  } finally {
    gl.bindFramebuffer(gl.FRAMEBUFFER, prevFbo);
    gl.bindTexture(gl.TEXTURE_2D, prevTex);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
  }

  return complete;
}

export class SentinelPostPipeline {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly supported: boolean;
  private config: PostProcessConfig;
  private width: number;
  private height: number;
  private activeSamples: number;
  private disposed = false;

  private readonly quadCamera: THREE.OrthographicCamera;
  private readonly quadScene: THREE.Scene;
  private readonly quadGeom: THREE.PlaneGeometry;
  private readonly quadMesh: THREE.Mesh;

  private sceneTarget: THREE.WebGLRenderTarget | null = null;
  private levels: BloomLevel[] = [];

  private readonly brightMat: THREE.ShaderMaterial | null = null;
  private readonly blurMat: THREE.ShaderMaterial | null = null;
  private readonly downMat: THREE.ShaderMaterial | null = null;
  private readonly upMat: THREE.ShaderMaterial | null = null;
  private readonly compMat: THREE.ShaderMaterial | null = null;

  constructor(
    renderer: THREE.WebGLRenderer,
    bufferWidth: number,
    bufferHeight: number,
    config?: Partial<PostProcessConfig>,
  ) {
    this.renderer = renderer;
    this.width = Math.max(2, Math.round(bufferWidth));
    this.height = Math.max(2, Math.round(bufferHeight));
    this.config = {
      ...DEFAULT_CONFIG,
      ...config,
      bloomLevels: clampInt(config?.bloomLevels ?? DEFAULT_CONFIG.bloomLevels, 2, 4),
    };
    this.activeSamples = this.clampSamples(this.config.msaaSamples);

    this.quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadGeom = new THREE.PlaneGeometry(2, 2);
    this.quadMesh = new THREE.Mesh(this.quadGeom);
    this.quadMesh.frustumCulled = false;
    this.quadScene = new THREE.Scene();
    this.quadScene.add(this.quadMesh);

    this.supported = probeHalfFloatColorBuffer(renderer);
    if (!this.supported) {
      return;
    }

    this.sceneTarget = this.createSceneTarget(this.width, this.height, this.activeSamples);
    this.levels = this.createBloomLevels(this.width, this.height, this.config.bloomLevels);

    this.brightMat = new THREE.ShaderMaterial({
      uniforms: {
        tS: { value: null },
        uThr: { value: this.config.bloomThreshold },
        uKnee: { value: this.config.bloomKnee },
      },
      vertexShader: QUAD_VERTEX_SHADER,
      fragmentShader: /* glsl */ `
        uniform sampler2D tS;
        uniform float uThr;
        uniform float uKnee;
        varying vec2 vUv;

        void main() {
          vec3 c = max(texture2D(tS, vUv).rgb, vec3(0.0));
          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          float k = smoothstep(uThr, uThr + max(uKnee, 0.001), l);
          gl_FragColor = vec4(c * k, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.blurMat = new THREE.ShaderMaterial({
      uniforms: {
        tS: { value: null },
        uDir: { value: new THREE.Vector2(1 / this.width, 0) },
      },
      vertexShader: QUAD_VERTEX_SHADER,
      fragmentShader: /* glsl */ `
        uniform sampler2D tS;
        uniform vec2 uDir;
        varying vec2 vUv;

        void main() {
          vec3 c = texture2D(tS, vUv).rgb * 0.2270270270;
          c += texture2D(tS, vUv + uDir * 1.3846153846).rgb * 0.3162162162;
          c += texture2D(tS, vUv - uDir * 1.3846153846).rgb * 0.3162162162;
          c += texture2D(tS, vUv + uDir * 3.2307692308).rgb * 0.0702702703;
          c += texture2D(tS, vUv - uDir * 3.2307692308).rgb * 0.0702702703;
          gl_FragColor = vec4(max(c, vec3(0.0)), 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });

    this.downMat = new THREE.ShaderMaterial({
      uniforms: {
        tS: { value: null },
      },
      vertexShader: QUAD_VERTEX_SHADER,
      fragmentShader: /* glsl */ `
        uniform sampler2D tS;
        varying vec2 vUv;

        void main() {
          gl_FragColor = vec4(max(texture2D(tS, vUv).rgb, vec3(0.0)), 1.0);
        }
      `,
      blending: THREE.NoBlending,
      transparent: false,
      depthTest: false,
      depthWrite: false,
    });

    this.upMat = new THREE.ShaderMaterial({
      uniforms: {
        tS: { value: null },
        uAmt: { value: 0.52 },
      },
      vertexShader: QUAD_VERTEX_SHADER,
      fragmentShader: /* glsl */ `
        uniform sampler2D tS;
        uniform float uAmt;
        varying vec2 vUv;

        void main() {
          gl_FragColor = vec4(max(texture2D(tS, vUv).rgb, vec3(0.0)) * uAmt, 1.0);
        }
      `,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });

    this.compMat = new THREE.ShaderMaterial({
      uniforms: {
        tS: { value: null },
        tB: { value: null },
        uRes: { value: new THREE.Vector2(this.width, this.height) },
        uT: { value: 0 },
        uBloom: { value: this.config.bloomStrength },
        uCA: { value: this.config.caStrength },
        uGrain: { value: this.config.grainStrength },
        uVig: { value: this.config.vignetteStrength },
        uExp: { value: this.config.exposure },
        uFade: { value: 1 },
        uSat: { value: 1.06 },
      },
      vertexShader: QUAD_VERTEX_SHADER,
      fragmentShader: /* glsl */ `
        uniform sampler2D tS;
        uniform sampler2D tB;
        uniform vec2 uRes;
        uniform float uT;
        uniform float uBloom;
        uniform float uCA;
        uniform float uGrain;
        uniform float uVig;
        uniform float uExp;
        uniform float uFade;
        uniform float uSat;
        varying vec2 vUv;

        vec3 aces(vec3 x) {
          return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
        }

        float luma(vec3 rgb) {
          return dot(rgb, vec3(0.299, 0.587, 0.114));
        }

        vec3 sampleFxaa(sampler2D tex, vec2 uv, vec2 res) {
          vec2 texel = 1.0 / max(res, vec2(2.0));
          vec3 rgbM = texture2D(tex, uv).rgb;
          vec3 rgbNW = texture2D(tex, uv + vec2(-1.0, -1.0) * texel).rgb;
          vec3 rgbNE = texture2D(tex, uv + vec2(1.0, -1.0) * texel).rgb;
          vec3 rgbSW = texture2D(tex, uv + vec2(-1.0, 1.0) * texel).rgb;
          vec3 rgbSE = texture2D(tex, uv + vec2(1.0, 1.0) * texel).rgb;

          float lNW = luma(rgbNW);
          float lNE = luma(rgbNE);
          float lSW = luma(rgbSW);
          float lSE = luma(rgbSE);
          float lM = luma(rgbM);

          float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
          float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
          if (lMax - lMin < max(0.035, lMax * 0.08)) {
            return rgbM;
          }

          vec2 dir = vec2(
            -((lNW + lNE) - (lSW + lSE)),
            (lNW + lSW) - (lNE + lSE)
          );
          float dirReduce = max((lNW + lNE + lSW + lSE) * 0.03125, 0.0078125);
          float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
          dir = clamp(dir * rcpDirMin, vec2(-5.5), vec2(5.5)) * texel;

          vec3 rgbA = 0.5 * (
            texture2D(tex, uv + dir * (1.0 / 3.0 - 0.5)).rgb +
            texture2D(tex, uv + dir * (2.0 / 3.0 - 0.5)).rgb
          );
          vec3 rgbB = rgbA * 0.5 + 0.25 * (
            texture2D(tex, uv + dir * -0.5).rgb +
            texture2D(tex, uv + dir * 0.5).rgb
          );
          float lB = luma(rgbB);
          return (lB < lMin || lB > lMax) ? rgbA : rgbB;
        }

        void main() {
          vec2 d = vUv - 0.5;
          float r2 = dot(d, d);
          float ca = uCA * (0.24 + r2 * 1.8) * 0.001;

          vec3 base = sampleFxaa(tS, vUv, uRes);
          vec3 c = base;
          if (uCA > 0.01) {
            c.r = texture2D(tS, vUv + d * ca).r * 0.45 + base.r * 0.55;
            c.b = texture2D(tS, vUv - d * ca).b * 0.45 + base.b * 0.55;
          }

          c += texture2D(tB, vUv).rgb * uBloom;
          c = max(c, vec3(0.0)) * uExp;
          c = aces(c);

          float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
          c = mix(vec3(l), c, uSat);
          /* Cool studio shadow discipline + subtle warm specular metallic balance */
          c = mix(c, c * vec3(0.84, 1.0, 1.08), smoothstep(0.52, 0.0, l) * 0.58);
          c = mix(c, c * vec3(1.03, 1.0, 0.97), smoothstep(0.52, 1.0, l) * 0.22);

          float vig = smoothstep(1.24, 0.28, length(d * vec2(1.0, 0.94)) * 1.42);
          c *= mix(1.0, vig, clamp(uVig, 0.0, 1.0));

          float fade = clamp(uFade, 0.0, 1.0);
          c *= fade;

          vec3 e = pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
          float grain = fract(sin(dot(vUv * uRes + uT * 137.0, vec2(12.9898, 78.233))) * 43758.5453);
          e += (grain - 0.5) * uGrain * fade;
          e = clamp(e, 0.0, 1.0);
          gl_FragColor = vec4(e, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
  }

  public isSupported(): boolean {
    return this.supported && !this.disposed;
  }

  public getSceneTarget(): THREE.WebGLRenderTarget | null {
    if (!this.supported || !this.config.enabled || this.disposed) return null;
    return this.sceneTarget;
  }

  public setSize(bufferWidth: number, bufferHeight: number, msaaSamples?: number): void {
    if (this.disposed) return;

    const nextW = Math.max(2, Math.round(bufferWidth));
    const nextH = Math.max(2, Math.round(bufferHeight));
    if (msaaSamples !== undefined) {
      this.config.msaaSamples = msaaSamples;
    }

    if (!this.supported) {
      this.width = nextW;
      this.height = nextH;
      return;
    }

    const nextSamples = this.clampSamples(this.config.msaaSamples);
    if (nextSamples !== this.activeSamples) {
      this.sceneTarget?.dispose();
      this.sceneTarget = this.createSceneTarget(nextW, nextH, nextSamples);
      this.activeSamples = nextSamples;
    } else if (this.sceneTarget && (nextW !== this.width || nextH !== this.height)) {
      this.sceneTarget.setSize(nextW, nextH);
    }

    if (nextW !== this.width || nextH !== this.height) {
      this.width = nextW;
      this.height = nextH;
      let lw = Math.max(2, nextW >> 1);
      let lh = Math.max(2, nextH >> 1);
      for (const lvl of this.levels) {
        lvl.a.setSize(lw, lh);
        lvl.b.setSize(lw, lh);
        lvl.w = lw;
        lvl.h = lh;
        lw = Math.max(2, lw >> 1);
        lh = Math.max(2, lh >> 1);
      }
      if (this.compMat) {
        (this.compMat.uniforms.uRes.value as THREE.Vector2).set(nextW, nextH);
      }
    }
  }

  public setEnabled(enabled: boolean): void {
    this.config.enabled = enabled;
  }

  public setConfig(patch: Partial<PostProcessConfig>): void {
    if (this.disposed) return;

    const prevLevels = this.config.bloomLevels;
    const nextLevels =
      patch.bloomLevels !== undefined ? clampInt(patch.bloomLevels, 2, 4) : prevLevels;

    this.config = {
      ...this.config,
      ...patch,
      bloomLevels: nextLevels,
    };

    if (patch.msaaSamples !== undefined) {
      this.setSize(this.width, this.height, patch.msaaSamples);
    }

    if (!this.supported) return;

    if (nextLevels !== prevLevels) {
      this.disposeBloomLevels();
      this.levels = this.createBloomLevels(this.width, this.height, nextLevels);
    }

    if (this.brightMat) {
      this.brightMat.uniforms.uThr.value = this.config.bloomThreshold;
      this.brightMat.uniforms.uKnee.value = this.config.bloomKnee;
    }
    if (this.compMat) {
      this.compMat.uniforms.uCA.value = this.config.caStrength;
      this.compMat.uniforms.uVig.value = this.config.vignetteStrength;
      this.compMat.uniforms.uGrain.value = this.config.grainStrength;
      this.compMat.uniforms.uExp.value = this.config.exposure;
    }
  }

  public renderComposite(timeSec: number, fadeIn: number, bloomBoost = 1): void {
    if (
      this.disposed ||
      !this.supported ||
      !this.config.enabled ||
      !this.sceneTarget ||
      this.levels.length === 0 ||
      !this.brightMat ||
      !this.blurMat ||
      !this.downMat ||
      !this.upMat ||
      !this.compMat
    ) {
      return;
    }

    const prevAutoClear = this.renderer.autoClear;
    this.renderer.autoClear = false;

    try {
      const levels = this.levels;

      /* 1. Extract HDR bloom luminance above threshold + soft knee */
      this.brightMat.uniforms.tS.value = this.sceneTarget.texture;
      this.runPass(this.brightMat, levels[0]!.a, false);

      /* 2. Progressive downsample + separable 9-tap Gaussian blur across mip chain */
      for (let i = 0; i < levels.length; i += 1) {
        const lvl = levels[i]!;
        if (i > 0) {
          this.downMat.uniforms.tS.value = levels[i - 1]!.a.texture;
          this.runPass(this.downMat, lvl.a, false);
        }
        this.blurMat.uniforms.tS.value = lvl.a.texture;
        (this.blurMat.uniforms.uDir.value as THREE.Vector2).set(1 / lvl.w, 0);
        this.runPass(this.blurMat, lvl.b, false);

        this.blurMat.uniforms.tS.value = lvl.b.texture;
        (this.blurMat.uniforms.uDir.value as THREE.Vector2).set(0, 1 / lvl.h);
        this.runPass(this.blurMat, lvl.a, false);
      }

      /* 3. Additive mip-chain upsample without clearing lower mip buffers */
      this.upMat.uniforms.uAmt.value = 0.52;
      for (let i = levels.length - 1; i > 0; i -= 1) {
        this.upMat.uniforms.tS.value = levels[i]!.a.texture;
        this.runPass(this.upMat, levels[i - 1]!.a, true);
      }

      /* 4. Final ACES + color grading + edge CA + vignette + grain + sRGB encode to screen */
      this.compMat.uniforms.tS.value = this.sceneTarget.texture;
      this.compMat.uniforms.tB.value = levels[0]!.a.texture;
      this.compMat.uniforms.uT.value = timeSec;
      this.compMat.uniforms.uFade.value = fadeIn;
      this.compMat.uniforms.uBloom.value = this.config.bloomStrength * bloomBoost;
      this.compMat.uniforms.uCA.value = this.config.caStrength;
      this.compMat.uniforms.uGrain.value = this.config.grainStrength;
      this.compMat.uniforms.uVig.value = this.config.vignetteStrength;
      this.compMat.uniforms.uExp.value = this.config.exposure;
      this.runPass(this.compMat, null, false);
    } finally {
      this.renderer.setRenderTarget(null);
      this.renderer.autoClear = prevAutoClear;
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;

    this.sceneTarget?.dispose();
    this.sceneTarget = null;
    this.disposeBloomLevels();

    this.brightMat?.dispose();
    this.blurMat?.dispose();
    this.downMat?.dispose();
    this.upMat?.dispose();
    this.compMat?.dispose();
    this.quadGeom.dispose();
  }

  private clampSamples(requested: number): number {
    const maxSamples = this.renderer.capabilities.maxSamples ?? 0;
    return Math.max(0, Math.min(Math.round(requested), maxSamples));
  }

  private createSceneTarget(w: number, h: number, samples: number): THREE.WebGLRenderTarget {
    return new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
      depthBuffer: true,
      stencilBuffer: false,
      samples,
    });
  }

  private createBloomLevels(w: number, h: number, count: number): BloomLevel[] {
    const out: BloomLevel[] = [];
    let lw = Math.max(2, w >> 1);
    let lh = Math.max(2, h >> 1);
    const opts: THREE.RenderTargetOptions = {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
      depthBuffer: false,
      stencilBuffer: false,
    };

    for (let i = 0; i < count; i += 1) {
      out.push({
        a: new THREE.WebGLRenderTarget(lw, lh, opts),
        b: new THREE.WebGLRenderTarget(lw, lh, opts),
        w: lw,
        h: lh,
      });
      lw = Math.max(2, lw >> 1);
      lh = Math.max(2, lh >> 1);
    }
    return out;
  }

  private disposeBloomLevels(): void {
    for (const lvl of this.levels) {
      lvl.a.dispose();
      lvl.b.dispose();
    }
    this.levels = [];
  }

  private runPass(
    mat: THREE.ShaderMaterial,
    target: THREE.WebGLRenderTarget | null,
    additive: boolean,
  ): void {
    this.quadMesh.material = mat;
    this.renderer.setRenderTarget(target);
    if (!additive) {
      this.renderer.clear(true, false, false);
    }
    this.renderer.render(this.quadScene, this.quadCamera);
  }
}
