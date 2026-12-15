import './styles/main.css';
import {
  Box,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  HardDrive,
  Layers,
  Maximize2,
  Menu,
  Minimize2,
  Monitor,
  Network,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Terminal,
  Thermometer,
  X,
  ZoomIn,
  ZoomOut,
  createElement,
} from 'lucide';
import {
  APP_SCREENS,
  BENCHMARK_METRICS,
  CORE_FEATURES,
  DEFAULT_RELEASE,
  QUICKSTART_TABS,
  REPO_URL,
  SCREENSHOTS,
  SECURITY_PILLARS,
  SUBSYSTEM_SPECS,
  type FeatureSpec,
  type ReleaseInfo,
  type ScreenGroup,
  type SentinelMode,
  type SubsystemId,
} from './data/content';
import { mountTelemetrySimulator } from './components/telemetrySim';
import { SentinelWorld, type HotspotProjection, type QualityTier } from './three/SentinelWorld';

const MODE_LABELS: Record<SentinelMode, { label: string; status: string }> = {
  overview: { label: 'Overview', status: 'Telemetry Core · 1s WebSocket Stream' },
  compute: { label: 'CPU / GPU', status: 'Compute Layer · PDH + DXGI + NVML' },
  thermal: { label: 'Thermals', status: 'Thermal Layer · LHM v0.9.6 + ACPI' },
  storage: { label: 'Storage', status: 'Storage Layer · IOCTL Prop 51 + SMART' },
  security: { label: 'Shield', status: 'Boundary · 127.0.0.1 + Argon2id + Tailscale' },
};

const ACTS: Array<{ id: string; code: string; label: string }> = [
  { id: 'top', code: '01', label: 'Core' },
  { id: 'architecture', code: '02', label: 'Engine' },
  { id: 'telemetry', code: '03', label: 'Bench' },
  { id: 'gallery', code: '04', label: 'Screens' },
  { id: 'security', code: '05', label: 'Shield' },
  { id: 'download', code: '06', label: 'Vault' },
];

function renderIconSvg(name: FeatureSpec['icon']): SVGElement {
  const iconMap = {
    cpu: Cpu,
    gpu: Monitor,
    thermals: Thermometer,
    storage: HardDrive,
    network: Network,
    shield: ShieldCheck,
  };
  return createElement(iconMap[name], { size: 17, 'stroke-width': 1.8 });
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

async function copyTextSafely(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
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

function buildApp(): void {
  const root = document.getElementById('app');
  if (!root) return;

  root.innerHTML = `
    <div id="world-host" class="world-host"></div>
    <div id="hotspot-layer" class="hotspot-layer" aria-hidden="false"></div>

    <div id="inspect-hud" class="inspect-hud" aria-label="Full-screen 3D hardware inspector">
      <div class="inspect-topbar">
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
          <span class="pill tnum"><span class="live-dot"></span>3D Hardware Lab · 360° Inspect</span>
          <span class="pill tnum" id="inspect-mode-pill">${MODE_LABELS.overview.status}</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;align-items:center;gap:8px;">
          <button type="button" class="btn btn-sm" id="inspect-explode-btn">Explode Layers</button>
          <button type="button" class="btn btn-sm" id="inspect-quality-btn">Quality: Auto</button>
          <button type="button" class="btn btn-sm" id="inspect-reset-btn">Reset Camera</button>
          <button type="button" class="btn btn-sm btn-primary" id="inspect-exit-btn">Exit 3D Lab</button>
        </div>
      </div>

      <div class="inspect-bottom">
        <div class="inspect-card" id="inspect-sub-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
            <span class="section-kicker" id="inspect-sub-code" style="margin:0;">INTERACTIVE RIG</span>
            <div style="display:inline-flex;align-items:center;gap:6px;">
              <span class="pill tnum" id="inspect-sub-latency">Click any 3D pin</span>
              <button type="button" class="stage-icon-btn" id="inspect-card-toggle" aria-expanded="true">Minimize</button>
            </div>
          </div>
          <h3 id="inspect-sub-title">ZOR Sentinel Hardware Architecture</h3>
          <div id="inspect-card-body">
            <p id="inspect-sub-desc">
              Drag anywhere to orbit 360°, scroll or pinch to zoom, or tap any subsystem pin to focus its Win32/PDH/IOCTL telemetry collector.
            </p>
            <div class="api-chips" id="inspect-sub-apis"></div>
          </div>
          <div style="display:flex;flex-wrap:wrap;gap:6px;" id="inspect-sub-nav"></div>
        </div>

        <div style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;">
          <div class="mode-bar" role="group" aria-label="3D inspector modes" id="inspect-mode-bar"></div>
          <div style="display:flex;gap:6px;">
            <button type="button" class="btn btn-sm" id="inspect-zoom-out" aria-label="Zoom out"></button>
            <button type="button" class="btn btn-sm" id="inspect-zoom-in" aria-label="Zoom in"></button>
          </div>
        </div>
      </div>
    </div>

    <nav class="act-rail" aria-label="Scroll acts" id="act-rail"></nav>

    <div class="site-layer">
      <header class="shell-nav">
        <div class="container nav-inner">
          <a href="#top" class="brand">
            <span class="brand-mark" id="nav-logo"></span>
            <span>ZOR Sentinel</span>
          </a>

          <nav class="nav-links" aria-label="Site sections">
            <a href="#architecture">Engine</a>
            <a href="#telemetry">Benchmarks</a>
            <a href="#gallery">15 Screens</a>
            <a href="#security">Security</a>
            <a href="#download">Download</a>
          </nav>

          <div class="nav-actions">
            <button type="button" class="btn btn-sm btn-lab hide-xs" id="nav-lab-btn">3D Lab</button>
            <a class="btn btn-sm hide-xs" href="${REPO_URL}" target="_blank" rel="noopener noreferrer" id="nav-github">GitHub</a>
            <a class="btn btn-sm btn-primary" href="${DEFAULT_RELEASE.downloadUrl}" id="nav-download">Download ${DEFAULT_RELEASE.version}</a>
            <button type="button" class="menu-toggle" id="mobile-menu-btn" aria-expanded="false" aria-controls="mobile-drawer" aria-label="Toggle navigation menu"></button>
          </div>
        </div>

        <div class="mobile-drawer" id="mobile-drawer" aria-hidden="true">
          <div class="mobile-drawer-links">
            <a href="#top"><span>01 · 3D Hardware Showcase</span><span class="tnum">Core</span></a>
            <a href="#architecture"><span>02 · Kernel Engine</span><span class="tnum">6 Collectors</span></a>
            <a href="#telemetry"><span>03 · Live Simulator & Benchmarks</span><span class="tnum">0.468% CPU</span></a>
            <a href="#gallery"><span>04 · 15 Native Screens</span><span class="tnum">Captures</span></a>
            <a href="#security"><span>05 · Security & Portability</span><span class="tnum">127.0.0.1</span></a>
            <a href="#download"><span>06 · Portable ZIP & Quickstart</span><span class="tnum">${DEFAULT_RELEASE.version}</span></a>
          </div>
          <div class="mobile-drawer-actions">
            <button type="button" class="btn btn-lab" id="drawer-lab-btn">Enter 3D Lab</button>
            <a class="btn" href="${REPO_URL}" target="_blank" rel="noopener noreferrer">View GitHub</a>
          </div>
        </div>
      </header>

      <main id="top">
        <section class="hero" data-act="0">
          <div class="container hero-grid">
            <div class="hero-copy-panel">
              <div class="eyebrow">
                <span class="eyebrow-dot" aria-hidden="true"></span>
                <span>Windows 10 / 11 x64 · Open Source MIT · Zero AI Bloat</span>
              </div>
              <h1 class="hero-title">
                Precision hardware telemetry, <span class="hero-title-accent">rendered in full 3D.</span>
              </h1>
              <p class="hero-sub">
                Inspect live CPU boost clocks, hybrid Intel/AMD/NVIDIA VRAM, NVMe IOCTL temperatures, native Wi-Fi link stats,
                dual-battery health, and safe process control from one local-first Windows utility—explored here through an interactive full-viewport Three.js hardware core.
              </p>
              <div class="hero-cta-row">
                <a class="btn btn-accent" href="${DEFAULT_RELEASE.downloadUrl}" id="hero-download">
                  <span>Download <span id="hero-version">${DEFAULT_RELEASE.version}</span> (<span id="hero-size">${DEFAULT_RELEASE.sizeLabel}</span>)</span>
                </a>
                <button type="button" class="btn btn-lab" id="hero-lab-btn">
                  <span>3D Lab</span>
                </button>
                <a class="btn" href="#gallery">15 Screens</a>
              </div>
              <div class="hero-meta">
                <div class="hero-stat">
                  <strong class="tnum">0.468%</strong>
                  <span>Measured idle backend CPU</span>
                </div>
                <div class="hero-stat">
                  <strong class="tnum">~34.8 ms</strong>
                  <span>Full 1s telemetry tick</span>
                </div>
                <div class="hero-stat">
                  <strong class="tnum">127.0.0.1</strong>
                  <span>Zero-cloud + Tailscale ready</span>
                </div>
              </div>
            </div>

            <div class="stage-frame" id="hero-stage" aria-label="Interactive Three.js 3D hardware rig viewport">
              <div class="stage-top-bar">
                <span class="pill tnum" id="stage-status">${MODE_LABELS.overview.status}</span>
                <div class="stage-top-actions">
                  <button type="button" class="stage-icon-btn" id="stage-explode-btn" title="Separate 3D hardware layers"></button>
                  <button type="button" class="stage-icon-btn" id="stage-zoom-out" aria-label="Zoom out 3D rig"></button>
                  <button type="button" class="stage-icon-btn" id="stage-zoom-in" aria-label="Zoom in 3D rig"></button>
                  <button type="button" class="stage-icon-btn" id="stage-reset-btn" aria-label="Reset 3D camera"></button>
                  <button type="button" class="stage-icon-btn" id="stage-expand-btn" aria-label="Expand full-screen 3D Lab"></button>
                </div>
              </div>

              <div class="stage-subcard" id="stage-subcard">
                <div class="stage-subcard-head">
                  <strong id="stage-subcard-title">Subsystem</strong>
                  <button type="button" class="stage-icon-btn" id="stage-subcard-close" style="height:22px;padding:0 6px;" aria-label="Close subsystem note"></button>
                </div>
                <p id="stage-subcard-body"></p>
              </div>

              <div class="stage-bottom-hud">
                <div class="mode-bar" role="group" aria-label="3D hardware inspection modes" id="mode-buttons"></div>
                <span class="pill" style="font-size:10.5px;">Drag / Pinch · Tap pins</span>
              </div>
            </div>
          </div>
        </section>

        <section class="band" id="architecture" data-act="1">
          <div class="container">
            <div class="section-head">
              <div>
                <span class="section-kicker">02 · KERNEL-LEVEL ENGINE</span>
                <h2 class="section-title">Engineered from Windows kernel APIs up</h2>
                <p class="section-desc">
                  Click any subsystem below to inspect its exact Win32, PDH, DXGI, NVML, IOCTL, or LibreHardwareMonitor architecture and focus the live 3D hardware model.
                </p>
              </div>
              <button type="button" class="btn btn-sm btn-lab" id="arch-explode-btn">Toggle 3D Layer Cutaway</button>
            </div>

            <div class="bento-grid" id="features-grid"></div>

            <div class="arch-inspector" id="arch-inspector">
              <div style="max-width:740px;">
                <span class="section-kicker" id="arch-code">${SUBSYSTEM_SPECS.cpu.code}</span>
                <h3 style="margin:0 0 6px;font-size:17px;" id="arch-title">${SUBSYSTEM_SPECS.cpu.title}</h3>
                <p style="margin:0 0 10px;font-size:13px;color:var(--ink-muted);" id="arch-summary">${SUBSYSTEM_SPECS.cpu.summary}</p>
                <div class="api-chips" id="arch-apis"></div>
                <p style="margin:0;font-size:12px;color:#86efac;" id="arch-verified"></p>
              </div>
              <div style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;">
                <span class="pill tnum" id="arch-latency">${SUBSYSTEM_SPECS.cpu.latency}</span>
                <button type="button" class="btn btn-sm btn-lab" id="arch-focus-3d">Focus in 3D Lab</button>
              </div>
            </div>
          </div>
        </section>

        <section class="band" id="telemetry" data-act="2">
          <div class="container">
            <div class="section-head">
              <div>
                <span class="section-kicker">03 · VERIFIED TELEMETRY & BENCHMARKS</span>
                <h2 class="section-title">Sub-1% overhead, measured on real hardware</h2>
                <p class="section-desc">
                  Switch workload profiles below to drive both the simulated 16-thread telemetry console and the live 3D hardware rig's silicon dies, heatpipes, and axial cooling fan.
                </p>
              </div>
            </div>

            <div class="telemetry-split">
              <div class="glass-panel" id="telemetry-sim-host"></div>

              <div class="glass-panel" style="display:flex;flex-direction:column;justify-content:space-between;gap:14px;">
                <div>
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:12px;">
                    <h3 style="margin:0;font-size:16px;font-weight:640;">Production Benchmarks</h3>
                    <span class="pill tnum">16/16 Live Checks Passed</span>
                  </div>
                  <div class="bench-grid" id="bench-grid"></div>
                </div>
                <div style="padding:12px 14px;border-radius:11px;border:1px solid var(--border);background:rgba(0,0,0,0.28);font-size:12px;color:var(--ink-muted);">
                  Verified on <strong style="color:var(--ink);">ASUS TUF A15 (Ryzen 7 7435HS · RTX 3050 · Micron NVMe · Windows 11 26300)</strong> against
                  <code>nvidia-smi</code>, <code>powercfg /batteryreport</code>, PDH counters, and unbuffered Win32 I/O.
                </div>
              </div>
            </div>
          </div>
        </section>

        <section class="band" id="gallery" data-act="3">
          <div class="container">
            <div class="section-head">
              <div>
                <span class="section-kicker">04 · 15 NATIVE SCREENS</span>
                <h2 class="section-title">Real Windows 11 captures in Light and Dark</h2>
                <p class="section-desc">
                  Captured straight from ZOR Sentinel running on Windows 11. Click any screen capture to open full-resolution inspection, or browse all 15 routes below.
                </p>
              </div>
            </div>

            <div class="gallery-grid" id="gallery-grid"></div>

            <div class="explorer-box">
              <div class="explorer-head">
                <div>
                  <strong style="font-size:14px;">Interactive 15-Screen Directory</strong>
                  <span style="display:block;font-size:12px;color:var(--ink-muted);">Filter by navigation group and click any screen to inspect its collectors</span>
                </div>
                <div class="tab-bar" role="tablist" aria-label="Filter application screens" id="screen-group-tabs" style="margin:0;"></div>
              </div>
              <div class="screens-cloud" id="screens-cloud" aria-label="Application screens"></div>
              <div class="screen-detail-bar" id="screen-detail-bar">
                <div>
                  <strong id="screen-detail-name">Overview</strong>
                  <span class="pill tnum" id="screen-detail-route" style="margin-left:8px;">#/</span>
                  <div style="margin-top:4px;color:var(--ink-muted);" id="screen-detail-scope"></div>
                </div>
                <code style="font-size:11.5px;color:#7dd3fc;" id="screen-detail-apis"></code>
              </div>
            </div>
          </div>
        </section>

        <section class="band" id="security" data-act="4">
          <div class="container">
            <div class="section-head">
              <div>
                <span class="section-kicker">05 · ZERO-CLOUD SECURITY & PORTABILITY</span>
                <h2 class="section-title">Local-first defense with honest hardware boundaries</h2>
                <p class="section-desc">
                  No LLMs, no external telemetry beacons, no silent assumptions. Unsupported or HVCI/Ring0-gated sensors report <code>null</code> (<code>—</code>) transparently.
                </p>
              </div>
            </div>

            <div class="security-grid" id="security-grid"></div>

            <div class="honest-banner">
              <strong>Honest Ring0 & SMART Caveat:</strong> Non-elevated or Windows 11 Memory Integrity (HVCI)-enabled sessions keep GPU (NVML/DXGI/PDH),
              NVMe IOCTL Prop 51, ACPI ThermalZone, Memory, WLAN, and Battery IOCTL sensors fully active, while marking Ring0 CPU package sensors as
              <code>status: "unavailable"</code> (<code>—</code>) instead of fabricating numbers.
            </div>
          </div>
        </section>

        <section class="band" id="download" data-act="5">
          <div class="container">
            <div class="section-head">
              <div>
                <span class="section-kicker">06 · RELEASE VAULT</span>
                <h2 class="section-title">Download & run on any Windows 10/11 laptop</h2>
                <p class="section-desc">
                  Self-contained portable Windows x64 bundle (embedded Python 3.12.5 + pre-built UI + ZorTray.exe) or clone and build directly from source.
                </p>
              </div>
            </div>

            <div class="download-box">
              <div>
                <h3 style="margin:0 0 8px;font-size:20px;">ZOR Sentinel <span id="dl-version">${DEFAULT_RELEASE.version}</span></h3>
                <p style="margin:0 0 18px;font-size:13px;color:var(--ink-muted);">
                  Supports Intel Core / Ultra, AMD Ryzen, NVIDIA GeForce RTX, AMD Radeon, single/dual batteries, NVMe/SATA drives, spaces in folder paths, and standard or elevated sessions.
                </p>
                <div class="hero-cta-row">
                  <a class="btn btn-primary" href="${DEFAULT_RELEASE.downloadUrl}" id="dl-primary">
                    <span>Download Portable ZIP (<span id="dl-size">${DEFAULT_RELEASE.sizeLabel}</span>)</span>
                  </a>
                  <a class="btn" href="${DEFAULT_RELEASE.releaseUrl}" target="_blank" rel="noopener noreferrer" id="dl-notes">
                    Release Notes
                  </a>
                </div>
                <div class="sha-row">
                  <span>SHA-256:</span>
                  <code id="dl-sha">${DEFAULT_RELEASE.sha256}</code>
                  <button type="button" class="btn btn-sm" style="margin-left:auto;" id="copy-sha-btn">
                    Copy SHA
                  </button>
                </div>
              </div>

              <div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                  <div class="tab-bar" role="tablist" aria-label="Launch instructions" id="quickstart-tabs"></div>
                  <button type="button" class="btn btn-sm" style="margin-bottom:12px;" id="copy-code-btn">
                    Copy Script
                  </button>
                </div>
                <pre class="code-panel"><code id="quickstart-code"></code></pre>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer>
        <div class="container footer-row">
          <span>ZOR Sentinel · MIT License · Zero LLMs, zero telemetry tracking</span>
          <div class="footer-links">
            <a href="${REPO_URL}" target="_blank" rel="noopener noreferrer">Source Code</a>
            <a href="${REPO_URL}/releases" target="_blank" rel="noopener noreferrer">Releases</a>
            <a href="${REPO_URL}/blob/main/docs/SECURITY.md" target="_blank" rel="noopener noreferrer">Security Architecture</a>
            <a href="${REPO_URL}/blob/main/docs/BENCHMARKS.md" target="_blank" rel="noopener noreferrer">Benchmarks</a>
            <a href="${REPO_URL}/blob/main/docs/PACKAGING.md" target="_blank" rel="noopener noreferrer">Packaging Guide</a>
            <a href="${REPO_URL}/actions" target="_blank" rel="noopener noreferrer">GitHub Actions CI</a>
          </div>
        </div>
      </footer>
    </div>

    <div class="lightbox" id="lightbox" role="dialog" aria-modal="true" aria-label="Screenshot preview">
      <div class="lightbox-inner">
        <div class="lightbox-bar">
          <strong id="lightbox-title">Preview</strong>
          <div class="lightbox-controls">
            <button type="button" class="btn btn-sm" id="lightbox-prev" aria-label="Previous screenshot"></button>
            <button type="button" class="btn btn-sm" id="lightbox-next" aria-label="Next screenshot"></button>
            <button type="button" class="btn btn-sm" id="lightbox-close" aria-label="Close preview"></button>
          </div>
        </div>
        <img id="lightbox-img" alt="ZOR Sentinel screenshot preview" />
      </div>
    </div>
  `;

  // Inject crisp Lucide icons
  document.getElementById('nav-logo')?.appendChild(createElement(ShieldCheck, { size: 17, 'stroke-width': 2.1 }));
  document.getElementById('hero-download')?.prepend(createElement(Download, { size: 15 }));
  document.getElementById('hero-lab-btn')?.prepend(createElement(Box, { size: 15 }));
  document.getElementById('nav-lab-btn')?.prepend(createElement(Box, { size: 13 }));
  document.getElementById('dl-primary')?.prepend(createElement(Download, { size: 15 }));
  document.getElementById('nav-github')?.appendChild(createElement(ExternalLink, { size: 13 }));
  document.getElementById('mobile-menu-btn')?.appendChild(createElement(Menu, { size: 17 }));

  const stageExplodeBtn = document.getElementById('stage-explode-btn');
  stageExplodeBtn?.append(createElement(Layers, { size: 13 }), document.createTextNode(' Explode'));
  document.getElementById('stage-zoom-out')?.appendChild(createElement(ZoomOut, { size: 13 }));
  document.getElementById('stage-zoom-in')?.appendChild(createElement(ZoomIn, { size: 13 }));
  document.getElementById('stage-reset-btn')?.appendChild(createElement(RotateCcw, { size: 13 }));
  document.getElementById('stage-expand-btn')?.appendChild(createElement(Maximize2, { size: 13 }));
  document.getElementById('stage-subcard-close')?.appendChild(createElement(X, { size: 12 }));

  document.getElementById('inspect-zoom-out')?.appendChild(createElement(ZoomOut, { size: 15 }));
  document.getElementById('inspect-zoom-in')?.appendChild(createElement(ZoomIn, { size: 15 }));
  document.getElementById('inspect-exit-btn')?.prepend(createElement(Minimize2, { size: 13 }));

  document.getElementById('lightbox-prev')?.appendChild(createElement(ChevronLeft, { size: 14 }));
  document.getElementById('lightbox-next')?.appendChild(createElement(ChevronRight, { size: 14 }));
  document.getElementById('lightbox-close')?.appendChild(createElement(X, { size: 14 }));

  // =========================================================
  // State & Subsystem Pin Management
  // =========================================================
  const worldHost = document.getElementById('world-host');
  const hotspotLayer = document.getElementById('hotspot-layer');
  const heroStage = document.getElementById('hero-stage');
  const stageStatus = document.getElementById('stage-status');
  const inspectModePill = document.getElementById('inspect-mode-pill');
  const stageSubcard = document.getElementById('stage-subcard');
  const stageSubcardTitle = document.getElementById('stage-subcard-title');
  const stageSubcardBody = document.getElementById('stage-subcard-body');

  let currentMode: SentinelMode = 'overview';
  let exploded = false;
  let inspectMode = false;
  let activeSubsystem: SubsystemId | null = null;
  let world: SentinelWorld | null = null;

  const pinElements = new Map<SubsystemId, HTMLButtonElement>();
  const subsystemOrder: SubsystemId[] = ['cpu', 'gpu', 'nvme', 'thermals', 'network', 'shield'];

  if (hotspotLayer) {
    subsystemOrder.forEach((id) => {
      const spec = SUBSYSTEM_SPECS[id];
      const pin = el('button', 'hotspot-pin');
      pin.type = 'button';
      pin.style.setProperty('--pin-color', spec.accentHex);
      const dot = el('i');
      const label = el('span', undefined, id.toUpperCase());
      pin.append(dot, label);
      pin.addEventListener('pointerenter', () => world?.setHoverPaused(true, true));
      pin.addEventListener('pointerleave', () => world?.setHoverPaused(false));
      pin.addEventListener('click', (e) => {
        e.stopPropagation();
        selectSubsystem(id, true);
      });
      hotspotLayer.appendChild(pin);
      pinElements.set(id, pin);
    });
  }

  const updatePinPositions = (points: HotspotProjection[]) => {
    const heroRect = !inspectMode && heroStage ? heroStage.getBoundingClientRect() : null;
    const heroVisible = Boolean(heroRect && window.scrollY < 340 && heroRect.bottom > 80);
    const subcardRect =
      !inspectMode && stageSubcard?.classList.contains('open') ? stageSubcard.getBoundingClientRect() : null;
    const inspectCardRect = inspectMode
      ? document.getElementById('inspect-sub-card')?.getBoundingClientRect() ?? null
      : null;

    const overlapsRect = (x: number, y: number, r: DOMRect | null) =>
      Boolean(r && x >= r.left - 24 && x <= r.right + 24 && y >= r.top - 16 && y <= r.bottom + 16);

    points.forEach((pt) => {
      const pin = pinElements.get(pt.id);
      if (!pin) return;

      let show = pt.visible;
      if (inspectMode) {
        show =
          show &&
          pt.x > 36 &&
          pt.x < window.innerWidth - 60 &&
          pt.y > 76 &&
          pt.y < window.innerHeight - 130 &&
          !overlapsRect(pt.x, pt.y, inspectCardRect);
      } else if (heroVisible && heroRect) {
        show =
          show &&
          pt.x > heroRect.left + 26 &&
          pt.x < heroRect.right - 45 &&
          pt.y > Math.max(74, heroRect.top + 52) &&
          pt.y < heroRect.bottom - 62 &&
          !overlapsRect(pt.x, pt.y, subcardRect);
      } else {
        show = false;
      }

      if (!show) {
        pin.style.opacity = '0';
        pin.style.pointerEvents = 'none';
        pin.style.transform = 'translate3d(-999px, -999px, 0)';
      } else {
        pin.style.opacity = '1';
        pin.style.pointerEvents = 'auto';
        const rx = Math.round(pt.x);
        const ry = Math.round(pt.y);
        const nextTransform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%)`;
        if (pin.style.transform !== nextTransform) {
          pin.style.transform = nextTransform;
        }
        pin.classList.toggle('active', pt.id === activeSubsystem);
      }
    });
  };

  // Mount Full-Viewport Three.js World with Safe Fallback
  if (worldHost) {
    try {
      world = new SentinelWorld(worldHost, {
        onSelectSubsystem: (id) => selectSubsystem(id, false),
        onHotspotsProjected: updatePinPositions,
        onContextLost: () => {
          worldHost.className = 'world-fallback';
          if (stageStatus) stageStatus.textContent = '2D Architectural Fallback (WebGL Lost)';
        },
      });
      world.attachStageElement(heroStage);
    } catch {
      worldHost.className = 'world-fallback';
      if (stageStatus) stageStatus.textContent = 'Architectural View (WebGL Unavailable)';
    }
  }

  // Sync Mode Buttons (both Hero & Full-Screen 3D Lab)
  const heroModeBar = document.getElementById('mode-buttons');
  const inspectModeBar = document.getElementById('inspect-mode-bar');
  const modeButtonsMap = new Map<SentinelMode, HTMLButtonElement[]>();

  const applyMode = (mode: SentinelMode, driveWorld = true) => {
    currentMode = mode;
    modeButtonsMap.forEach((btns, key) => {
      btns.forEach((b) => b.classList.toggle('active', key === mode));
    });
    if (stageStatus) stageStatus.textContent = MODE_LABELS[mode].status;
    if (inspectModePill) inspectModePill.textContent = MODE_LABELS[mode].status;
    if (driveWorld) world?.setMode(mode);
  };

  (Object.keys(MODE_LABELS) as SentinelMode[]).forEach((modeKey) => {
    const list: HTMLButtonElement[] = [];
    [heroModeBar, inspectModeBar].forEach((bar) => {
      if (!bar) return;
      const btn = el('button', `mode-btn${modeKey === currentMode ? ' active' : ''}`, MODE_LABELS[modeKey].label);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        activeSubsystem = null;
        stageSubcard?.classList.remove('open');
        applyMode(modeKey);
      });
      bar.appendChild(btn);
      list.push(btn);
    });
    modeButtonsMap.set(modeKey, list);
  });

  // Exploded View Toggle Sync
  const inspectExplodeBtn = document.getElementById('inspect-explode-btn');
  const archExplodeBtn = document.getElementById('arch-explode-btn');
  const syncExplode = (next: boolean) => {
    exploded = next;
    world?.setExploded(exploded);
    stageExplodeBtn?.classList.toggle('active', exploded);
    inspectExplodeBtn?.classList.toggle('active', exploded);
    if (inspectExplodeBtn) inspectExplodeBtn.textContent = exploded ? 'Assemble Rig' : 'Explode Layers';
    if (archExplodeBtn) archExplodeBtn.textContent = exploded ? 'Collapse 3D Layers' : 'Toggle 3D Layer Cutaway';
  };
  stageExplodeBtn?.addEventListener('click', () => syncExplode(!exploded));
  inspectExplodeBtn?.addEventListener('click', () => syncExplode(!exploded));
  archExplodeBtn?.addEventListener('click', () => syncExplode(!exploded));

  // Subsystem Selection & Inspector Updates
  const archInspectorApis = document.getElementById('arch-apis');
  const inspectApis = document.getElementById('inspect-sub-apis');
  const inspectNav = document.getElementById('inspect-sub-nav');
  const featureCards = new Map<SubsystemId, HTMLElement>();

  const renderApiChips = (target: HTMLElement | null, apis: string[]) => {
    if (!target) return;
    target.innerHTML = '';
    apis.forEach((a) => target.appendChild(el('span', 'api-chip', a)));
  };

  const selectSubsystem = (id: SubsystemId | null, focusWorld = true) => {
    activeSubsystem = id;
    featureCards.forEach((card, key) => card.classList.toggle('active', key === id));

    if (!id) {
      stageSubcard?.classList.remove('open');
      if (focusWorld) world?.focusSubsystem(null);
      return;
    }

    const spec = SUBSYSTEM_SPECS[id];
    applyMode(spec.mode, false);
    if (focusWorld) world?.focusSubsystem(id);

    // Update Hero stage floating subcard
    if (stageSubcard && stageSubcardTitle && stageSubcardBody) {
      stageSubcardTitle.textContent = `${spec.code} · ${spec.title}`;
      stageSubcardBody.textContent = `${spec.latency} — ${spec.summary}`;
      stageSubcard.classList.add('open');
    }

    // Update Architecture section inspector
    const setTxt = (nodeId: string, val: string) => {
      const node = document.getElementById(nodeId);
      if (node) node.textContent = val;
    };
    setTxt('arch-code', `${spec.code} · ${spec.layerLabel}`);
    setTxt('arch-title', spec.title);
    setTxt('arch-summary', spec.summary);
    setTxt('arch-latency', spec.latency);
    setTxt('arch-verified', `Verified: ${spec.verifiedFinding}`);
    renderApiChips(archInspectorApis, spec.apis);

    // Update Full-Screen Inspect Lab Card
    setTxt('inspect-sub-code', spec.code);
    setTxt('inspect-sub-latency', spec.latency);
    setTxt('inspect-sub-title', spec.title);
    setTxt('inspect-sub-desc', `${spec.summary} ${spec.verifiedFinding}`);
    renderApiChips(inspectApis, spec.apis);
    inspectNav?.querySelectorAll('button').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.subId === id);
    });
  };

  document.getElementById('stage-subcard-close')?.addEventListener('click', () => {
    selectSubsystem(null, false);
  });

  if (inspectNav) {
    subsystemOrder.forEach((id) => {
      const btn = el('button', 'mode-btn', id.toUpperCase());
      btn.type = 'button';
      btn.dataset.subId = id;
      btn.addEventListener('click', () => selectSubsystem(id, true));
      inspectNav.appendChild(btn);
    });
  }
  renderApiChips(archInspectorApis, SUBSYSTEM_SPECS.cpu.apis);
  const archVerifiedEl = document.getElementById('arch-verified');
  if (archVerifiedEl) archVerifiedEl.textContent = `Verified: ${SUBSYSTEM_SPECS.cpu.verifiedFinding}`;
  renderApiChips(inspectApis, SUBSYSTEM_SPECS.cpu.apis);

  // Full-Screen 3D Inspect Lab Toggle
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
    const isCollapsed = inspectCard?.classList.contains('collapsed') ?? false;
    setInspectCardCollapsed(!isCollapsed);
  });

  let lastTriggerBeforeInspect: HTMLElement | null = null;
  const setInspectMode = (enabled: boolean, trigger?: HTMLElement | null) => {
    inspectMode = enabled;
    document.body.classList.toggle('inspect-active', enabled);
    world?.setInspectMode(enabled);
    if (enabled) {
      lastTriggerBeforeInspect = trigger ?? (document.activeElement as HTMLElement | null);
      closeMobileDrawer();
      setInspectCardCollapsed(window.innerWidth <= 640);
      if (!activeSubsystem) selectSubsystem('cpu', true);
    } else {
      lastTriggerBeforeInspect?.focus();
    }
  };

  document.getElementById('nav-lab-btn')?.addEventListener('click', (e) => setInspectMode(true, e.currentTarget as HTMLElement));
  document.getElementById('hero-lab-btn')?.addEventListener('click', (e) => setInspectMode(true, e.currentTarget as HTMLElement));
  document.getElementById('stage-expand-btn')?.addEventListener('click', (e) => setInspectMode(true, e.currentTarget as HTMLElement));
  document.getElementById('drawer-lab-btn')?.addEventListener('click', (e) => setInspectMode(true, e.currentTarget as HTMLElement));
  document.getElementById('arch-focus-3d')?.addEventListener('click', (e) => setInspectMode(true, e.currentTarget as HTMLElement));
  document.getElementById('inspect-exit-btn')?.addEventListener('click', () => setInspectMode(false));

  // Zoom & Camera Reset Controls
  document.getElementById('stage-zoom-in')?.addEventListener('click', () => world?.zoomBy(-0.85));
  document.getElementById('stage-zoom-out')?.addEventListener('click', () => world?.zoomBy(0.85));
  document.getElementById('inspect-zoom-in')?.addEventListener('click', () => world?.zoomBy(-0.95));
  document.getElementById('inspect-zoom-out')?.addEventListener('click', () => world?.zoomBy(0.95));

  const resetAllCamera = () => {
    syncExplode(false);
    selectSubsystem(null, false);
    applyMode('overview');
    world?.resetCamera();
  };
  document.getElementById('stage-reset-btn')?.addEventListener('click', resetAllCamera);
  document.getElementById('inspect-reset-btn')?.addEventListener('click', resetAllCamera);

  // Quality Toggle
  const qualityBtn = document.getElementById('inspect-quality-btn');
  qualityBtn?.addEventListener('click', () => {
    if (!world) return;
    const next: QualityTier = world.getQuality() === 'high' ? 'eco' : 'high';
    world.setQuality(next);
    qualityBtn.textContent = `Quality: ${next === 'high' ? 'High' : 'Eco'}`;
  });

  // =========================================================
  // Mobile Navigation Drawer
  // =========================================================
  const mobileMenuBtn = document.getElementById('mobile-menu-btn');
  const mobileDrawer = document.getElementById('mobile-drawer');
  const closeMobileDrawer = () => {
    mobileDrawer?.classList.remove('open');
    mobileDrawer?.setAttribute('aria-hidden', 'true');
    mobileMenuBtn?.setAttribute('aria-expanded', 'false');
  };
  mobileMenuBtn?.addEventListener('click', () => {
    const isOpen = mobileDrawer?.classList.toggle('open') ?? false;
    mobileDrawer?.setAttribute('aria-hidden', String(!isOpen));
    mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
  });
  mobileDrawer?.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', closeMobileDrawer);
  });

  // =========================================================
  // Scroll Act Choreography & Rail
  // =========================================================
  const actRail = document.getElementById('act-rail');
  const actButtons: HTMLButtonElement[] = [];
  if (actRail) {
    ACTS.forEach((act, idx) => {
      const btn = el('button', `act-dot${idx === 0 ? ' active' : ''}`);
      btn.type = 'button';
      btn.setAttribute('aria-label', `Jump to ${act.label}`);
      btn.append(el('span', 'tnum', `${act.code} ${act.label}`), el('i'));
      btn.addEventListener('click', () => {
        document.getElementById(act.id)?.scrollIntoView({ behavior: 'smooth' });
      });
      actRail.appendChild(btn);
      actButtons.push(btn);
    });
  }

  const sectionEls = Array.from(document.querySelectorAll<HTMLElement>('section[data-act]'));
  const handleScroll = () => {
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const progress = Math.min(1, Math.max(0, window.scrollY / maxScroll));

    let currentAct = 0;
    const probeY = window.innerHeight * 0.36;
    sectionEls.forEach((sec) => {
      const r = sec.getBoundingClientRect();
      if (r.top <= probeY) {
        currentAct = Number(sec.dataset.act ?? 0);
      }
    });

    actButtons.forEach((b, i) => b.classList.toggle('active', i === currentAct));
    world?.setScrollState(currentAct, progress);
  };
  window.addEventListener('scroll', handleScroll, { passive: true });
  handleScroll();

  // =========================================================
  // Populate Architecture Bento Grid
  // =========================================================
  const featuresGrid = document.getElementById('features-grid');
  if (featuresGrid) {
    CORE_FEATURES.forEach((f, idx) => {
      const card = el('button', `card${idx === 0 ? ' active' : ''}`);
      card.type = 'button';
      const top = el('div', 'card-top');
      const iconBox = el('div', 'card-icon');
      iconBox.appendChild(renderIconSvg(f.icon));
      top.append(iconBox, el('span', 'card-tag', f.tag));
      const h3 = el('h3', undefined, f.title);
      const p = el('p', undefined, f.detail);
      card.append(top, h3, p);
      card.addEventListener('click', () => selectSubsystem(f.id, true));
      featuresGrid.appendChild(card);
      featureCards.set(f.id, card);
    });
  }

  // =========================================================
  // Telemetry Simulator & Benchmarks
  // =========================================================
  const simHost = document.getElementById('telemetry-sim-host');
  if (simHost) {
    mountTelemetrySimulator(simHost, (driveState, preset, userTriggered) => {
      world?.setTelemetryDrive(driveState);
      if (userTriggered && !activeSubsystem && !inspectMode) {
        applyMode(preset.mode);
      }
    });
  }

  const benchGrid = document.getElementById('bench-grid');
  if (benchGrid) {
    BENCHMARK_METRICS.forEach((b) => {
      const card = el('div', 'bench-card');
      card.append(
        el('span', 'bench-label', b.label),
        el('strong', 'bench-val tnum', b.value),
        el('span', 'bench-sub', b.sublabel),
        el('p', 'bench-detail', b.detail),
      );
      benchGrid.appendChild(card);
    });
  }

  // =========================================================
  // Gallery & Accessible Prev/Next Lightbox
  // =========================================================
  const galleryGrid = document.getElementById('gallery-grid');
  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightbox-img') as HTMLImageElement | null;
  const lightboxTitle = document.getElementById('lightbox-title');
  let lightboxIndex = 0;
  let lastFocusedShot: HTMLElement | null = null;

  const showLightboxAt = (idx: number) => {
    lightboxIndex = (idx + SCREENSHOTS.length) % SCREENSHOTS.length;
    const shot = SCREENSHOTS[lightboxIndex]!;
    if (lightbox && lightboxImg && lightboxTitle) {
      lightboxImg.src = shot.src;
      lightboxImg.alt = `${shot.title} — ${shot.subtitle}`;
      lightboxTitle.textContent = `${shot.title} (${lightboxIndex + 1}/${SCREENSHOTS.length}) — ${shot.subtitle}`;
      lightbox.classList.add('open');
      document.body.classList.add('lightbox-open');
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

  window.addEventListener('keydown', (e) => {
    if (lightbox?.classList.contains('open')) {
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowLeft') showLightboxAt(lightboxIndex - 1);
      else if (e.key === 'ArrowRight') showLightboxAt(lightboxIndex + 1);
      return;
    }
    if (e.key === 'Escape') {
      if (inspectMode) setInspectMode(false);
      closeMobileDrawer();
    }
  });

  if (galleryGrid) {
    SCREENSHOTS.forEach((shot, idx) => {
      const btn = el('button', 'shot-card');
      btn.type = 'button';
      const img = document.createElement('img');
      img.src = shot.src;
      img.alt = `${shot.title} — ${shot.subtitle}`;
      img.loading = 'lazy';
      const meta = el('div', 'shot-meta');
      const textWrap = el('div');
      textWrap.append(el('strong', undefined, `${shot.title} · ${shot.badge}`), el('span', undefined, shot.subtitle));
      const icon = createElement(Sparkles, { size: 15 });
      meta.append(textWrap, icon);
      btn.append(img, meta);
      btn.addEventListener('click', () => {
        lastFocusedShot = btn;
        showLightboxAt(idx);
      });
      galleryGrid.appendChild(btn);
    });
  }

  // =========================================================
  // Interactive 15-Screen Explorer
  // =========================================================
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
      const name = el('strong', undefined, s.name);
      chip.append(name, document.createTextNode(` · ${s.route}`));
      chip.addEventListener('click', () => {
        activeScreenName = s.name;
        const setTxt = (id: string, val: string) => {
          const n = document.getElementById(id);
          if (n) n.textContent = val;
        };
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
      btn.addEventListener('click', () => {
        activeGroup = grp;
        Array.from(groupTabsWrap.children).forEach((c) => c.classList.remove('active'));
        btn.classList.add('active');
        renderScreens();
      });
      groupTabsWrap.appendChild(btn);
    });
  }
  const firstScreen = APP_SCREENS[0]!;
  document.getElementById('screen-detail-name')!.textContent = `${firstScreen.group} / ${firstScreen.name}`;
  document.getElementById('screen-detail-route')!.textContent = firstScreen.route;
  document.getElementById('screen-detail-scope')!.textContent = firstScreen.scope;
  document.getElementById('screen-detail-apis')!.textContent = firstScreen.apis;
  renderScreens();

  // =========================================================
  // Security Pillars
  // =========================================================
  const securityGrid = document.getElementById('security-grid');
  if (securityGrid) {
    SECURITY_PILLARS.forEach((p) => {
      const card = el('div', 'card');
      const top = el('div', 'card-top');
      const iconBox = el('div', 'card-icon');
      iconBox.appendChild(createElement(ShieldCheck, { size: 17, 'stroke-width': 1.8 }));
      top.append(iconBox, el('span', 'pill tnum', p.badge));
      card.append(top, el('h3', undefined, p.title), el('p', undefined, p.detail));
      securityGrid.appendChild(card);
    });
  }

  // =========================================================
  // Quickstart Tabs & Safe Clipboard Copy
  // =========================================================
  const tabsWrap = document.getElementById('quickstart-tabs');
  const codeEl = document.getElementById('quickstart-code');
  const copyCodeBtn = document.getElementById('copy-code-btn');
  const copyShaBtn = document.getElementById('copy-sha-btn');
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
      btn.addEventListener('click', () => {
        activeTab = k;
        Array.from(tabsWrap.children).forEach((c) => c.classList.remove('active'));
        btn.classList.add('active');
        renderCode();
      });
      tabsWrap.appendChild(btn);
    });
  }
  renderCode();

  const wireCopy = (button: HTMLElement | null, getText: () => string, defaultLabel: string) => {
    if (!button) return;
    const isScript = defaultLabel.includes('Script');
    button.prepend(createElement(isScript ? Terminal : Copy, { size: 12 }));
    button.addEventListener('click', () => {
      void copyTextSafely(getText()).then((copied) => {
        if (!copied) return;
        button.textContent = '';
        button.append(createElement(Check, { size: 12 }), document.createTextNode(' Copied'));
        window.setTimeout(() => {
          button.textContent = ` ${defaultLabel}`;
          button.prepend(createElement(isScript ? Terminal : Copy, { size: 12 }));
        }, 1600);
      });
    });
  };
  wireCopy(copyCodeBtn, () => QUICKSTART_TABS[activeTab].code, 'Copy Script');
  wireCopy(copyShaBtn, () => document.getElementById('dl-sha')?.textContent ?? DEFAULT_RELEASE.sha256, 'Copy SHA');

  // Hydrate latest release info dynamically from GitHub Releases API
  void hydrateLatestRelease();
}

async function hydrateLatestRelease(): Promise<void> {
  try {
    const res = await fetch('https://api.github.com/repos/Udaykiranjammula-alpha/ZOR-SENTINEL/releases/latest', {
      headers: { Accept: 'application/vnd.github+json' },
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

    const setText = (id: string, val: string) => {
      const node = document.getElementById(id);
      if (node) node.textContent = val;
    };
    const setHref = (id: string, href: string) => {
      const node = document.getElementById(id) as HTMLAnchorElement | null;
      if (node) node.href = href;
    };

    setText('hero-version', info.version);
    setText('hero-size', info.sizeLabel);
    setText('dl-version', info.version);
    setText('dl-size', info.sizeLabel);
    setText('dl-sha', info.sha256);
    setHref('nav-download', info.downloadUrl);
    setHref('hero-download', info.downloadUrl);
    setHref('dl-primary', info.downloadUrl);
    setHref('dl-notes', info.releaseUrl);
    const navDl = document.getElementById('nav-download');
    if (navDl) navDl.textContent = `Download ${info.version}`;
  } catch {
    // Keep pre-populated v1.1.1 metadata offline or under API rate limits.
  }
}

buildApp();
