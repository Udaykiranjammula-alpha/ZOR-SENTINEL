import './styles/main.css';
import {
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Pause,
  Play,
  Terminal,
  X,
  ZoomIn,
  ZoomOut,
  createElement,
} from 'lucide';
import {
  ACT_CHAPTERS,
  APP_SCREENS,
  CORE_FEATURES,
  DEFAULT_RELEASE,
  QUICKSTART_TABS,
  REPO_URL,
  SCREENSHOTS,
  SECURITY_PILLARS,
  SUBSYSTEM_SPECS,
  type ReleaseInfo,
  type ScreenGroup,
  type SentinelMode,
  type SubsystemId,
} from './data/content';
import { mountTelemetrySimulator } from './components/telemetrySim';
import { createGrainTileDataUrl, createPeekPreviewDataUrl } from './three/textures';
import { SentinelWorld, type HotspotProjection, type QualityMode } from './three/SentinelWorld';

const MODE_LABELS: Record<SentinelMode, { label: string; status: string }> = {
  overview: { label: 'Overview', status: 'Telemetry Core · 1s WebSocket Stream' },
  compute: { label: 'CPU / GPU', status: 'Compute Layer · PDH + DXGI + NVML' },
  thermal: { label: 'Thermals', status: 'Thermal Layer · LHM v0.9.6 + ACPI' },
  storage: { label: 'Storage', status: 'Storage Layer · IOCTL Prop 51 + SMART' },
  security: { label: 'Shield', status: 'Boundary · 127.0.0.1 + Argon2id + Tailscale' },
};

const PIN_LABELS_DESKTOP: Record<SubsystemId, string> = {
  cpu: 'CPU',
  gpu: 'GPU',
  nvme: 'NVME',
  thermals: 'THERMALS',
  network: 'NETWORK',
  shield: 'SHIELD',
};

const PIN_LABELS_COMPACT: Record<SubsystemId, string> = {
  cpu: 'CPU',
  gpu: 'GPU',
  nvme: 'NVME',
  thermals: 'THERM',
  network: 'WLAN',
  shield: 'SHIELD',
};

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatVerifiedText(raw: string): string {
  const trimmed = raw.trim();
  return /^verified\b/i.test(trimmed) ? trimmed : `Verified: ${trimmed}`;
}

async function copyTextSafely(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', 'true');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    area.style.left = '-9999px';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

function applyWordSplitReveal(elNode: HTMLElement): void {
  if (elNode.dataset.wordsSplit === '1') return;
  const fullText = (elNode.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!fullText) return;

  elNode.dataset.wordsSplit = '1';
  elNode.setAttribute('aria-label', fullText);

  let wordIdx = 0;
  const wrapWordsInNode = (node: Node): void => {
    if (node.nodeType === Node.TEXT_NODE) {
      const value = node.textContent ?? '';
      const tokens = value.split(/(\s+)/);
      const frag = document.createDocumentFragment();
      for (const token of tokens) {
        if (!token) continue;
        if (/^\s+$/.test(token)) {
          frag.appendChild(document.createTextNode(' '));
        } else {
          const mask = document.createElement('span');
          mask.className = 'word-mask';
          mask.setAttribute('aria-hidden', 'true');
          const word = document.createElement('span');
          word.className = 'word';
          word.style.setProperty('--word-delay', `${Math.min(wordIdx * 20, 100)}ms`);
          word.textContent = token;
          wordIdx += 1;
          mask.appendChild(word);
          frag.appendChild(mask);
        }
      }
      node.parentNode?.replaceChild(frag, node);
      return;
    }

    if (node.nodeType === Node.ELEMENT_NODE) {
      const elem = node as HTMLElement;
      elem.setAttribute('aria-hidden', 'true');
      const children = Array.from(elem.childNodes);
      for (const child of children) {
        wrapWordsInNode(child);
      }
    }
  };

  for (const child of Array.from(elNode.childNodes)) {
    wrapWordsInNode(child);
  }
}

function renderChapterHead(actIndex: number, rightLabel: string): string {
  const ch = ACT_CHAPTERS[actIndex];
  if (!ch) return '';
  return `
    <div class="sec-head" data-rv="fade" aria-hidden="true">
      <span class="k"><b>${ch.code}</b> — ${ch.label}</span>
      <span class="rule"></span>
      <span class="k">${rightLabel}</span>
    </div>
  `;
}

function renderSchematicSvg(): string {
  return `
    <svg viewBox="0 0 560 300" role="img" aria-label="2D architectural telemetry layout schematic">
      <rect x="16" y="16" width="528" height="268" rx="4" fill="#090d12" stroke="rgba(223,231,224,0.16)" stroke-width="1" />
      <rect x="44" y="84" width="136" height="122" fill="rgba(56,189,248,0.08)" stroke="#38bdf8" stroke-width="1.1" />
      <text x="112" y="140" text-anchor="middle" fill="#dfe7e0" font-size="11" font-family="monospace">CPU · PDH 500%</text>
      <text x="112" y="158" text-anchor="middle" fill="#aab4ad" font-size="9.5" font-family="monospace">16 Cores · 0.5 ms</text>
      <rect x="212" y="84" width="136" height="122" fill="rgba(232,76,34,0.09)" stroke="#e84c22" stroke-width="1.1" />
      <text x="280" y="140" text-anchor="middle" fill="#dfe7e0" font-size="11" font-family="monospace">RTX 3050 · DXGI</text>
      <text x="280" y="158" text-anchor="middle" fill="#aab4ad" font-size="9.5" font-family="monospace">D3cold Zero-Wake</text>
      <rect x="380" y="84" width="136" height="122" fill="rgba(167,139,250,0.08)" stroke="#a78bfa" stroke-width="1.1" />
      <text x="448" y="140" text-anchor="middle" fill="#dfe7e0" font-size="11" font-family="monospace">NVMe · IOCTL 51</text>
      <text x="448" y="158" text-anchor="middle" fill="#aab4ad" font-size="9.5" font-family="monospace">LHM v0.9.6 + SMART</text>
      <text x="280" y="252" text-anchor="middle" fill="#78837c" font-size="10" font-family="monospace">127.0.0.1 LOOPBACK · STANDALONE ARCHITECTURE DIAGRAM</text>
    </svg>
  `;
}

function renderBrandSvg(): string {
  return `
    <svg viewBox="0 0 44 44" fill="none" aria-hidden="true">
      <circle cx="22" cy="25" r="8.2" stroke="#e84c22" stroke-width="1.4" />
      <path d="M6 13h32M10 18.4h24M22 8.5v27" stroke="#dfe7e0" stroke-width="1.45" />
      <path d="M14.5 35.5h15" stroke="#dfe7e0" stroke-opacity="0.55" stroke-width="1.15" />
    </svg>
  `;
}

function buildApp(): void {
  const root = document.getElementById('app');
  if (!root) return;

  const syncViewportWidthVar = () => {
    const w = document.documentElement.clientWidth || window.innerWidth;
    document.documentElement.style.setProperty('--vw', `${w}px`);
  };
  syncViewportWidthVar();

  const urlParams = new URLSearchParams(window.location.search);
  const noglParam = urlParams.get('nogl') === '1';
  const shotRaw = urlParams.get('shot');
  const shotIndex =
    shotRaw !== null && /^-?\d+$/.test(shotRaw.trim())
      ? Math.max(0, Math.min(5, Number(shotRaw.trim())))
      : null;
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  const preloaderEl = document.getElementById('preloader');
  const preBarFill = document.getElementById('pre-bar-fill');
  const prePct = document.getElementById('pre-pct');
  let preloaderDismissed = false;
  let preloaderFailsafeTimer: number | undefined;

  const setPreloaderProgress = (pct: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(pct)));
    if (preBarFill) preBarFill.style.width = `${clamped}%`;
    if (prePct) prePct.textContent = `${clamped}%`;
  };

  const dismissPreloader = (immediate = false) => {
    if (preloaderDismissed) return;
    preloaderDismissed = true;
    if (preloaderFailsafeTimer !== undefined) {
      window.clearTimeout(preloaderFailsafeTimer);
      preloaderFailsafeTimer = undefined;
    }
    setPreloaderProgress(100);
    if (!preloaderEl) return;
    if (immediate) {
      preloaderEl.style.transition = 'none';
    }
    preloaderEl.classList.add('done');
  };

  setPreloaderProgress(42);
  preloaderFailsafeTimer = window.setTimeout(() => dismissPreloader(false), 580);

  root.innerHTML = `
    <div id="world-host"></div>
    <div class="site-vignette" aria-hidden="true"></div>
    <div id="grain" aria-hidden="true"></div>
    <div class="cur-dot" id="cursor" aria-hidden="true"></div>

    <div id="hotspot-layer" class="hotspot-layer" aria-hidden="false"></div>

    <div id="inspect-hud" class="inspect-hud" role="dialog" aria-modal="true" aria-label="Full-screen 3D hardware inspector">
      <div class="inspect-topbar">
        <div class="inspect-pills">
          <span class="pill tnum"><span class="live-dot"></span>3D Hardware Lab</span>
          <span class="pill tnum hide-xs-pill" id="inspect-mode-pill">${MODE_LABELS.overview.status}</span>
        </div>
        <div class="inspect-actions">
          <button type="button" class="btn btn-sm" id="inspect-explode-btn" aria-pressed="false">Explode Layers</button>
          <button type="button" class="btn btn-sm" id="inspect-orbit-btn" aria-pressed="true">Orbit: Auto</button>
          <button type="button" class="btn btn-sm" id="inspect-quality-btn">Quality: Auto</button>
          <button type="button" class="btn btn-sm" id="inspect-reset-btn">Reset</button>
          <button type="button" class="btn btn-sm btn-primary" id="inspect-exit-btn">Exit 3D Lab</button>
        </div>
      </div>

      <div class="inspect-bottom">
        <div class="inspect-card" id="inspect-sub-card">
          <div class="inspect-card-head">
            <span class="eyebrow" id="inspect-sub-code" style="margin:0;font-size:10px;">INTERACTIVE RIG</span>
            <div style="display:inline-flex;align-items:center;gap:6px;">
              <span class="pill tnum" id="inspect-sub-latency">Click any 3D pin</span>
              <button type="button" class="btn btn-sm" id="inspect-card-toggle" aria-expanded="true" style="height:24px;padding:0 9px;">Minimize</button>
            </div>
          </div>
          <h3 id="inspect-sub-title">ZOR Sentinel Hardware Architecture</h3>
          <div id="inspect-card-body">
            <p id="inspect-sub-desc">
              Drag anywhere to orbit 360°, scroll or pinch to zoom, or tap any subsystem pin to inspect its Win32/PDH/IOCTL telemetry path.
            </p>
            <div class="api-chips" id="inspect-sub-apis"></div>
          </div>
          <div class="inspect-sub-nav" id="inspect-sub-nav" style="margin-top:10px;"></div>
        </div>

        <div class="inspect-bottom-right" id="inspect-bottom-right">
          <div class="mode-bar" role="group" aria-label="3D inspector modes" id="inspect-mode-bar"></div>
          <div class="inspect-zoom-row">
            <span class="pill tnum hide-xs-pill" style="font-size:10px;">Keys: E Explode · O Orbit · R Reset · 1–6 Pin</span>
            <button type="button" class="btn btn-sm" id="inspect-zoom-out" aria-label="Zoom out"></button>
            <button type="button" class="btn btn-sm" id="inspect-zoom-in" aria-label="Zoom in"></button>
          </div>
        </div>
      </div>
    </div>

    <header class="nav" id="nav">
      <div class="scroll-progress" id="scroll-progress" aria-hidden="true"></div>
      <a class="brand" href="#top" data-cursor>
        ${renderBrandSvg()}
        <span class="brand-tx"><b>ZOR SENTINEL</b><i>KERNEL TELEMETRY ENGINE</i></span>
      </a>

      <nav class="nav-links" aria-label="Site sections" id="nav-links">
        <a class="nav-link" href="#architecture" data-cursor><span>Architecture</span><span class="alt">Kernel</span></a>
        <a class="nav-link" href="#gallery" data-cursor><span>Screens</span><span class="alt">15 Views</span></a>
        <a class="nav-link" href="#telemetry" data-cursor><span>Benchmarks</span><span class="alt">0.468%</span></a>
        <a class="nav-link" href="#security" data-cursor><span>Security</span><span class="alt">127.0.0.1</span></a>
        <a class="nav-link" href="#download" data-cursor><span>Download</span><span class="alt">${DEFAULT_RELEASE.version}</span></a>
        <div class="nav-drawer-actions">
          <button type="button" class="btn" id="drawer-lab-btn">Enter 3D Hardware Lab</button>
          <a class="btn" href="${REPO_URL}" target="_blank" rel="noopener noreferrer">GitHub Source</a>
        </div>
      </nav>

      <div class="nav-cta-group">
        <button type="button" class="nav-lab-trigger" id="nav-lab-btn" data-cursor>3D Lab</button>
        <a class="nav-dl-btn" href="${DEFAULT_RELEASE.downloadUrl}" id="nav-download" data-cursor>
          <span>Download ${DEFAULT_RELEASE.version}</span>
        </a>
        <button type="button" class="nav-burger" id="mobile-menu-btn" aria-expanded="false" aria-controls="nav-links" aria-label="Toggle navigation menu" data-cursor>
          <i></i><i></i>
        </button>
      </div>
    </header>

    <nav class="rail" aria-label="Scroll acts" id="act-rail"></nav>

    <div class="page site-layer" id="page-root">
      <section class="hero" id="top" data-act="0">
        <div class="hero-top">
          <div class="eyebrow" data-rv="fade">
            <span class="eyebrow-dot" aria-hidden="true"></span>
            <span>Build <span id="hero-eyebrow-ver">${DEFAULT_RELEASE.version}</span> — Windows 10 / 11 x64 · Zero AI</span>
          </div>
          <h1 class="display h-hero word-reveal">
            Kernel telemetry, rendered at silicon depth.
          </h1>
          <p class="hero-sub body" data-rv="up">
            Real-time CPU boost clocks, hybrid GPU VRAM, NVMe IOCTL thermals, dual-battery health, and local process control—offline in one portable Windows utility.
          </p>
          <div class="hero-actions" data-rv="up">
            <a class="cta-pill cta-pill--accent" href="${DEFAULT_RELEASE.downloadUrl}" id="hero-download" data-cursor>
              <i></i>
              <span id="hero-download-icon"></span>
              <span>Download <span id="hero-version">${DEFAULT_RELEASE.version}</span> · <span id="hero-size">${DEFAULT_RELEASE.sizeLabel}</span></span>
            </a>
            <button type="button" class="arrowlink" id="hero-lab-btn" data-cursor>
              <span>Inspect 3D Rig</span>
              <span class="ar" id="hero-arrow-icon"></span>
            </button>
          </div>
          <div class="nogl-schematic" id="hero-fallback-wrap" aria-label="2D architectural telemetry diagram">
            ${renderSchematicSvg()}
          </div>
        </div>

        <div class="hero-spacer"></div>

        <button type="button" class="peek" id="peek-lab-btn" data-rv="fade" data-cursor aria-label="Open full-screen 3D Hardware Lab">
          <span class="peek-fr">
            <img id="peek-lab-img" src="${createPeekPreviewDataUrl()}" alt="" loading="eager" decoding="sync" />
            <span class="peek-play"><span id="peek-play-icon"></span></span>
          </span>
          <span class="peek-cap">
            <b>ENTER 3D HARDWARE LAB</b>
            <i>ORBIT · EXPLODE · 6 PINS</i>
          </span>
        </button>

        <div class="hero-foot">
          <div class="hero-cue" data-rv="fade">
            <span>WIN32 · PDH · DXGI · NVML · IOCTL</span>
            <span class="track"><i></i></span>
            <span>Scroll to explore</span>
          </div>
          <div class="chapters" id="hero-chips">
            <button type="button" class="chip on" data-jump="#architecture" data-rv="up" data-cursor>
              <span class="num tnum">01</span>
              <span><b>Kernel Engine</b><p>0.468% idle CPU across 16 threads</p></span>
            </button>
            <button type="button" class="chip" data-jump="#gallery" data-rv="up" data-cursor>
              <span class="num tnum">02</span>
              <span><b>15 Screens</b><p>Live Light & Dark Windows 11 views</p></span>
            </button>
            <button type="button" class="chip" data-jump="#telemetry" data-rv="up" data-cursor>
              <span class="num tnum">03</span>
              <span><b>Subsystem Atlas</b><p>PDH, DXGI, NVML & IOCTL Prop 51</p></span>
            </button>
            <button type="button" class="chip" data-jump="#download" data-rv="up" data-cursor>
              <span class="num tnum">04</span>
              <span><b>Portable Vault</b><p>37.4 MB standalone · Zero cloud</p></span>
            </button>
          </div>
        </div>

        <div class="word-fb" aria-hidden="true">ZOR</div>
      </section>

      <section class="sec" id="architecture" data-act="1">
        ${renderChapterHead(1, 'WIN32 · PDH · DXGI')}
        <div class="gate-grid">
          <h2 class="display h-sec word-reveal">Silicon truth without kernel drivers or bloat.</h2>
          <div class="gate-copy">
            <p class="lead" data-rv="up">
              ZOR Sentinel bypasses superficial averages. Every metric originates directly from native Windows instrumentation: instance-private processor counter deltas, normalized PDH boost ratios up to 500%, and adapter LUID matching via DXGI and NVML.
            </p>
            <p class="body" data-rv="up">
              Sleeping discrete Optimus GPUs are inspected safely via <code>cfgmgr32</code> D3 power states before NVML polls them, keeping battery draw untouched. Storage queries hit non-admin <code>IOCTL_STORAGE_QUERY_PROPERTY</code> Property 51, while an isolated LibreHardwareMonitor v0.9.6 bridge keeps .NET sensor polling separate from FastAPI.
            </p>
            <button type="button" class="arrowlink" id="arch-focus-3d" style="margin-top:30px;" data-rv="fade" data-cursor>
              <span>Inspect Exploded Architecture in 3D</span>
              <span class="ar" id="arch-arrow-icon"></span>
            </button>
          </div>
        </div>

        <div class="gate-stats" data-rv="up">
          <div>
            <span>Combined Idle CPU</span>
            <b class="tnum">0.468%</b>
            <small>0.424% Python + 0.043% LHM over 20.25s WebSocket streaming</small>
          </div>
          <div>
            <span>1s Fast Tick Loop</span>
            <b class="tnum">~34.8 ms</b>
            <small>&lt;3.5% of 1000 ms wall budget across CPU, RAM, GPU, Disk & Net</small>
          </div>
          <div>
            <span>Memory Footprint</span>
            <b class="tnum">99.22 MB</b>
            <small>76.16 MB private bytes · NtQuerySystemInformation bulk scan</small>
          </div>
          <div>
            <span>30-Day SQLite WAL</span>
            <b class="tnum">8.54 MB</b>
            <small>103,680 downsampled rows · 24h query completes in 31.68 ms</small>
          </div>
        </div>
      </section>

      <section class="sec" id="gallery" data-act="2">
        ${renderChapterHead(2, 'LIGHT & DARK CAPTURES')}
        <div class="cards-head">
          <h2 class="display h-sec word-reveal">Fifteen native screens from real Windows 11 hardware.</h2>
          <p class="body-lg" data-rv="up">
            Captured directly from a Ryzen 7 7435HS + RTX 3050 system running ZOR Sentinel natively. Inspect any plate full-resolution or browse every route below.
          </p>
        </div>

        <div class="cards" id="gallery-grid"></div>

        <div class="screens-strip" data-rv="up">
          <div class="strip-head">
            <div>
              <strong style="font-size:13px;font-weight:500;letter-spacing:0.06em;text-transform:uppercase;">Complete 15-Screen Index</strong>
              <span style="display:block;font-size:11.5px;color:var(--muted);">Filter navigation groups and inspect collector bindings per route</span>
            </div>
            <div class="tab-bar" role="tablist" aria-label="Filter application screens" id="screen-group-tabs"></div>
          </div>
          <div class="screens-cloud" id="screens-cloud" aria-label="Application screens"></div>
          <div class="screen-detail-bar">
            <div>
              <strong id="screen-detail-name" style="color:var(--bone);font-weight:500;">Overview</strong>
              <span class="pill tnum" id="screen-detail-route" style="margin-left:8px;">#/</span>
              <span style="margin-left:10px;color:var(--bone-dim);" id="screen-detail-scope"></span>
            </div>
            <code style="font-size:11px;color:var(--cryo);" id="screen-detail-apis"></code>
          </div>
        </div>
      </section>

      <section class="sec" id="telemetry" data-act="3">
        ${renderChapterHead(3, '6 COLLECTORS · 83 SENSORS')}
        <div class="cur-head">
          <h2 class="display h-sec word-reveal">Six hardware layers. Measured at microsecond precision.</h2>
          <p class="body-lg" data-rv="up">
            Select any architectural layer to focus its hardware geometry inside the live 3D rig, or switch simulated workload presets to observe 16-core scaling and fan thermal curves.
          </p>
        </div>

        <div class="cur" id="features-grid"></div>

        <div class="arch-trace-strip" id="arch-inspector">
          <div style="max-width:740px;">
            <span class="eyebrow" id="arch-code" style="margin-bottom:6px;">${SUBSYSTEM_SPECS.cpu.code} · ${SUBSYSTEM_SPECS.cpu.layerLabel}</span>
            <h3 style="margin:0 0 6px;font-size:18px;font-weight:400;" id="arch-title">${SUBSYSTEM_SPECS.cpu.title}</h3>
            <p style="margin:0 0 10px;font-size:13px;color:var(--bone-dim);" id="arch-summary">${SUBSYSTEM_SPECS.cpu.summary}</p>
            <div class="api-chips" id="arch-apis"></div>
            <p style="margin:8px 0 0;font-size:11.5px;font-family:var(--font-mono);color:#86efac;" id="arch-verified"></p>
          </div>
          <div style="display:flex;flex-direction:column;align-items:flex-end;gap:10px;">
            <span class="pill tnum" id="arch-latency">${SUBSYSTEM_SPECS.cpu.latency}</span>
            <button type="button" class="btn btn-sm" id="arch-explode-btn" aria-pressed="false" data-cursor>Toggle Layer Cutaway</button>
          </div>
        </div>

        <div class="sim-bench-frame" id="telemetry-sim-host" data-rv="up"></div>
      </section>

      <section class="sec" id="security" data-act="4">
        ${renderChapterHead(4, 'LOCAL-FIRST DEFENSE')}
        <div class="cards-head">
          <h2 class="display h-sec word-reveal">Local loopback security with honest limits.</h2>
          <p class="body-lg" data-rv="up">
            No hidden AI clouds, no telemetry beacons, no fake health guesses. Unsupported or HVCI/Ring0-gated registers return <code>null</code> (<code>—</code>) transparently.
          </p>
        </div>

        <div class="sec-table" id="security-grid" data-rv="up"></div>

        <div class="honest-banner" data-rv="up">
          <strong>Honest Ring0 & SMART Caveat:</strong> Non-elevated or Windows 11 Memory Integrity (HVCI)-enabled sessions keep GPU (NVML/DXGI/PDH),
          NVMe IOCTL Prop 51, ACPI ThermalZone, Memory, WLAN, and Battery IOCTL sensors fully active, while marking Ring0 CPU package sensors as
          <code>status: "unavailable"</code> (<code>—</code>) instead of fabricating numbers.
        </div>
      </section>

      <section class="sec fin" id="download" data-act="5">
        <div class="eyebrow" data-rv="fade">
          <span class="eyebrow-dot" aria-hidden="true"></span>
          <span>Chapter 05 — Release Vault · <span id="dl-version">${DEFAULT_RELEASE.version}</span></span>
        </div>
        <h2 class="display word-reveal">Local first. Zero cloud.</h2>
        <p class="body-lg fin-lead" data-rv="up">
          Self-contained Windows x64 bundle embedding Python 3.12.5, pinned wheels, React 19 UI, ZorSensorBridge.exe, and ZorTray.exe—runs offline on any Intel Core/Ultra or AMD Ryzen laptop.
        </p>

        <div class="fin-actions" data-rv="up">
          <a class="cta-pill cta-pill--accent" href="${DEFAULT_RELEASE.downloadUrl}" id="dl-primary" data-cursor>
            <i></i>
            <span id="dl-primary-icon"></span>
            <span>Download Portable ZIP (<span id="dl-size">${DEFAULT_RELEASE.sizeLabel}</span>)</span>
          </a>
          <a class="arrowlink" href="${DEFAULT_RELEASE.releaseUrl}" target="_blank" rel="noopener noreferrer" id="dl-notes" data-cursor>
            <span>Release Notes <span id="dl-notes-ver">${DEFAULT_RELEASE.version}</span></span>
            <span class="ar" id="dl-notes-arrow"></span>
          </a>
        </div>

        <div class="vault-drawer" data-rv="up">
          <div>
            <strong style="font-size:13px;font-weight:500;letter-spacing:0.08em;text-transform:uppercase;color:var(--bone);">Integrity & Hardware Scope</strong>
            <p style="margin:8px 0 0;font-size:12.5px;color:var(--bone-dim);line-height:1.6;">
              Verify the SHA-256 archive digest before extraction. Runs cleanly from paths containing spaces across standard or elevated sessions—zero global Python or Node setup needed.
            </p>
            <div class="sha-row">
              <span style="color:var(--muted);">SHA-256:</span>
              <code id="dl-sha">${DEFAULT_RELEASE.sha256}</code>
              <button type="button" class="btn btn-sm" style="margin-left:auto;" id="copy-sha-btn" data-cursor>Copy SHA</button>
            </div>
          </div>

          <div style="min-width:0;">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
              <div class="tab-bar" role="tablist" aria-label="Launch instructions" id="quickstart-tabs"></div>
              <button type="button" class="btn btn-sm" id="copy-code-btn" data-cursor>Copy Script</button>
            </div>
            <pre class="code-panel"><code id="quickstart-code"></code></pre>
          </div>
        </div>
      </section>

      <footer class="foot">
        <div class="foot-grid">
          <div class="foot-brand">
            ${renderBrandSvg()}
            <p>Precision Windows 10/11 hardware monitoring, local SQLite analytics, and safe process inspection—built natively without cloud dependencies or AI bloat.</p>
          </div>
          <div>
            <h4>Chapters</h4>
            <ul>
              <li><a href="#top" data-cursor>Kernel Hero</a></li>
              <li><a href="#architecture" data-cursor>Architecture</a></li>
              <li><a href="#gallery" data-cursor>15 Screens</a></li>
              <li><a href="#telemetry" data-cursor>Subsystem Atlas</a></li>
            </ul>
          </div>
          <div>
            <h4>Verification</h4>
            <ul>
              <li><a href="${REPO_URL}/blob/main/docs/BENCHMARKS.md" target="_blank" rel="noopener noreferrer" data-cursor>Hardware Benchmarks</a></li>
              <li><a href="${REPO_URL}/blob/main/docs/SECURITY.md" target="_blank" rel="noopener noreferrer" data-cursor>Security Architecture</a></li>
              <li><a href="${REPO_URL}/blob/main/docs/PACKAGING.md" target="_blank" rel="noopener noreferrer" data-cursor>Packaging Guide</a></li>
              <li><a href="${REPO_URL}/actions" target="_blank" rel="noopener noreferrer" data-cursor>GitHub Actions CI</a></li>
            </ul>
          </div>
          <div>
            <h4>Releases</h4>
            <ul>
              <li><a href="${DEFAULT_RELEASE.downloadUrl}" id="foot-dl-link" data-cursor>Portable ZIP (${DEFAULT_RELEASE.version})</a></li>
              <li><a href="${REPO_URL}/releases" target="_blank" rel="noopener noreferrer" data-cursor>All Releases</a></li>
              <li><a href="${REPO_URL}" target="_blank" rel="noopener noreferrer" data-cursor>Source Repository</a></li>
              <li><a href="#download" data-cursor>SHA-256 Checksum</a></li>
            </ul>
          </div>
        </div>
        <div class="foot-base">
          <span>© 2026 ZOR Sentinel · MIT License</span>
          <span>127.0.0.1 Loopback · Zero LLMs</span>
          <span>Win32 · PDH · DXGI · NVML · Three.js</span>
        </div>
      </footer>
    </div>

    <div class="lightbox" id="lightbox" role="dialog" aria-modal="true" aria-label="Screenshot preview">
      <div class="lightbox-inner">
        <div class="lightbox-bar">
          <strong id="lightbox-title">Preview</strong>
          <div style="display:inline-flex;align-items:center;gap:6px;">
            <button type="button" class="btn btn-sm" id="lightbox-prev" aria-label="Previous screenshot"></button>
            <button type="button" class="btn btn-sm" id="lightbox-next" aria-label="Next screenshot"></button>
            <button type="button" class="btn btn-sm" id="lightbox-close" aria-label="Close preview"></button>
          </div>
        </div>
        <img id="lightbox-img" alt="ZOR Sentinel screenshot preview" />
      </div>
    </div>
  `;

  // Paint tactile monochrome film grain canvas onto #grain
  const grainEl = document.getElementById('grain');
  if (grainEl) {
    try {
      grainEl.style.backgroundImage = `url(${createGrainTileDataUrl()})`;
    } catch {
      // Ignore rare canvas restriction
    }
  }

  // Inject crisp Lucide icons into key controls
  const setIcon = (id: string, icon: Parameters<typeof createElement>[0], size = 14) => {
    const target = document.getElementById(id);
    if (target) target.replaceChildren(createElement(icon, { size, 'stroke-width': 1.75 }));
  };
  setIcon('hero-download-icon', Download, 14);
  setIcon('dl-primary-icon', Download, 14);
  setIcon('hero-arrow-icon', ArrowUpRight, 13);
  setIcon('arch-arrow-icon', ArrowUpRight, 13);
  setIcon('dl-notes-arrow', ArrowUpRight, 13);
  setIcon('peek-play-icon', Play, 13);
  setIcon('inspect-zoom-out', ZoomOut, 13);
  setIcon('inspect-zoom-in', ZoomIn, 13);
  setIcon('lightbox-prev', ChevronLeft, 15);
  setIcon('lightbox-next', ChevronRight, 15);
  setIcon('lightbox-close', X, 15);

  // Word-split headings for staggered editorial reveal
  document.querySelectorAll<HTMLElement>('.word-reveal').forEach(applyWordSplitReveal);

  // =========================================================
  // Mount Custom Fine-Pointer Circular Cursor (Desktop Fine Pointer)
  // =========================================================
  const cursorDot = document.getElementById('cursor');
  const isFinePointer = window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false;
  if (cursorDot && isFinePointer && !reducedMotion) {
    let cx = window.innerWidth * 0.5;
    let cy = window.innerHeight * 0.5;
    let tx = cx;
    let ty = cy;
    let cursorRaf = 0;

    const stepCursor = () => {
      cx += (tx - cx) * 0.22;
      cy += (ty - cy) * 0.22;
      cursorDot.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0)`;
      if (Math.abs(tx - cx) > 0.2 || Math.abs(ty - cy) > 0.2) {
        cursorRaf = window.requestAnimationFrame(stepCursor);
      } else {
        cursorRaf = 0;
      }
    };

    window.addEventListener(
      'pointermove',
      (e) => {
        tx = e.clientX;
        ty = e.clientY;
        const target = e.target as Element | null;
        cursorDot.classList.toggle('act', Boolean(target?.closest('[data-cursor], button, a')));
        if (!cursorRaf) cursorRaf = window.requestAnimationFrame(stepCursor);
      },
      { passive: true },
    );
  }

  // =========================================================
  // Mount Persistent Three.js 3D Hardware World & Pin Solver
  // =========================================================
  const worldHost = document.getElementById('world-host');
  const hotspotLayer = document.getElementById('hotspot-layer');
  const inspectModePill = document.getElementById('inspect-mode-pill');
  const orbBtn = document.getElementById('inspect-orbit-btn');

  let webglAvailable = true;
  let currentMode: SentinelMode = 'overview';
  let exploded = false;
  let inspectMode = false;
  let labFocusedSubsystem: SubsystemId | null = null;
  let archActiveSubsystem: SubsystemId = 'cpu';
  let hoveredSubsystem: SubsystemId | null = null;
  let world: SentinelWorld | null = null;

  const pinElements = new Map<SubsystemId, HTMLButtonElement>();
  const subsystemOrder: SubsystemId[] = ['cpu', 'gpu', 'nvme', 'thermals', 'network', 'shield'];

  const setWebglControlsEnabled = (enabled: boolean) => {
    webglAvailable = enabled;
    document.body.classList.toggle('webgl-unavailable', !enabled);
    const controlIds = ['nav-lab-btn', 'hero-lab-btn', 'drawer-lab-btn', 'peek-lab-btn', 'arch-focus-3d', 'arch-explode-btn'];
    for (const id of controlIds) {
      const btn = document.getElementById(id) as HTMLButtonElement | null;
      if (btn) {
        btn.disabled = !enabled;
        btn.title = enabled ? '' : 'Interactive 3D view requires WebGL support';
      }
    }
    if (!enabled) {
      pinElements.forEach((pin) => {
        pin.style.visibility = 'hidden';
        pin.style.opacity = '0';
        pin.style.pointerEvents = 'none';
        pin.tabIndex = -1;
        pin.setAttribute('aria-hidden', 'true');
        pin.style.transform = 'translate3d(-999px, -999px, 0)';
      });
    }
  };

  if (hotspotLayer) {
    subsystemOrder.forEach((id) => {
      const spec = SUBSYSTEM_SPECS[id];
      const pin = el('button', 'hotspot-pin');
      pin.type = 'button';
      pin.tabIndex = -1;
      pin.setAttribute('aria-hidden', 'true');
      pin.setAttribute('aria-label', `Inspect ${spec.title}`);
      pin.style.setProperty('--pin-color', spec.accentHex);
      const dot = el('i');
      const label = el('span', undefined, PIN_LABELS_DESKTOP[id]);
      pin.append(dot, label);
      pin.addEventListener('pointerenter', () => {
        world?.setHoverPaused(true, true);
        world?.setHoveredSubsystem(id);
      });
      pin.addEventListener('pointerleave', () => {
        world?.setHoverPaused(false);
        world?.setHoveredSubsystem(null);
      });
      pin.addEventListener('click', (e) => {
        e.stopPropagation();
        selectSubsystem(id, true);
      });
      hotspotLayer.appendChild(pin);
      pinElements.set(id, pin);
    });
  }

  const updatePinPositions = (points: HotspotProjection[]) => {
    if (!webglAvailable || !inspectMode) {
      pinElements.forEach((pin) => {
        pin.style.visibility = 'hidden';
        pin.style.opacity = '0';
        pin.style.pointerEvents = 'none';
        pin.tabIndex = -1;
        pin.setAttribute('aria-hidden', 'true');
        pin.style.transform = 'translate3d(-999px, -999px, 0)';
      });
      return;
    }

    const useCompactPinLabels = window.innerWidth <= 520;
    pinElements.forEach((pin, id) => {
      const span = pin.querySelector('span');
      const targetText = useCompactPinLabels ? PIN_LABELS_COMPACT[id] : PIN_LABELS_DESKTOP[id];
      if (span && span.textContent !== targetText) span.textContent = targetText;
    });

    const getVisibleRect = (node: Element | null): DOMRect | null => {
      if (!node) return null;
      const st = window.getComputedStyle(node);
      if (st.display === 'none' || st.visibility === 'hidden') return null;
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    };

    const obstacles: DOMRect[] = [];
    const topR = getVisibleRect(document.querySelector('.inspect-topbar'));
    const cardR = getVisibleRect(document.getElementById('inspect-sub-card'));
    const botR = getVisibleRect(document.getElementById('inspect-bottom-right'));
    if (topR) obstacles.push(topR);
    if (cardR) obstacles.push(cardR);
    if (botR) obstacles.push(botR);

    interface PlacedPin {
      id: SubsystemId;
      pin: HTMLButtonElement;
      x: number;
      y: number;
      hw: number;
      hh: number;
      idx: number;
      safeLeft: number;
      safeRight: number;
      safeTop: number;
      safeBottom: number;
    }

    const placed: PlacedPin[] = [];
    const hiddenPins: HTMLButtonElement[] = [];

    points.forEach((pt, idx) => {
      const pin = pinElements.get(pt.id);
      if (!pin) return;
      const hw = (pin.offsetWidth || 64) * 0.5;
      const hh = (pin.offsetHeight || 24) * 0.5;
      const safeLeft = 10 + hw;
      const safeRight = window.innerWidth - 10 - hw;
      const safeTop = (topR ? topR.bottom + 8 : 56) + hh;
      const safeBottom = window.innerHeight - 10 - hh;

      if (!pt.visible || safeRight < safeLeft || safeBottom < safeTop) {
        hiddenPins.push(pin);
        return;
      }

      placed.push({
        id: pt.id,
        pin,
        x: Math.max(safeLeft, Math.min(safeRight, pt.x)),
        y: Math.max(safeTop, Math.min(safeBottom, pt.y)),
        hw,
        hh,
        idx,
        safeLeft,
        safeRight,
        safeTop,
        safeBottom,
      });
    });

    const hitsObs = (cx: number, cy: number, hw: number, hh: number) =>
      obstacles.some(
        (obs) => cx + hw + 4 > obs.left && cx - hw - 4 < obs.right && cy + hh + 4 > obs.top && cy - hh - 4 < obs.bottom,
      );

    for (let iter = 0; iter < 18; iter += 1) {
      for (const p of placed) {
        for (const obs of obstacles) {
          if (p.x + p.hw + 6 <= obs.left || p.x - p.hw - 6 >= obs.right || p.y + p.hh + 6 <= obs.top || p.y - p.hh - 6 >= obs.bottom) {
            continue;
          }
          const candUp = obs.top - 6 - p.hh;
          const candDown = obs.bottom + 6 + p.hh;
          if (candUp >= p.safeTop && !hitsObs(p.x, candUp, p.hw, p.hh)) {
            p.y = candUp;
          } else if (candDown <= p.safeBottom) {
            p.y = candDown;
          }
        }
      }
      for (let i = 0; i < placed.length; i += 1) {
        for (let j = i + 1; j < placed.length; j += 1) {
          const a = placed[i]!;
          const b = placed[j]!;
          const overlapX = a.hw + b.hw + 8 - Math.abs(b.x - a.x);
          const overlapY = a.hh + b.hh + 8 - Math.abs(b.y - a.y);
          if (overlapX > 0 && overlapY > 0) {
            const dir = Math.sign(b.y - a.y) || (a.idx < b.idx ? 1 : -1);
            a.y = Math.max(a.safeTop, Math.min(a.safeBottom, a.y - dir * overlapY * 0.55));
            b.y = Math.max(b.safeTop, Math.min(b.safeBottom, b.y + dir * overlapY * 0.55));
          }
        }
      }
    }

    for (const pin of hiddenPins) {
      pin.style.visibility = 'hidden';
      pin.style.opacity = '0';
      pin.style.pointerEvents = 'none';
      pin.tabIndex = -1;
      pin.setAttribute('aria-hidden', 'true');
      pin.style.transform = 'translate3d(-999px, -999px, 0)';
    }

    for (const p of placed) {
      if (hitsObs(p.x, p.y, p.hw, p.hh)) {
        p.pin.style.visibility = 'hidden';
        p.pin.style.opacity = '0';
        p.pin.style.pointerEvents = 'none';
        p.pin.tabIndex = -1;
        p.pin.setAttribute('aria-hidden', 'true');
        continue;
      }
      p.pin.style.visibility = 'visible';
      p.pin.style.opacity = '1';
      p.pin.style.pointerEvents = 'auto';
      p.pin.tabIndex = 0;
      p.pin.setAttribute('aria-hidden', 'false');
      p.pin.style.transform = `translate3d(${Math.round(p.x)}px, ${Math.round(p.y)}px, 0) translate(-50%, -50%)`;
      p.pin.classList.toggle('active', p.id === labFocusedSubsystem);
      p.pin.classList.toggle('hovered', p.id === hoveredSubsystem);
    }
  };

  const applyMode = (mode: SentinelMode, driveWorld = true) => {
    currentMode = mode;
    if (inspectModePill) inspectModePill.textContent = hoveredSubsystem ? `${SUBSYSTEM_SPECS[hoveredSubsystem].code} · ${SUBSYSTEM_SPECS[hoveredSubsystem].latency}` : MODE_LABELS[mode].status;
    document.querySelectorAll<HTMLButtonElement>('#inspect-mode-bar .mode-btn').forEach((btn) => {
      const active = btn.dataset.modeKey === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    if (driveWorld) world?.setMode(mode);
  };

  if (worldHost && !noglParam) {
    try {
      world = new SentinelWorld(worldHost, {
        onSelectSubsystem: (id) => {
          if (id) selectSubsystem(id, false);
        },
        onHoverSubsystem: (id) => {
          hoveredSubsystem = id;
          pinElements.forEach((pin, key) => pin.classList.toggle('hovered', key === id));
          if (inspectModePill) {
            inspectModePill.textContent = id
              ? `${SUBSYSTEM_SPECS[id].code} · ${SUBSYSTEM_SPECS[id].latency}`
              : MODE_LABELS[currentMode].status;
          }
        },
        onHotspotsProjected: updatePinPositions,
        onContextLost: () => {
          setWebglControlsEnabled(false);
          if (inspectMode) setInspectMode(false);
        },
        onContextRestored: () => {
          setWebglControlsEnabled(true);
          applyMode(currentMode, true);
        },
      });
      world.attachHudElements({
        inspectTop: document.querySelector<HTMLElement>('.inspect-topbar'),
        inspectBottom: document.querySelector<HTMLElement>('.inspect-bottom'),
        inspectCard: document.getElementById('inspect-sub-card'),
        inspectRight: document.getElementById('inspect-bottom-right'),
      });
      const peekSnap = world.getInitialSnapshotUrl();
      const peekImg = document.getElementById('peek-lab-img') as HTMLImageElement | null;
      if (peekSnap && peekImg) {
        peekImg.src = peekSnap;
      }
      setPreloaderProgress(100);
      dismissPreloader(shotIndex !== null || reducedMotion);
    } catch {
      setWebglControlsEnabled(false);
      setPreloaderProgress(100);
      dismissPreloader(true);
    }
  } else {
    setWebglControlsEnabled(false);
    setPreloaderProgress(100);
    dismissPreloader(true);
  }

  // Mode Switcher Bar inside Fullscreen 3D Lab
  const inspectModeBar = document.getElementById('inspect-mode-bar');
  if (inspectModeBar) {
    (Object.keys(MODE_LABELS) as SentinelMode[]).forEach((modeKey) => {
      const btn = el('button', `mode-btn${modeKey === currentMode ? ' active' : ''}`, MODE_LABELS[modeKey].label);
      btn.type = 'button';
      btn.dataset.modeKey = modeKey;
      btn.setAttribute('aria-pressed', String(modeKey === currentMode));
      btn.addEventListener('click', () => {
        labFocusedSubsystem = null;
        world?.focusSubsystem(null, true);
        applyMode(modeKey, true);
      });
      inspectModeBar.appendChild(btn);
    });
  }

  // Explode Layer Toggle
  const inspectExplodeBtn = document.getElementById('inspect-explode-btn');
  const archExplodeBtn = document.getElementById('arch-explode-btn');
  const syncExplode = (next: boolean) => {
    exploded = next;
    world?.setExploded(exploded);
    inspectExplodeBtn?.classList.toggle('active', exploded);
    inspectExplodeBtn?.setAttribute('aria-pressed', String(exploded));
    archExplodeBtn?.classList.toggle('active', exploded);
    archExplodeBtn?.setAttribute('aria-pressed', String(exploded));
    if (inspectExplodeBtn) inspectExplodeBtn.textContent = exploded ? 'Assemble Rig' : 'Explode Layers';
    if (archExplodeBtn) archExplodeBtn.textContent = exploded ? 'Collapse Layer Cutaway' : 'Toggle Layer Cutaway';
  };
  inspectExplodeBtn?.addEventListener('click', () => syncExplode(!exploded));
  archExplodeBtn?.addEventListener('click', () => syncExplode(!exploded));

  // Auto-Orbit Sync in 3D Lab
  const syncOrbitButton = (enabled: boolean) => {
    if (!orbBtn) return;
    orbBtn.setAttribute('aria-pressed', String(enabled));
    orbBtn.classList.toggle('active', enabled);
    orbBtn.textContent = enabled ? ' Orbit: Auto' : ' Orbit: Paused';
    orbBtn.prepend(createElement(enabled ? Pause : Play, { size: 11, 'stroke-width': 2 }));
  };
  syncOrbitButton(true);
  orbBtn?.addEventListener('click', () => {
    if (!world) return;
    const next = !world.getAutoRotate();
    world.setAutoRotate(next);
    syncOrbitButton(next);
  });

  // Quality Toggle
  const qualityBtn = document.getElementById('inspect-quality-btn');
  const qualityOrder: QualityMode[] = ['auto', 'high', 'eco'];
  qualityBtn?.addEventListener('click', () => {
    if (!world) return;
    const cur = world.getQualityMode();
    const next = qualityOrder[(qualityOrder.indexOf(cur) + 1) % qualityOrder.length]!;
    world.setQualityMode(next);
    qualityBtn.textContent = `Quality: ${next === 'auto' ? 'Auto' : next === 'high' ? 'High' : 'Eco'}`;
  });

  // Reset & Zoom Controls
  const resetAllCamera = () => {
    syncExplode(false);
    labFocusedSubsystem = null;
    applyMode('overview');
    world?.setAutoRotate(true);
    syncOrbitButton(true);
    world?.resetCamera();
  };
  document.getElementById('inspect-reset-btn')?.addEventListener('click', resetAllCamera);
  document.getElementById('inspect-zoom-in')?.addEventListener('click', () => world?.zoomBy(-0.95));
  document.getElementById('inspect-zoom-out')?.addEventListener('click', () => world?.zoomBy(0.95));

  // Subsystem Atlas Selection
  const setTxt = (id: string, val: string) => {
    const node = document.getElementById(id);
    if (node) node.textContent = val;
  };
  const renderApiChips = (node: HTMLElement | null, apis: string[]) => {
    if (!node) return;
    node.innerHTML = '';
    apis.forEach((api) => node.appendChild(el('span', 'api-chip', api)));
  };

  const featureCards = new Map<SubsystemId, HTMLElement>();
  const inspectNav = document.getElementById('inspect-sub-nav');

  const updateInspectorPanels = (id: SubsystemId) => {
    const spec = SUBSYSTEM_SPECS[id];
    archActiveSubsystem = id;
    featureCards.forEach((c, k) => c.classList.toggle('active', k === id));

    setTxt('arch-code', `${spec.code} · ${spec.layerLabel}`);
    setTxt('arch-title', spec.title);
    setTxt('arch-summary', spec.summary);
    setTxt('arch-latency', spec.latency);
    setTxt('arch-verified', formatVerifiedText(spec.verifiedFinding));
    renderApiChips(document.getElementById('arch-apis'), spec.apis);

    setTxt('inspect-sub-code', spec.code);
    setTxt('inspect-sub-latency', spec.latency);
    setTxt('inspect-sub-title', spec.title);
    setTxt('inspect-sub-desc', `${spec.summary} ${spec.verifiedFinding}`);
    renderApiChips(document.getElementById('inspect-sub-apis'), spec.apis);
    inspectNav?.querySelectorAll('button').forEach((btn) => {
      const active = btn.dataset.subId === id;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  };

  const selectSubsystem = (id: SubsystemId | null, focusWorld = true) => {
    if (!id) {
      labFocusedSubsystem = null;
      if (focusWorld) world?.focusSubsystem(null);
      return;
    }
    const spec = SUBSYSTEM_SPECS[id];
    labFocusedSubsystem = id;
    applyMode(spec.mode, false);
    if (focusWorld) world?.focusSubsystem(id);
    updateInspectorPanels(id);
  };

  if (inspectNav) {
    subsystemOrder.forEach((id) => {
      const btn = el('button', 'mode-btn', id.toUpperCase());
      btn.type = 'button';
      btn.dataset.subId = id;
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', () => selectSubsystem(id, true));
      inspectNav.appendChild(btn);
    });
  }

  // Populate Chapter III Subsystem Atlas (.cur)
  const featuresGrid = document.getElementById('features-grid');
  if (featuresGrid) {
    CORE_FEATURES.forEach((f, idx) => {
      const row = el('button', `les${idx === 0 ? ' active' : ''}`);
      row.type = 'button';
      row.setAttribute('data-cursor', '');
      row.append(
        el('span', 'k tnum', `0${idx + 1}`),
        el('h3', undefined, f.title),
        el('p', undefined, f.detail),
        el('span', 't tnum', f.tag),
        el('i', 'bar'),
      );
      row.addEventListener('click', () => selectSubsystem(f.id, true));
      featuresGrid.appendChild(row);
      featureCards.set(f.id, row);
    });
  }
  updateInspectorPanels('cpu');

  // Inspect Card Minimize Toggle & Modal State
  const inspectCard = document.getElementById('inspect-sub-card');
  const inspectCardToggle = document.getElementById('inspect-card-toggle');
  const setInspectCardCollapsed = (collapsed: boolean) => {
    inspectCard?.classList.toggle('collapsed', collapsed);
    if (inspectCardToggle) {
      inspectCardToggle.textContent = collapsed ? 'Details' : 'Minimize';
      inspectCardToggle.setAttribute('aria-expanded', String(!collapsed));
    }
  };
  inspectCardToggle?.addEventListener('click', () => {
    setInspectCardCollapsed(!(inspectCard?.classList.contains('collapsed') ?? false));
    window.requestAnimationFrame(() => world?.forceFrameSync());
  });

  let lastTriggerBeforeInspect: HTMLElement | null = null;
  let preLabMode: SentinelMode = 'overview';

  const setInspectMode = (enabled: boolean, trigger?: HTMLElement | null, targetSub?: SubsystemId) => {
    if (enabled && (!webglAvailable || !world)) return;

    inspectMode = enabled;
    document.body.classList.toggle('inspect-active', enabled);
    world?.setInspectMode(enabled);

    if (enabled) {
      lastTriggerBeforeInspect = trigger ?? (document.activeElement as HTMLElement | null);
      preLabMode = currentMode;
      closeMobileDrawer();
      setInspectCardCollapsed(window.innerWidth <= 768 || window.innerHeight <= 600);
      selectSubsystem(targetSub ?? archActiveSubsystem ?? 'cpu', true);
      window.setTimeout(() => document.getElementById('inspect-exit-btn')?.focus(), 40);
    } else {
      syncExplode(false);
      labFocusedSubsystem = null;
      world?.focusSubsystem(null, true);
      applyMode(preLabMode, true);
      lastTriggerBeforeInspect?.focus();
    }
  };

  document.getElementById('nav-lab-btn')?.addEventListener('click', (e) => setInspectMode(true, e.currentTarget as HTMLElement));
  document.getElementById('hero-lab-btn')?.addEventListener('click', (e) => setInspectMode(true, e.currentTarget as HTMLElement));
  document.getElementById('peek-lab-btn')?.addEventListener('click', (e) => setInspectMode(true, e.currentTarget as HTMLElement));
  document.getElementById('drawer-lab-btn')?.addEventListener('click', (e) => setInspectMode(true, e.currentTarget as HTMLElement));
  document.getElementById('arch-focus-3d')?.addEventListener('click', (e) =>
    setInspectMode(true, e.currentTarget as HTMLElement, archActiveSubsystem),
  );
  document.getElementById('inspect-exit-btn')?.addEventListener('click', () => setInspectMode(false));

  // Mobile Menu Drawer (slide-in sheet inside header, Kage pattern)
  const navEl = document.getElementById('nav');
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  const closeMobileDrawer = () => {
    navEl?.classList.remove('menu-open');
    document.documentElement.classList.remove('nav-open');
    mobileMenuBtn?.setAttribute('aria-expanded', 'false');
  };
  mobileMenuBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    navEl?.classList.add('drawer-ready');
    const isOpen = navEl?.classList.toggle('menu-open') ?? false;
    document.documentElement.classList.toggle('nav-open', isOpen);
    mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
  });
  document.querySelectorAll('#nav-links a').forEach((link) => {
    link.addEventListener('click', closeMobileDrawer);
  });

  // Hero chapter index clicks
  document.querySelectorAll<HTMLButtonElement>('#hero-chips .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const sel = chip.dataset.jump;
      if (sel) {
        document.querySelector(sel)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
      }
    });
  });

  // =========================================================
  // Chapter II Gallery Mosaic & Accessible Lightbox + 15-Route Explorer
  // =========================================================
  const galleryGrid = document.getElementById('gallery-grid');
  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightbox-img') as HTMLImageElement | null;
  const lightboxTitle = document.getElementById('lightbox-title');
  let lightboxIndex = 0;
  let lastFocusedShot: HTMLElement | null = null;

  const showLightboxAt = (idx: number, moveFocus = false) => {
    lightboxIndex = (idx + SCREENSHOTS.length) % SCREENSHOTS.length;
    const shot = SCREENSHOTS[lightboxIndex]!;
    if (lightbox && lightboxImg && lightboxTitle) {
      lightboxImg.src = shot.src;
      lightboxImg.alt = `${shot.title} — ${shot.subtitle}`;
      lightboxTitle.textContent = `${shot.title} (${lightboxIndex + 1}/${SCREENSHOTS.length}) — ${shot.subtitle}`;
      lightbox.classList.add('open');
      document.body.classList.add('lightbox-open');
      if (moveFocus) {
        window.setTimeout(() => document.getElementById('lightbox-close')?.focus(), 20);
      }
    }
  };

  const closeLightbox = () => {
    lightbox?.classList.remove('open');
    document.body.classList.remove('lightbox-open');
    lastFocusedShot?.focus();
  };

  document.getElementById('lightbox-close')?.addEventListener('click', closeLightbox);
  document.getElementById('lightbox-prev')?.addEventListener('click', () => showLightboxAt(lightboxIndex - 1));
  document.getElementById('lightbox-next')?.addEventListener('click', () => showLightboxAt(lightboxIndex + 1));
  lightbox?.addEventListener('click', (e) => {
    if (e.target === lightbox) closeLightbox();
  });

  if (galleryGrid) {
    // 3 primary editorial mosaic tiles matching Kage's 1.55fr + 2 stacked layout; Lightbox arrows cycle all 4 captures
    SCREENSHOTS.slice(0, 3).forEach((shot, idx) => {
      const card = el('button', 'card');
      card.type = 'button';
      card.setAttribute('data-cursor', '');
      card.setAttribute('data-rv', 'up');

      const fr = el('div', 'card-fr');
      const img = document.createElement('img');
      img.src = shot.src;
      img.alt = `${shot.title} — ${shot.subtitle}`;
      img.loading = 'lazy';

      const arrow = el('span', 'card-ar');
      arrow.appendChild(createElement(ArrowUpRight, { size: 13 }));

      const lab = el('div', 'card-lab');
      lab.append(el('b', undefined, shot.title), el('span', undefined, shot.badge));

      fr.append(img, arrow, lab);
      const meta = el('div', 'card-meta');
      meta.append(el('span', undefined, shot.subtitle), el('span', undefined, `0${idx + 1} / 04`));

      card.append(fr, meta);
      card.addEventListener('click', () => {
        lastFocusedShot = card;
        showLightboxAt(idx, true);
      });
      galleryGrid.appendChild(card);
    });
  }

  // Interactive 15-Screen Explorer
  const groupTabsWrap = document.getElementById('screen-group-tabs');
  const screensCloud = document.getElementById('screens-cloud');
  let activeGroup: 'All' | ScreenGroup = 'All';
  let activeScreenName = APP_SCREENS[0]!.name;

  const renderScreens = () => {
    if (!screensCloud) return;
    screensCloud.innerHTML = '';
    const filtered = activeGroup === 'All' ? APP_SCREENS : APP_SCREENS.filter((s) => s.group === activeGroup);
    filtered.forEach((s) => {
      const chip = el('button', `screen-chip${s.name === activeScreenName ? ' active' : ''}`);
      chip.type = 'button';
      chip.setAttribute('data-cursor', '');
      chip.setAttribute('aria-pressed', String(s.name === activeScreenName));
      chip.append(el('strong', undefined, s.name), document.createTextNode(` · ${s.route}`));
      chip.addEventListener('click', () => {
        activeScreenName = s.name;
        setTxt('screen-detail-name', `${s.group} / ${s.name}`);
        setTxt('screen-detail-route', s.route);
        setTxt('screen-detail-scope', s.scope);
        setTxt('screen-detail-apis', s.apis);
        renderScreens();
      });
      screensCloud.appendChild(chip);
    });
  };

  if (groupTabsWrap) {
    const groups: Array<'All' | ScreenGroup> = ['All', 'Overview', 'Hardware', 'Activity', 'Operations'];
    groups.forEach((grp) => {
      const count = grp === 'All' ? APP_SCREENS.length : APP_SCREENS.filter((s) => s.group === grp).length;
      const btn = el('button', `tab-btn${grp === activeGroup ? ' active' : ''}`, `${grp} (${count})`);
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('data-cursor', '');
      btn.setAttribute('aria-selected', String(grp === activeGroup));
      btn.addEventListener('click', () => {
        activeGroup = grp;
        Array.from(groupTabsWrap.children).forEach((c) => {
          c.classList.remove('active');
          c.setAttribute('aria-selected', 'false');
        });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        renderScreens();
      });
      groupTabsWrap.appendChild(btn);
    });
  }
  const firstScreen = APP_SCREENS[0]!;
  setTxt('screen-detail-name', `${firstScreen.group} / ${firstScreen.name}`);
  setTxt('screen-detail-route', firstScreen.route);
  setTxt('screen-detail-scope', firstScreen.scope);
  setTxt('screen-detail-apis', firstScreen.apis);
  renderScreens();

  // Mount Live Telemetry Simulator
  const simHost = document.getElementById('telemetry-sim-host');
  if (simHost) {
    mountTelemetrySimulator(simHost, (driveState, preset, userTriggered) => {
      world?.setTelemetryDrive(driveState);
      if (userTriggered && !inspectMode) {
        world?.focusSubsystem(null, false);
        applyMode(preset.mode, true);
      }
    });
  }

  // Populate Security Boundaries Table
  const securityGrid = document.getElementById('security-grid');
  if (securityGrid) {
    SECURITY_PILLARS.forEach((p, idx) => {
      const cell = el('div', 'sec-cell');
      const top = el('div', 'sec-cell-top');
      top.append(el('span', 'eyebrow', `0${idx + 1}`), el('span', 'pill tnum', p.badge));
      cell.append(top, el('h3', undefined, p.title), el('p', undefined, p.detail));
      securityGrid.appendChild(cell);
    });
  }

  // Quickstart Tabs & Copy Helpers
  const tabsWrap = document.getElementById('quickstart-tabs');
  const codeEl = document.getElementById('quickstart-code');
  let activeTab: keyof typeof QUICKSTART_TABS = 'portable';
  const renderCode = () => {
    if (codeEl) codeEl.textContent = QUICKSTART_TABS[activeTab].code;
  };
  if (tabsWrap) {
    (Object.keys(QUICKSTART_TABS) as Array<keyof typeof QUICKSTART_TABS>).forEach((k) => {
      const btn = el(
        'button',
        `tab-btn${k === activeTab ? ' active' : ''}`,
        k === 'portable' ? 'Portable ZIP' : k === 'source' ? 'From Source' : 'Tailscale',
      );
      btn.type = 'button';
      btn.setAttribute('role', 'tab');
      btn.setAttribute('data-cursor', '');
      btn.setAttribute('aria-selected', String(k === activeTab));
      btn.addEventListener('click', () => {
        activeTab = k;
        Array.from(tabsWrap.children).forEach((c) => {
          c.classList.remove('active');
          c.setAttribute('aria-selected', 'false');
        });
        btn.classList.add('active');
        btn.setAttribute('aria-selected', 'true');
        renderCode();
      });
      tabsWrap.appendChild(btn);
    });
  }
  renderCode();

  const wireCopy = (btn: HTMLElement | null, getText: () => string, label: string) => {
    if (!btn) return;
    const isScript = label.includes('Script');
    let timer: number | undefined;
    const setIdle = () => {
      btn.textContent = ` ${label}`;
      btn.prepend(createElement(isScript ? Terminal : Copy, { size: 12 }));
    };
    setIdle();
    btn.addEventListener('click', () => {
      void copyTextSafely(getText()).then((copied) => {
        if (!copied) return;
        if (timer !== undefined) window.clearTimeout(timer);
        btn.textContent = '';
        btn.append(createElement(Check, { size: 12 }), document.createTextNode(' Copied'));
        timer = window.setTimeout(() => {
          setIdle();
          timer = undefined;
        }, 1600);
      });
    });
  };
  wireCopy(document.getElementById('copy-code-btn'), () => QUICKSTART_TABS[activeTab].code, 'Copy Script');
  wireCopy(
    document.getElementById('copy-sha-btn'),
    () => document.getElementById('dl-sha')?.textContent ?? DEFAULT_RELEASE.sha256,
    'Copy SHA',
  );

  // Keyboard shortcuts across Lightbox & 3D Lab
  window.addEventListener('keydown', (e) => {
    if (lightbox?.classList.contains('open')) {
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowLeft') showLightboxAt(lightboxIndex - 1);
      else if (e.key === 'ArrowRight') showLightboxAt(lightboxIndex + 1);
      return;
    }

    if (inspectMode) {
      if (e.key === 'Escape') setInspectMode(false);
      else if (e.key === 'e' || e.key === 'E') syncExplode(!exploded);
      else if (e.key === 'r' || e.key === 'R') resetAllCamera();
      else if (e.key === 'o' || e.key === 'O') orbBtn?.click();
      else if (e.key === '+' || e.key === '=') world?.zoomBy(-0.95);
      else if (e.key === '-' || e.key === '_') world?.zoomBy(0.95);
      else {
        const digit = Number(e.key);
        if (digit >= 1 && digit <= subsystemOrder.length) {
          selectSubsystem(subsystemOrder[digit - 1]!, true);
        }
      }
      return;
    }

    if (e.key === 'Escape') closeMobileDrawer();
  });

  // =========================================================
  // Scroll Conductor, Chapter Rail, Nav State & Reveal Observer
  // =========================================================
  const actRail = document.getElementById('act-rail');
  const actButtons: HTMLButtonElement[] = [];
  if (actRail) {
    ACT_CHAPTERS.forEach((act, idx) => {
      const btn = el('button', idx === 0 ? 'active' : '');
      btn.type = 'button';
      btn.setAttribute('data-cursor', '');
      btn.setAttribute('aria-label', `Jump to ${act.label}`);
      btn.appendChild(el('i'));
      btn.addEventListener('click', () => {
        document.querySelector(`[data-act="${idx}"]`)?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
      });
      actRail.appendChild(btn);
      actButtons.push(btn);
    });
  }

  const navLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('#nav-links a.nav-link'));
  const sectionEls = Array.from(document.querySelectorAll<HTMLElement>('section[data-act]'));
  const scrollProgressBar = document.getElementById('scroll-progress');
  const heroChips = Array.from(document.querySelectorAll<HTMLButtonElement>('#hero-chips .chip'));

  const markRevealReady = () => {
    document.querySelectorAll<HTMLElement>('[data-rv], .word-reveal').forEach((node) => {
      const rect = node.getBoundingClientRect();
      if (rect.top < window.innerHeight * 1.15 || reducedMotion || shotIndex !== null) {
        node.classList.add('rv-in');
      }
    });
  };

  if ('IntersectionObserver' in window && !reducedMotion && shotIndex === null) {
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            (entry.target as HTMLElement).classList.add('rv-in');
            io.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.08, rootMargin: '0px 0px -4% 0px' },
    );
    document.querySelectorAll('[data-rv], .word-reveal').forEach((n) => io.observe(n));
  }

  const handleScroll = () => {
    if (navEl?.classList.contains('menu-open')) closeMobileDrawer();
    navEl?.classList.toggle('stuck', window.scrollY > 36);

    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const progress = Math.min(1, Math.max(0, window.scrollY / maxScroll));
    if (scrollProgressBar) {
      scrollProgressBar.style.transform = `scaleX(${progress.toFixed(4)})`;
    }

    let currentAct = 0;
    const probeY = window.innerHeight * 0.38;
    const tops = sectionEls.map((s) => s.getBoundingClientRect().top);
    for (let i = 0; i < tops.length; i += 1) {
      if (tops[i]! <= probeY) currentAct = i;
    }

    let actFloat = currentAct;
    if (currentAct < tops.length - 1) {
      const span = Math.max(1, tops[currentAct + 1]! - tops[currentAct]!);
      const frac = Math.min(1, Math.max(0, (probeY - tops[currentAct]!) / span));
      actFloat = currentAct + frac;
    }

    actButtons.forEach((b, i) => b.classList.toggle('active', i === currentAct));
    heroChips.forEach((c, i) => c.classList.toggle('on', i === Math.min(3, currentAct)));
    const activeId = sectionEls[currentAct]?.id;
    navLinks.forEach((link) => {
      const target = link.getAttribute('href')?.slice(1);
      link.classList.toggle('active', Boolean(activeId && target === activeId));
    });

    world?.setScrollState(progress, actFloat);
    markRevealReady();
  };

  window.addEventListener('scroll', handleScroll, { passive: true });
  window.addEventListener('hashchange', () => window.setTimeout(handleScroll, 20));
  navLinks.forEach((link) => {
    link.addEventListener('click', () => {
      window.setTimeout(handleScroll, 40);
      window.setTimeout(markRevealReady, 180);
    });
  });

  let lastObservedScrollY = window.scrollY;
  window.setInterval(() => {
    if (Math.abs(window.scrollY - lastObservedScrollY) > 2) {
      lastObservedScrollY = window.scrollY;
      handleScroll();
    }
  }, 90);

  window.addEventListener('resize', () => {
    syncViewportWidthVar();
    navEl?.classList.remove('drawer-ready');
    if (window.innerWidth > 860) closeMobileDrawer();
    if (inspectMode) {
      setInspectCardCollapsed(window.innerWidth <= 768 || window.innerHeight <= 600);
    }
    handleScroll();
  });

  if (shotIndex !== null) {
    const targetSec = sectionEls[shotIndex];
    if (targetSec) {
      targetSec.scrollIntoView({ behavior: 'auto' });
    }
    document.querySelectorAll('[data-rv], .word-reveal').forEach((n) => n.classList.add('rv-in'));
    handleScroll();
    world?.forceFrameSync();
  } else {
    handleScroll();
    window.setTimeout(markRevealReady, 80);
  }

  void hydrateLatestRelease();
}

const RELEASE_CACHE_KEY = 'zor.site.release.v1';

function applyReleaseToDom(info: ReleaseInfo): void {
  const setText = (id: string, val: string) => {
    const node = document.getElementById(id);
    if (node) node.textContent = val;
  };
  const setHref = (id: string, href: string) => {
    const node = document.getElementById(id) as HTMLAnchorElement | null;
    if (node) node.href = href;
  };

  setText('hero-eyebrow-ver', info.version);
  setText('hero-version', info.version);
  setText('hero-size', info.sizeLabel);
  setText('dl-version', info.version);
  setText('dl-size', info.sizeLabel);
  setText('dl-notes-ver', info.version);
  setText('dl-sha', info.sha256);
  setHref('nav-download', info.downloadUrl);
  setHref('hero-download', info.downloadUrl);
  setHref('dl-primary', info.downloadUrl);
  setHref('dl-notes', info.releaseUrl);
  setHref('foot-dl-link', info.downloadUrl);
  const navDlSpan = document.querySelector('#nav-download span');
  if (navDlSpan) navDlSpan.textContent = `Download ${info.version}`;
  const footDl = document.getElementById('foot-dl-link');
  if (footDl) footDl.textContent = `Portable ZIP (${info.version})`;
}

async function hydrateLatestRelease(): Promise<void> {
  try {
    const cachedRaw = sessionStorage.getItem(RELEASE_CACHE_KEY);
    if (cachedRaw) {
      const parsed = JSON.parse(cachedRaw) as { ts?: number; info?: ReleaseInfo };
      if (parsed.ts && Date.now() - parsed.ts < 15 * 60 * 1000 && parsed.info?.downloadUrl) {
        applyReleaseToDom(parsed.info);
        return;
      }
    }
  } catch {
    // Ignore storage unavailability
  }

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch('https://api.github.com/repos/Udaykiranjammula-alpha/ZOR-SENTINEL/releases/latest', {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    });
    if (!res.ok) return;
    const data = (await res.json()) as {
      tag_name?: string;
      html_url?: string;
      assets?: Array<{ name?: string; size?: number; browser_download_url?: string; digest?: string }>;
    };
    const zipAsset = data.assets?.find((a) => a.name?.endsWith('.zip')) ?? data.assets?.[0];
    if (!data.tag_name || !zipAsset?.browser_download_url) return;

    const info: ReleaseInfo = {
      version: data.tag_name,
      sizeLabel: zipAsset.size ? `${(zipAsset.size / (1024 * 1024)).toFixed(1)} MB` : DEFAULT_RELEASE.sizeLabel,
      sha256: zipAsset.digest?.replace(/^sha256:/, '') || DEFAULT_RELEASE.sha256,
      downloadUrl: zipAsset.browser_download_url,
      releaseUrl: data.html_url ?? DEFAULT_RELEASE.releaseUrl,
    };
    applyReleaseToDom(info);
    try {
      sessionStorage.setItem(RELEASE_CACHE_KEY, JSON.stringify({ ts: Date.now(), info }));
    } catch {
      // Ignore storage quota errors
    }
  } catch {
    // Keep pre-populated v1.1.1 metadata offline or under API rate limits.
  } finally {
    window.clearTimeout(timeoutId);
  }
}

buildApp();
