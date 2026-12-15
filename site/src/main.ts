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
  Pause,
  Play,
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
  ACT_CHAPTERS,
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

function renderChapterHead(actIndex: number): string {
  const ch = ACT_CHAPTERS[actIndex];
  if (!ch) return '';
  return `
    <div class="sec-head" aria-hidden="true">
      <span class="sec-index">${ch.code} · ${ch.label}</span>
      <span class="sec-rule"></span>
      <span class="sec-tag">${ch.kickerTag}</span>
    </div>
  `;
}

function splitTextIntoWordMasks(node: Node, wordCounter: { value: number }): DocumentFragment | null {
  if (node.nodeType === Node.TEXT_NODE) {
    const raw = node.textContent ?? '';
    if (!raw) return null;
    const frag = document.createDocumentFragment();
    const parts = raw.split(/(\s+)/);
    for (const part of parts) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        frag.appendChild(document.createTextNode(part));
      } else {
        const mask = document.createElement('span');
        mask.className = 'word-mask';
        const word = document.createElement('span');
        word.className = 'word';
        word.setAttribute('aria-hidden', 'true');
        word.style.setProperty('--word-delay', `${Math.min(260, wordCounter.value * 36)}ms`);
        word.textContent = part;
        mask.appendChild(word);
        frag.appendChild(mask);
        wordCounter.value += 1;
      }
    }
    return frag;
  }

  if (node.nodeType === Node.ELEMENT_NODE) {
    const elem = node as HTMLElement;
    const clone = elem.cloneNode(false) as HTMLElement;
    Array.from(elem.childNodes).forEach((child) => {
      const childFrag = splitTextIntoWordMasks(child, wordCounter);
      if (childFrag) clone.appendChild(childFrag);
    });
    const frag = document.createDocumentFragment();
    frag.appendChild(clone);
    return frag;
  }

  return null;
}

function initWordReveals(
  root: HTMLElement,
  immediateAll: boolean,
): {
  revealVisible: () => void;
  revealWithin: (container: Element | null) => void;
} {
  const headings = Array.from(root.querySelectorAll<HTMLElement>('.word-reveal'));
  if (headings.length === 0) {
    return {
      revealVisible: () => undefined,
      revealWithin: () => undefined,
    };
  }

  headings.forEach((heading) => {
    if (heading.dataset.wordRevealReady === 'true') return;
    const fullText = (heading.textContent ?? '').replace(/\s+/g, ' ').trim();
    heading.setAttribute('aria-label', fullText);

    const counter = { value: 0 };
    const frag = document.createDocumentFragment();
    Array.from(heading.childNodes).forEach((child) => {
      const built = splitTextIntoWordMasks(child, counter);
      if (built) frag.appendChild(built);
    });

    heading.textContent = '';
    heading.appendChild(frag);
    heading.dataset.wordRevealReady = 'true';
  });

  if (immediateAll || !('IntersectionObserver' in window)) {
    headings.forEach((h) => h.classList.add('rv-in'));
    return {
      revealVisible: () => undefined,
      revealWithin: () => undefined,
    };
  }

  const observer = new IntersectionObserver(
    (entries, io) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add('rv-in');
        io.unobserve(entry.target);
      }
    },
    { rootMargin: '120px 0px 40px 0px', threshold: 0.01 },
  );

  headings.forEach((heading) => {
    if (heading.closest('section[data-act="0"]')) {
      heading.classList.add('rv-in');
    } else {
      observer.observe(heading);
    }
  });

  const revealVisible = () => {
    const thresholdY = (window.innerHeight || 900) * 0.96;
    for (const heading of headings) {
      if (heading.classList.contains('rv-in')) continue;
      if (heading.getBoundingClientRect().top <= thresholdY) {
        heading.classList.add('rv-in');
        observer.unobserve(heading);
      }
    }
  };

  const revealWithin = (container: Element | null) => {
    if (!container) return;
    for (const heading of headings) {
      if (container.contains(heading) && !heading.classList.contains('rv-in')) {
        heading.classList.add('rv-in');
        observer.unobserve(heading);
      }
    }
  };

  return { revealVisible, revealWithin };
}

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

function formatVerifiedText(raw: string): string {
  const cleaned = raw.replace(/^Verified:\s*/i, '').trim();
  return /^Verified\b/i.test(cleaned) ? cleaned : `Verified: ${cleaned}`;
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

function renderSchematicFallbackSvg(): string {
  return `
    <svg class="stage-fallback-svg" viewBox="0 0 560 400" role="img" aria-label="2D ZOR Sentinel hardware architecture schematic">
      <defs>
        <linearGradient id="pcbGrad" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#111827" />
          <stop offset="100%" stop-color="#0b0f17" />
        </linearGradient>
      </defs>
      <rect x="48" y="34" width="464" height="332" rx="22" fill="url(#pcbGrad)" stroke="rgba(56,189,248,0.35)" stroke-width="1.5" />
      <circle cx="280" cy="200" r="154" fill="none" stroke="rgba(50,215,75,0.28)" stroke-width="1.5" stroke-dasharray="6 5" />
      <rect x="86" y="138" width="128" height="128" rx="12" fill="rgba(56,189,248,0.12)" stroke="#38bdf8" stroke-width="1.5" />
      <text x="150" y="196" text-anchor="middle" fill="#e0f2fe" font-size="13" font-weight="600">16-CORE CPU</text>
      <text x="150" y="216" text-anchor="middle" fill="#7dd3fc" font-size="10">PDH + psutil</text>
      <rect x="260" y="88" width="126" height="96" rx="12" fill="rgba(10,132,255,0.14)" stroke="#0a84ff" stroke-width="1.5" />
      <text x="323" y="132" text-anchor="middle" fill="#dbeafe" font-size="13" font-weight="600">HYBRID GPU</text>
      <text x="323" y="150" text-anchor="middle" fill="#93c5fd" font-size="10">DXGI + NVML</text>
      <rect x="266" y="214" width="120" height="72" rx="10" fill="rgba(167,139,250,0.14)" stroke="#a78bfa" stroke-width="1.5" />
      <text x="326" y="246" text-anchor="middle" fill="#ede9fe" font-size="12" font-weight="600">NVMe IOCTL</text>
      <text x="326" y="264" text-anchor="middle" fill="#c4b5fd" font-size="10">Prop 51 + SMART</text>
      <rect x="200" y="48" width="160" height="28" rx="8" fill="rgba(245,158,11,0.16)" stroke="#f59e0b" stroke-width="1.2" />
      <text x="280" y="66" text-anchor="middle" fill="#fde68a" font-size="10.5" font-weight="600">LHM v0.9.6 + VAPOR FAN</text>
      <rect x="412" y="142" width="76" height="116" rx="10" fill="rgba(45,212,191,0.12)" stroke="#2dd4bf" stroke-width="1.3" />
      <text x="450" y="196" text-anchor="middle" fill="#ccfbf1" font-size="11" font-weight="600">WLAN</text>
      <text x="450" y="214" text-anchor="middle" fill="#99f6e4" font-size="9.5">Battery IOCTL</text>
      <text x="280" y="346" text-anchor="middle" fill="#86efac" font-size="10.5" font-family="monospace">127.0.0.1 LOOPBACK · 2D ARCHITECTURAL FALLBACK</text>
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
    <div id="world-host" class="world-host"></div>
    <div class="site-vignette" aria-hidden="true"></div>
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
          <div class="inspect-sub-nav" id="inspect-sub-nav"></div>
        </div>

        <div class="inspect-bottom-right" id="inspect-bottom-right">
          <div class="mode-bar" role="group" aria-label="3D inspector modes" id="inspect-mode-bar"></div>
          <div class="inspect-zoom-row">
            <span class="pill tnum hide-xs-pill" style="font-size:10.5px;">Keys: E Explode · O Orbit · R Reset · 1–6 Pin</span>
            <button type="button" class="btn btn-sm" id="inspect-zoom-out" aria-label="Zoom out"></button>
            <button type="button" class="btn btn-sm" id="inspect-zoom-in" aria-label="Zoom in"></button>
          </div>
        </div>
      </div>
    </div>

    <nav class="act-rail" aria-label="Scroll acts" id="act-rail"></nav>

    <div class="site-layer">
      <header class="shell-nav">
        <div class="scroll-progress" id="scroll-progress" aria-hidden="true"></div>
        <div class="container nav-inner">
          <a href="#top" class="brand">
            <span class="brand-mark" id="nav-logo"></span>
            <span>ZOR Sentinel</span>
          </a>

          <nav class="nav-links" aria-label="Site sections" id="nav-links">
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
              <h1 class="hero-title word-reveal">
                Precision hardware telemetry, <span class="hero-title-accent">rendered in full 3D.</span>
              </h1>
              <p class="hero-sub">
                Inspect live CPU boost clocks, hybrid Intel/AMD/NVIDIA VRAM, NVMe IOCTL temperatures, native Wi-Fi link stats,
                dual-battery health, and safe process control from one local-first Windows utility—explored here in interactive Three.js 3D.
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
                  <span>Idle backend CPU</span>
                </div>
                <div class="hero-stat">
                  <strong class="tnum">~34.8 ms</strong>
                  <span>Full 1s fast tick</span>
                </div>
                <div class="hero-stat">
                  <strong class="tnum">127.0.0.1</strong>
                  <span>Zero-cloud + Tailscale</span>
                </div>
              </div>
            </div>

            <div class="stage-frame" id="hero-stage" aria-label="Interactive Three.js 3D hardware rig viewport">
              ${renderSchematicFallbackSvg()}

              <div class="stage-top-bar" id="stage-top-bar">
                <span class="pill tnum" id="stage-status">${MODE_LABELS.overview.status}</span>
                <div class="stage-top-actions">
                  <button type="button" class="stage-icon-btn" id="stage-explode-btn" title="Separate 3D hardware layers" aria-pressed="false"></button>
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

              <div class="stage-bottom-hud" id="stage-bottom-hud">
                <div class="mode-bar" role="group" aria-label="3D hardware inspection modes" id="mode-buttons"></div>
                <span class="pill hide-xs-pill" style="font-size:10.5px;">Drag / Pinch · Tap pins</span>
              </div>
            </div>
          </div>
        </section>

        <section class="band" id="architecture" data-act="1">
          <div class="container">
            ${renderChapterHead(1)}
            <div class="section-head">
              <div>
                <span class="section-kicker">KERNEL-LEVEL TELEMETRY</span>
                <h2 class="section-title word-reveal">Engineered from Windows kernel APIs up</h2>
                <p class="section-desc">
                  Click any subsystem below to inspect its exact Win32, PDH, DXGI, NVML, IOCTL, or LibreHardwareMonitor architecture and focus the live 3D hardware model.
                </p>
              </div>
              <button type="button" class="btn btn-sm btn-lab" id="arch-explode-btn" aria-pressed="false">Toggle 3D Layer Cutaway</button>
            </div>

            <div class="bento-grid" id="features-grid"></div>

            <div class="arch-inspector" id="arch-inspector">
              <div style="max-width:740px;">
                <span class="section-kicker" id="arch-code">${SUBSYSTEM_SPECS.cpu.code} · ${SUBSYSTEM_SPECS.cpu.layerLabel}</span>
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
            ${renderChapterHead(2)}
            <div class="section-head">
              <div>
                <span class="section-kicker">VERIFIED TELEMETRY & BENCHMARKS</span>
                <h2 class="section-title word-reveal">Sub-1% overhead, measured on real hardware</h2>
                <p class="section-desc">
                  Switch workload profiles below to drive both the simulated 16-thread telemetry console and the live 3D hardware rig's silicon dies, heatpipes, and axial cooling fan.
                </p>
              </div>
            </div>

            <div class="telemetry-split">
              <div class="glass-panel" id="telemetry-sim-host"></div>

              <div class="glass-panel" style="display:flex;flex-direction:column;justify-content:space-between;gap:14px;">
                <div>
                  <div class="bench-head">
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
            ${renderChapterHead(3)}
            <div class="section-head">
              <div>
                <span class="section-kicker">15 NATIVE SCREENS</span>
                <h2 class="section-title word-reveal">Real Windows 11 captures in Light and Dark</h2>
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
            ${renderChapterHead(4)}
            <div class="section-head">
              <div>
                <span class="section-kicker">ZERO-CLOUD SECURITY & PORTABILITY</span>
                <h2 class="section-title word-reveal">Local-first defense with honest hardware boundaries</h2>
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
            ${renderChapterHead(5)}
            <div class="section-head">
              <div>
                <span class="section-kicker">RELEASE VAULT</span>
                <h2 class="section-title word-reveal">Download & run on any Windows 10/11 laptop</h2>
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

  const orbitBtn = document.getElementById('inspect-orbit-btn') as HTMLButtonElement | null;
  const syncOrbitButton = (enabled: boolean) => {
    if (!orbitBtn) return;
    orbitBtn.textContent = '';
    orbitBtn.append(createElement(enabled ? Pause : Play, { size: 12 }), document.createTextNode(enabled ? ' Orbit: Auto' : ' Orbit: Paused'));
    orbitBtn.classList.toggle('active', enabled);
    orbitBtn.setAttribute('aria-pressed', String(enabled));
  };
  syncOrbitButton(true);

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

  let webglAvailable = true;
  let currentMode: SentinelMode = 'overview';
  let exploded = false;
  let inspectMode = false;
  let heroFocusedSubsystem: SubsystemId | null = null;
  let archActiveSubsystem: SubsystemId = 'cpu';
  let labFocusedSubsystem: SubsystemId | null = null;
  let focusScope: 'none' | 'hero' | 'arch' | 'lab' = 'none';
  let hoveredSubsystem: SubsystemId | null = null;
  let world: SentinelWorld | null = null;

  const pinElements = new Map<SubsystemId, HTMLButtonElement>();
  const pinLabelElements = new Map<SubsystemId, HTMLSpanElement>();
  const subsystemOrder: SubsystemId[] = ['cpu', 'gpu', 'nvme', 'thermals', 'network', 'shield'];

  const syncPinLabels = () => {
    const compact = window.innerWidth <= 640;
    const table = compact ? PIN_LABELS_COMPACT : PIN_LABELS_DESKTOP;
    pinLabelElements.forEach((span, id) => {
      span.textContent = table[id];
    });
  };

  const setWebglControlsEnabled = (enabled: boolean) => {
    webglAvailable = enabled;
    document.body.classList.toggle('webgl-unavailable', !enabled);
    const controlIds = [
      'nav-lab-btn',
      'hero-lab-btn',
      'drawer-lab-btn',
      'arch-focus-3d',
      'arch-explode-btn',
      'stage-explode-btn',
      'stage-zoom-out',
      'stage-zoom-in',
      'stage-reset-btn',
      'stage-expand-btn',
    ];
    for (const id of controlIds) {
      const btn = document.getElementById(id) as HTMLButtonElement | null;
      if (btn) {
        btn.disabled = !enabled;
        btn.title = enabled ? '' : '3D WebGL controls require hardware/software WebGL support';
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
      const compact = window.innerWidth <= 640;
      const label = el('span', undefined, (compact ? PIN_LABELS_COMPACT : PIN_LABELS_DESKTOP)[id]);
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
        selectSubsystem(id, inspectMode ? 'lab' : 'hero', true);
      });
      hotspotLayer.appendChild(pin);
      pinElements.set(id, pin);
      pinLabelElements.set(id, label);
    });
  }

  const updatePinPositions = (points: HotspotProjection[]) => {
    if (!webglAvailable) return;
    const heroRect = !inspectMode && heroStage ? heroStage.getBoundingClientRect() : null;
    const heroVisible = Boolean(
      heroRect &&
        !inspectMode &&
        heroRect.bottom > 110 &&
        heroRect.top < window.innerHeight - 90,
    );
    const subcardRect =
      !inspectMode && stageSubcard?.classList.contains('open') ? stageSubcard.getBoundingClientRect() : null;

    const getVisibleRect = (node: Element | null): DOMRect | null => {
      if (!node) return null;
      const style = window.getComputedStyle(node);
      if (style.display === 'none' || style.visibility === 'hidden') return null;
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    };

    const heroObstacles: DOMRect[] = [];
    if (heroVisible) {
      const statusR = getVisibleRect(document.getElementById('stage-status'));
      const actionsR = getVisibleRect(document.querySelector('.stage-top-actions'));
      const modeBarR = getVisibleRect(document.getElementById('mode-buttons'));
      const hintR = getVisibleRect(document.querySelector('#stage-bottom-hud .pill'));
      if (statusR) heroObstacles.push(statusR);
      if (actionsR) heroObstacles.push(actionsR);
      if (modeBarR) heroObstacles.push(modeBarR);
      if (hintR) heroObstacles.push(hintR);
      if (subcardRect && subcardRect.width > 0 && subcardRect.height > 0) heroObstacles.push(subcardRect);
    }

    const inspectTopRect = inspectMode ? getVisibleRect(document.querySelector('.inspect-topbar')) : null;
    const inspectCardRect = inspectMode ? getVisibleRect(document.getElementById('inspect-sub-card')) : null;
    const inspectBottomRightRect = inspectMode ? getVisibleRect(document.getElementById('inspect-bottom-right')) : null;
    const inspectObstacles: DOMRect[] = [];
    if (inspectTopRect) inspectObstacles.push(inspectTopRect);
    if (inspectCardRect) inspectObstacles.push(inspectCardRect);
    if (inspectBottomRightRect) inspectObstacles.push(inspectBottomRightRect);

    const activePinId = inspectMode ? labFocusedSubsystem : heroFocusedSubsystem;

    const containerLeft = inspectMode ? 0 : (heroRect?.left ?? 0);
    const containerRight = inspectMode ? window.innerWidth : (heroRect?.right ?? window.innerWidth);
    const containerTop = inspectMode ? 0 : Math.max(64, heroRect?.top ?? 0);
    const containerBottom = inspectMode ? window.innerHeight : Math.min(window.innerHeight, heroRect?.bottom ?? window.innerHeight);
    const containerMidY = (containerTop + containerBottom) * 0.5;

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

    const hidePin = (pin: HTMLButtonElement) => {
      pin.style.visibility = 'hidden';
      pin.style.opacity = '0';
      pin.style.pointerEvents = 'none';
      pin.tabIndex = -1;
      pin.setAttribute('aria-hidden', 'true');
      pin.style.transform = 'translate3d(-999px, -999px, 0)';
    };

    points.forEach((pt, idx) => {
      const pin = pinElements.get(pt.id);
      if (!pin) return;

      const pinW = pin.offsetWidth || 68;
      const pinH = pin.offsetHeight || 26;
      const hw = pinW * 0.5;
      const hh = pinH * 0.5;

      const safeLeft = containerLeft + 8 + hw;
      const safeRight = containerRight - 8 - hw;
      const safeTop = (inspectMode && inspectTopRect ? inspectTopRect.bottom + 8 : containerTop + 8) + hh;
      const safeBottom = containerBottom - 8 - hh;

      const inFrame =
        pt.visible &&
        (inspectMode || heroVisible) &&
        safeRight >= safeLeft &&
        safeBottom >= safeTop &&
        pt.x >= containerLeft - 56 &&
        pt.x <= containerRight + 56 &&
        pt.y >= containerTop - 44 &&
        pt.y <= containerBottom + 44;

      if (!inFrame) {
        hiddenPins.push(pin);
        return;
      }

      const x = Math.max(safeLeft, Math.min(safeRight, pt.x));
      const y = Math.max(safeTop, Math.min(safeBottom, pt.y));
      placed.push({ id: pt.id, pin, x, y, hw, hh, idx, safeLeft, safeRight, safeTop, safeBottom });
    });

    const obstacles = inspectMode ? inspectObstacles : heroObstacles;
    const containerH = Math.max(120, containerBottom - containerTop);
    const minGapX = 8;
    const minGapY = 8;

    const hitsAnyObstacle = (cx: number, cy: number, hw: number, hh: number, pad = 4): boolean =>
      obstacles.some(
        (obs) =>
          cx + hw + pad > obs.left &&
          cx - hw - pad < obs.right &&
          cy + hh + pad > obs.top &&
          cy - hh - pad < obs.bottom,
      );

    const pushFromObstacles = (p: PlacedPin) => {
      const pad = 6;
      for (const obs of obstacles) {
        const hitX = p.x + p.hw + pad > obs.left && p.x - p.hw - pad < obs.right;
        const hitY = p.y + p.hh + pad > obs.top && p.y - p.hh - pad < obs.bottom;
        if (!hitX || !hitY) continue;

        const candUp = obs.top - pad - p.hh;
        const candDown = obs.bottom + pad + p.hh;
        const candLeft = obs.left - pad - p.hw;
        const candRight = obs.right + pad + p.hw;

        const options: Array<{ axis: 'x' | 'y'; val: number; score: number }> = [];
        const tallSidePanel = obs.height > containerH * 0.34;
        if (candUp >= p.safeTop) {
          options.push({
            axis: 'y',
            val: candUp,
            score: Math.abs(p.y - candUp) + (hitsAnyObstacle(p.x, candUp, p.hw, p.hh, 2) ? 90 : 0),
          });
        }
        if (candDown <= p.safeBottom) {
          options.push({
            axis: 'y',
            val: candDown,
            score: Math.abs(candDown - p.y) + (hitsAnyObstacle(p.x, candDown, p.hw, p.hh, 2) ? 90 : 0),
          });
        }
        if (candRight <= p.safeRight) {
          const bias = tallSidePanel ? 0.72 : 1.35;
          options.push({
            axis: 'x',
            val: candRight,
            score: Math.abs(candRight - p.x) * bias + (hitsAnyObstacle(candRight, p.y, p.hw, p.hh, 2) ? 90 : 0),
          });
        }
        if (candLeft >= p.safeLeft) {
          const bias = tallSidePanel ? 0.72 : 1.35;
          options.push({
            axis: 'x',
            val: candLeft,
            score: Math.abs(p.x - candLeft) * bias + (hitsAnyObstacle(candLeft, p.y, p.hw, p.hh, 2) ? 90 : 0),
          });
        }

        if (options.length > 0) {
          options.sort((a, b) => a.score - b.score);
          const best = options[0]!;
          if (best.axis === 'y') p.y = best.val;
          else p.x = best.val;
        } else {
          const obsMidY = (obs.top + obs.bottom) * 0.5;
          if (obsMidY < containerMidY) {
            p.y = Math.max(p.safeTop, Math.min(p.safeBottom, candDown));
          } else {
            p.y = Math.max(p.safeTop, Math.min(p.safeBottom, candUp));
          }
        }
      }
    };

    const separateAxis = (a: PlacedPin, b: PlacedPin, axis: 'x' | 'y', needed: number): number => {
      const delta = axis === 'y' ? b.y - a.y : b.x - a.x;
      const dir = Math.abs(delta) < 0.5 ? (a.idx < b.idx ? 1 : -1) : Math.sign(delta);
      const minA = axis === 'y' ? a.safeTop : a.safeLeft;
      const maxA = axis === 'y' ? a.safeBottom : a.safeRight;
      const minB = axis === 'y' ? b.safeTop : b.safeLeft;
      const maxB = axis === 'y' ? b.safeBottom : b.safeRight;
      const prevA = axis === 'y' ? a.y : a.x;
      const prevB = axis === 'y' ? b.y : b.x;
      const half = needed * 0.54;
      let nextA = Math.max(minA, Math.min(maxA, prevA - dir * half));
      let nextB = Math.max(minB, Math.min(maxB, prevB + dir * half));
      const moved = Math.abs(nextA - prevA) + Math.abs(nextB - prevB);
      if (moved < needed) {
        const rem = needed - moved;
        if (Math.abs(nextA - prevA) < half * 0.6) {
          nextB = Math.max(minB, Math.min(maxB, nextB + dir * rem));
        } else {
          nextA = Math.max(minA, Math.min(maxA, nextA - dir * rem));
        }
      }
      if (axis === 'y') {
        a.y = nextA;
        b.y = nextB;
      } else {
        a.x = nextA;
        b.x = nextB;
      }
      return Math.abs(nextA - prevA) + Math.abs(nextB - prevB);
    };

    const separateAllPairs = (gapX: number, gapY: number, avoidObstacleReentry: boolean) => {
      for (let i = 0; i < placed.length; i += 1) {
        for (let j = i + 1; j < placed.length; j += 1) {
          const a = placed[i]!;
          const b = placed[j]!;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const overlapX = a.hw + b.hw + gapX - Math.abs(dx);
          const overlapY = a.hh + b.hh + gapY - Math.abs(dy);
          if (overlapX <= 0 || overlapY <= 0) continue;

          const preferY = overlapY <= overlapX * 0.78 || Math.abs(dy) >= Math.abs(dx) * 0.34;
          const primary: 'x' | 'y' = preferY ? 'y' : 'x';
          const secondary: 'x' | 'y' = preferY ? 'x' : 'y';

          if (avoidObstacleReentry) {
            const snapAx = a.x;
            const snapAy = a.y;
            const snapBx = b.x;
            const snapBy = b.y;
            separateAxis(a, b, primary, primary === 'y' ? overlapY : overlapX);
            const primBlocked =
              hitsAnyObstacle(a.x, a.y, a.hw, a.hh, 2) || hitsAnyObstacle(b.x, b.y, b.hw, b.hh, 2);
            if (primBlocked) {
              a.x = snapAx;
              a.y = snapAy;
              b.x = snapBx;
              b.y = snapBy;
              separateAxis(a, b, secondary, secondary === 'y' ? overlapY : overlapX);
              const secBlocked =
                hitsAnyObstacle(a.x, a.y, a.hw, a.hh, 2) || hitsAnyObstacle(b.x, b.y, b.hw, b.hh, 2);
              if (secBlocked) {
                a.x = snapAx;
                a.y = snapAy;
                b.x = snapBx;
                b.y = snapBy;
                const movedPrim = separateAxis(a, b, primary, primary === 'y' ? overlapY : overlapX);
                if (movedPrim < (primary === 'y' ? overlapY : overlapX) * 0.85) {
                  separateAxis(a, b, secondary, secondary === 'y' ? overlapY : overlapX);
                }
              }
              continue;
            }
            const remX = a.hw + b.hw + gapX - Math.abs(b.x - a.x);
            const remY = a.hh + b.hh + gapY - Math.abs(b.y - a.y);
            if (remX > 0 && remY > 0) {
              separateAxis(a, b, secondary, secondary === 'y' ? remY : remX);
            }
            continue;
          }

          const moved = separateAxis(a, b, primary, primary === 'y' ? overlapY : overlapX);
          if (moved < (primary === 'y' ? overlapY : overlapX) * 0.85) {
            const remX = a.hw + b.hw + gapX - Math.abs(b.x - a.x);
            const remY = a.hh + b.hh + gapY - Math.abs(b.y - a.y);
            if (remX > 0 && remY > 0) {
              separateAxis(a, b, secondary, secondary === 'y' ? remY : remX);
            }
          }
        }
      }
    };

    for (let iter = 0; iter < 18; iter += 1) {
      for (const p of placed) pushFromObstacles(p);
      separateAllPairs(minGapX, minGapY, false);
    }
    for (let iter = 0; iter < 6; iter += 1) {
      for (const p of placed) pushFromObstacles(p);
      separateAllPairs(6, 6, true);
    }

    for (const pin of hiddenPins) {
      hidePin(pin);
    }

    for (const p of placed) {
      const stillBlocked = obstacles.some(
        (obs) =>
          p.x + p.hw - 2 > obs.left &&
          p.x - p.hw + 2 < obs.right &&
          p.y + p.hh - 2 > obs.top &&
          p.y - p.hh + 2 < obs.bottom,
      );
      if (stillBlocked) {
        hidePin(p.pin);
        continue;
      }
      p.pin.style.visibility = 'visible';
      p.pin.style.opacity = '1';
      p.pin.style.pointerEvents = 'auto';
      p.pin.tabIndex = 0;
      p.pin.setAttribute('aria-hidden', 'false');
      const rx = Math.round(p.x);
      const ry = Math.round(p.y);
      const nextTransform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -50%)`;
      if (p.pin.style.transform !== nextTransform) {
        p.pin.style.transform = nextTransform;
      }
      p.pin.classList.toggle('active', p.id === activePinId);
      p.pin.classList.toggle('hovered', p.id === hoveredSubsystem);
    }
  };

  // =========================================================
  // Subsystem UI & Mode Sync Helpers
  // =========================================================
  const heroModeBar = document.getElementById('mode-buttons');
  const inspectModeBar = document.getElementById('inspect-mode-bar');
  const modeButtonsMap = new Map<SentinelMode, HTMLButtonElement[]>();

  const updateStatusReadout = () => {
    if (!webglAvailable) return;
    if (hoveredSubsystem) {
      const hoverSpec = SUBSYSTEM_SPECS[hoveredSubsystem];
      if (stageStatus && !inspectMode) stageStatus.textContent = `${hoverSpec.code} · ${hoverSpec.latency}`;
      if (inspectModePill && inspectMode) inspectModePill.textContent = `${hoverSpec.code} · ${hoverSpec.latency}`;
    } else {
      if (stageStatus) stageStatus.textContent = MODE_LABELS[currentMode].status;
      if (inspectModePill) inspectModePill.textContent = MODE_LABELS[currentMode].status;
    }
  };

  const applyMode = (mode: SentinelMode, driveWorld = true) => {
    currentMode = mode;
    modeButtonsMap.forEach((btns, key) => {
      const active = key === mode;
      btns.forEach((b) => {
        b.classList.toggle('active', active);
        b.setAttribute('aria-pressed', String(active));
      });
    });
    updateStatusReadout();
    if (driveWorld) world?.setMode(mode);
  };

  // Mount Full-Viewport Three.js World with Safe Fallback
  if (worldHost) {
    if (noglParam) {
      worldHost.className = 'world-fallback';
      setWebglControlsEnabled(false);
      if (stageStatus) stageStatus.textContent = '2D Architectural View (WebGL Disabled)';
      dismissPreloader(true);
    } else {
      try {
        world = new SentinelWorld(worldHost, {
          onSelectSubsystem: (id) => {
            selectSubsystem(id, inspectMode ? 'lab' : 'hero', false);
          },
          onHoverSubsystem: (id) => {
            hoveredSubsystem = id;
            pinElements.forEach((pin, key) => pin.classList.toggle('hovered', key === id));
            updateStatusReadout();
          },
          onHotspotsProjected: updatePinPositions,
          onContextLost: () => {
            worldHost.className = 'world-fallback';
            setWebglControlsEnabled(false);
            if (inspectMode) setInspectMode(false);
            if (stageStatus) stageStatus.textContent = '2D Architectural Fallback (WebGL Context Lost)';
          },
          onContextRestored: () => {
            worldHost.className = 'world-host';
            setWebglControlsEnabled(true);
            updateStatusReadout();
          },
        });
        world.attachStageElement(heroStage);
        world.attachHudElements({
          stageTop: document.getElementById('stage-top-bar'),
          stageBottom: document.getElementById('stage-bottom-hud'),
          inspectTop: document.querySelector<HTMLElement>('.inspect-topbar'),
          inspectBottom: document.querySelector<HTMLElement>('.inspect-bottom'),
          inspectCard: document.getElementById('inspect-sub-card'),
          inspectRight: document.getElementById('inspect-bottom-right'),
        });
        setPreloaderProgress(100);
        if (reducedMotion || shotIndex !== null) {
          dismissPreloader(true);
        } else {
          window.requestAnimationFrame(() => dismissPreloader(false));
        }
      } catch {
        worldHost.className = 'world-fallback';
        setWebglControlsEnabled(false);
        if (stageStatus) stageStatus.textContent = '2D Architectural View (WebGL Unavailable)';
        dismissPreloader(true);
      }
    }
  } else {
    dismissPreloader(true);
  }

  (Object.keys(MODE_LABELS) as SentinelMode[]).forEach((modeKey) => {
    const list: HTMLButtonElement[] = [];
    [heroModeBar, inspectModeBar].forEach((bar) => {
      if (!bar) return;
      const btn = el('button', `mode-btn${modeKey === currentMode ? ' active' : ''}`, MODE_LABELS[modeKey].label);
      btn.type = 'button';
      btn.setAttribute('aria-pressed', String(modeKey === currentMode));
      btn.addEventListener('click', () => {
        heroFocusedSubsystem = null;
        if (!inspectMode) focusScope = 'none';
        stageSubcard?.classList.remove('open');
        world?.focusSubsystem(null, true);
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
    stageExplodeBtn?.setAttribute('aria-pressed', String(exploded));
    inspectExplodeBtn?.classList.toggle('active', exploded);
    inspectExplodeBtn?.setAttribute('aria-pressed', String(exploded));
    archExplodeBtn?.classList.toggle('active', exploded);
    archExplodeBtn?.setAttribute('aria-pressed', String(exploded));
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

  const setTxt = (nodeId: string, val: string) => {
    const node = document.getElementById(nodeId);
    if (node) node.textContent = val;
  };

  const updateInspectorCards = (id: SubsystemId) => {
    const spec = SUBSYSTEM_SPECS[id];
    archActiveSubsystem = id;
    featureCards.forEach((card, key) => card.classList.toggle('active', key === id));

    setTxt('arch-code', `${spec.code} · ${spec.layerLabel}`);
    setTxt('arch-title', spec.title);
    setTxt('arch-summary', spec.summary);
    setTxt('arch-latency', spec.latency);
    setTxt('arch-verified', formatVerifiedText(spec.verifiedFinding));
    renderApiChips(archInspectorApis, spec.apis);

    setTxt('inspect-sub-code', spec.code);
    setTxt('inspect-sub-latency', spec.latency);
    setTxt('inspect-sub-title', spec.title);
    setTxt('inspect-sub-desc', `${spec.summary} ${spec.verifiedFinding}`);
    renderApiChips(inspectApis, spec.apis);
    inspectNav?.querySelectorAll('button').forEach((btn) => {
      const active = btn.dataset.subId === id;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
  };

  const selectSubsystem = (
    id: SubsystemId | null,
    scope: 'hero' | 'arch' | 'lab' = 'hero',
    focusWorld = true,
  ) => {
    if (!id) {
      if (scope === 'hero') {
        heroFocusedSubsystem = null;
        stageSubcard?.classList.remove('open');
      } else if (scope === 'lab') {
        labFocusedSubsystem = null;
      }
      if (!inspectMode) focusScope = 'none';
      if (focusWorld) world?.focusSubsystem(null);
      return;
    }

    const spec = SUBSYSTEM_SPECS[id];
    focusScope = scope;
    applyMode(spec.mode, false);
    if (focusWorld) world?.focusSubsystem(id);
    updateInspectorCards(id);

    if (scope === 'hero') {
      heroFocusedSubsystem = id;
      if (stageSubcard && stageSubcardTitle && stageSubcardBody) {
        stageSubcardTitle.textContent = `${spec.code} · ${spec.title}`;
        stageSubcardBody.textContent = `${spec.latency} — ${spec.summary}`;
        stageSubcard.classList.add('open');
      }
    } else if (scope === 'lab') {
      labFocusedSubsystem = id;
    }
  };

  document.getElementById('stage-subcard-close')?.addEventListener('click', () => {
    selectSubsystem(null, 'hero', true);
  });

  if (inspectNav) {
    subsystemOrder.forEach((id) => {
      const btn = el('button', 'mode-btn', id.toUpperCase());
      btn.type = 'button';
      btn.dataset.subId = id;
      btn.setAttribute('aria-pressed', 'false');
      btn.addEventListener('click', () => selectSubsystem(id, 'lab', true));
      inspectNav.appendChild(btn);
    });
  }
  updateInspectorCards('cpu');

  // Full-Screen 3D Inspect Lab Toggle (with clean state snapshot/restore)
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
    window.requestAnimationFrame(() => world?.forceFrameSync());
  });

  let lastTriggerBeforeInspect: HTMLElement | null = null;
  let preLabState: {
    mode: SentinelMode;
    heroSub: SubsystemId | null;
    focusScope: 'none' | 'hero' | 'arch' | 'lab';
  } | null = null;

  const setInspectMode = (enabled: boolean, trigger?: HTMLElement | null, targetSub?: SubsystemId) => {
    if (enabled && (!webglAvailable || !world)) return;

    inspectMode = enabled;
    document.body.classList.toggle('inspect-active', enabled);

    if (enabled) {
      lastTriggerBeforeInspect = trigger ?? (document.activeElement as HTMLElement | null);
      preLabState = {
        mode: currentMode,
        heroSub: heroFocusedSubsystem,
        focusScope,
      };
      closeMobileDrawer();
      setInspectCardCollapsed(window.innerWidth <= 960 || window.innerHeight <= 600);
      world?.setInspectMode(true);
      const initialSub = targetSub ?? heroFocusedSubsystem ?? archActiveSubsystem ?? 'cpu';
      selectSubsystem(initialSub, 'lab', true);
      window.setTimeout(() => {
        document.getElementById('inspect-exit-btn')?.focus();
      }, 40);
    } else {
      world?.setInspectMode(false);
      labFocusedSubsystem = null;
      const prev = preLabState;
      preLabState = null;
      if (prev) {
        focusScope = prev.focusScope === 'lab' ? 'none' : prev.focusScope;
        heroFocusedSubsystem = prev.heroSub;
        if (prev.heroSub) {
          selectSubsystem(prev.heroSub, 'hero', true);
        } else {
          stageSubcard?.classList.remove('open');
          world?.focusSubsystem(null, true);
          applyMode(prev.mode);
        }
      } else {
        world?.focusSubsystem(null, true);
      }
      lastTriggerBeforeInspect?.focus();
    }
  };

  document.getElementById('nav-lab-btn')?.addEventListener('click', (e) => setInspectMode(true, e.currentTarget as HTMLElement));
  document.getElementById('hero-lab-btn')?.addEventListener('click', (e) => setInspectMode(true, e.currentTarget as HTMLElement));
  document.getElementById('stage-expand-btn')?.addEventListener('click', (e) => setInspectMode(true, e.currentTarget as HTMLElement));
  document.getElementById('drawer-lab-btn')?.addEventListener('click', (e) => setInspectMode(true, e.currentTarget as HTMLElement));
  document
    .getElementById('arch-focus-3d')
    ?.addEventListener('click', (e) => setInspectMode(true, e.currentTarget as HTMLElement, archActiveSubsystem));
  document.getElementById('inspect-exit-btn')?.addEventListener('click', () => setInspectMode(false));

  // Auto-Orbit Toggle in 3D Lab
  orbitBtn?.addEventListener('click', () => {
    if (!world) return;
    const next = !world.getAutoRotate();
    world.setAutoRotate(next);
    syncOrbitButton(next);
  });

  // Zoom & Camera Reset Controls
  document.getElementById('stage-zoom-in')?.addEventListener('click', () => world?.zoomBy(-0.85));
  document.getElementById('stage-zoom-out')?.addEventListener('click', () => world?.zoomBy(0.85));
  document.getElementById('inspect-zoom-in')?.addEventListener('click', () => world?.zoomBy(-0.95));
  document.getElementById('inspect-zoom-out')?.addEventListener('click', () => world?.zoomBy(0.95));

  const resetAllCamera = () => {
    syncExplode(false);
    heroFocusedSubsystem = null;
    labFocusedSubsystem = null;
    focusScope = 'none';
    stageSubcard?.classList.remove('open');
    applyMode('overview');
    world?.setAutoRotate(true);
    syncOrbitButton(true);
    world?.resetCamera();
  };
  document.getElementById('stage-reset-btn')?.addEventListener('click', resetAllCamera);
  document.getElementById('inspect-reset-btn')?.addEventListener('click', resetAllCamera);

  // Quality Selector Cycling (Auto -> High -> Eco -> Auto)
  const qualityBtn = document.getElementById('inspect-quality-btn');
  const syncQualityButtonLabel = (mode: QualityMode) => {
    if (!qualityBtn) return;
    qualityBtn.textContent = `Quality: ${mode === 'auto' ? 'Auto' : mode === 'high' ? 'High' : 'Eco'}`;
  };
  syncQualityButtonLabel(world?.getQualityMode() ?? 'auto');
  qualityBtn?.addEventListener('click', () => {
    if (!world) return;
    const cur = world.getQualityMode();
    const next: QualityMode = cur === 'auto' ? 'high' : cur === 'high' ? 'eco' : 'auto';
    world.setQualityMode(next);
    syncQualityButtonLabel(next);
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
  mobileMenuBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = mobileDrawer?.classList.toggle('open') ?? false;
    mobileDrawer?.setAttribute('aria-hidden', String(!isOpen));
    mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
  });
  mobileDrawer?.querySelectorAll('a').forEach((link) => {
    link.addEventListener('click', closeMobileDrawer);
  });
  document.addEventListener('click', (e) => {
    if (!mobileDrawer?.classList.contains('open')) return;
    const target = e.target as Node | null;
    if (target && !mobileDrawer.contains(target) && target !== mobileMenuBtn && !mobileMenuBtn?.contains(target)) {
      closeMobileDrawer();
    }
  });
  window.addEventListener('resize', () => {
    syncViewportWidthVar();
    syncPinLabels();
    if (window.innerWidth > 960) closeMobileDrawer();
    if (inspectMode) {
      setInspectCardCollapsed(window.innerWidth <= 960 || window.innerHeight <= 600);
    }
  });

  // Initialize word reveals early so handleScroll & anchor navigation can reveal headings deterministically
  const wordReveals = initWordReveals(root, reducedMotion || shotIndex !== null);

  // =========================================================
  // Smooth Scroll Act Choreography, Progress & Nav Highlight
  // =========================================================
  const actRail = document.getElementById('act-rail');
  const actButtons: HTMLButtonElement[] = [];
  if (actRail) {
    ACT_CHAPTERS.forEach((act, idx) => {
      const btn = el('button', `act-dot${idx === 0 ? ' active' : ''}`);
      btn.type = 'button';
      btn.setAttribute('aria-label', `Jump to ${act.label}`);
      btn.append(el('span', 'tnum', `${act.code} ${act.label}`), el('i'));
      btn.addEventListener('click', () => {
        const targetEl = document.getElementById(act.id);
        wordReveals.revealWithin(targetEl);
        targetEl?.scrollIntoView({ behavior: 'smooth' });
      });
      actRail.appendChild(btn);
      actButtons.push(btn);
    });
  }

  root.querySelectorAll<HTMLAnchorElement>('a[href^="#"]').forEach((anchor) => {
    anchor.addEventListener('click', () => {
      const id = anchor.getAttribute('href')?.slice(1);
      if (id) {
        wordReveals.revealWithin(document.getElementById(id));
      }
    });
  });

  const navLinks = Array.from(document.querySelectorAll<HTMLAnchorElement>('#nav-links a'));
  const sectionEls = Array.from(document.querySelectorAll<HTMLElement>('section[data-act]'));
  const scrollProgressBar = document.getElementById('scroll-progress');

  const handleScroll = () => {
    if (mobileDrawer?.classList.contains('open')) {
      closeMobileDrawer();
    }

    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    const progress = Math.min(1, Math.max(0, window.scrollY / maxScroll));
    if (scrollProgressBar) {
      scrollProgressBar.style.transform = `scaleX(${progress.toFixed(4)})`;
    }

    let currentAct = 0;
    const probeY = window.innerHeight * 0.36;
    const tops = sectionEls.map((sec) => sec.getBoundingClientRect().top);
    for (let i = 0; i < tops.length; i += 1) {
      if (tops[i]! <= probeY) {
        currentAct = i;
      }
    }

    // Continuous fractional act interpolation for fluid Three.js scroll choreography
    let actFloat = currentAct;
    if (currentAct < tops.length - 1) {
      const span = Math.max(1, tops[currentAct + 1]! - tops[currentAct]!);
      const frac = Math.min(1, Math.max(0, (probeY - tops[currentAct]!) / span));
      actFloat = currentAct + frac;
    }

    // Release temporary Hero/Arch pin locks smoothly when scrolling to another section
    if (!inspectMode) {
      if (focusScope === 'hero' && currentAct >= 1) {
        heroFocusedSubsystem = null;
        focusScope = 'none';
        stageSubcard?.classList.remove('open');
        world?.focusSubsystem(null, false);
      } else if (focusScope === 'arch' && currentAct !== 1) {
        focusScope = 'none';
        world?.focusSubsystem(null, false);
      }
    }

    actButtons.forEach((b, i) => b.classList.toggle('active', i === currentAct));
    const activeSectionId = sectionEls[currentAct]?.id;
    navLinks.forEach((link) => {
      const targetHash = link.getAttribute('href')?.slice(1);
      link.classList.toggle('active', Boolean(activeSectionId && targetHash === activeSectionId));
    });

    wordReveals.revealVisible();
    world?.setScrollState(progress, actFloat);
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
      card.addEventListener('click', () => selectSubsystem(f.id, 'arch', true));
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
      if (userTriggered && !inspectMode) {
        heroFocusedSubsystem = null;
        focusScope = 'none';
        stageSubcard?.classList.remove('open');
        world?.focusSubsystem(null, false);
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

  window.addEventListener('keydown', (e) => {
    if (lightbox?.classList.contains('open')) {
      if (e.key === 'Escape') closeLightbox();
      else if (e.key === 'ArrowLeft') showLightboxAt(lightboxIndex - 1);
      else if (e.key === 'ArrowRight') showLightboxAt(lightboxIndex + 1);
      return;
    }

    if (inspectMode) {
      if (e.key === 'Escape') {
        setInspectMode(false);
        return;
      }
      if (e.key === 'e' || e.key === 'E') {
        syncExplode(!exploded);
        return;
      }
      if (e.key === 'r' || e.key === 'R') {
        resetAllCamera();
        return;
      }
      if (e.key === 'o' || e.key === 'O') {
        orbitBtn?.click();
        return;
      }
      if (e.key === '+' || e.key === '=') {
        world?.zoomBy(-0.95);
        return;
      }
      if (e.key === '-' || e.key === '_') {
        world?.zoomBy(0.95);
        return;
      }
      const digit = Number(e.key);
      if (digit >= 1 && digit <= subsystemOrder.length) {
        selectSubsystem(subsystemOrder[digit - 1]!, 'lab', true);
        return;
      }
    }

    if (e.key === 'Escape') {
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
        showLightboxAt(idx, true);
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
      chip.setAttribute('aria-pressed', String(s.name === activeScreenName));
      const name = el('strong', undefined, s.name);
      chip.append(name, document.createTextNode(` · ${s.route}`));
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

  const wireCopy = (button: HTMLElement | null, getText: () => string, defaultLabel: string) => {
    if (!button) return;
    const isScript = defaultLabel.includes('Script');
    let resetTimer: number | undefined;
    const setIdle = () => {
      button.textContent = ` ${defaultLabel}`;
      button.prepend(createElement(isScript ? Terminal : Copy, { size: 12 }));
    };
    setIdle();
    button.addEventListener('click', () => {
      void copyTextSafely(getText()).then((copied) => {
        if (!copied) return;
        if (resetTimer !== undefined) window.clearTimeout(resetTimer);
        button.textContent = '';
        button.append(createElement(Check, { size: 12 }), document.createTextNode(' Copied'));
        resetTimer = window.setTimeout(() => {
          setIdle();
          resetTimer = undefined;
        }, 1600);
      });
    });
  };
  wireCopy(copyCodeBtn, () => QUICKSTART_TABS[activeTab].code, 'Copy Script');
  wireCopy(copyShaBtn, () => document.getElementById('dl-sha')?.textContent ?? DEFAULT_RELEASE.sha256, 'Copy SHA');

  // Deterministic ?shot=<0..5> Framing (with layout-settled rAF re-apply)
  if (shotIndex !== null) {
    const applyShotJump = () => {
      const targetSection = sectionEls[shotIndex];
      if (!targetSection) return;
      const prevBehavior = document.documentElement.style.scrollBehavior;
      document.documentElement.style.scrollBehavior = 'auto';
      const top =
        shotIndex === 0
          ? 0
          : Math.max(0, Math.round(window.scrollY + targetSection.getBoundingClientRect().top - 62));
      window.scrollTo({ top, behavior: 'instant' as ScrollBehavior });
      document.documentElement.scrollTop = top;
      handleScroll();
      world?.forceFrameSync();
      document.documentElement.style.scrollBehavior = prevBehavior;
    };

    applyShotJump();
    window.requestAnimationFrame(() => {
      applyShotJump();
    });
    dismissPreloader(true);
  }

  // Hydrate latest release info dynamically from GitHub Releases API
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
