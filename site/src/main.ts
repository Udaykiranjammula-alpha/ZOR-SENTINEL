import './styles/main.css';
import {
  Check,
  Copy,
  Cpu,
  Download,
  ExternalLink,
  HardDrive,
  Monitor,
  Network,
  ShieldCheck,
  Sparkles,
  Terminal,
  Thermometer,
  X,
} from 'lucide';
import { createElement } from 'lucide';
import {
  APP_SCREENS,
  CORE_FEATURES,
  DEFAULT_RELEASE,
  QUICKSTART_TABS,
  REPO_URL,
  SCREENSHOTS,
  type FeatureSpec,
  type ReleaseInfo,
} from './data/content';
import { SentinelScene, type SentinelMode } from './three/SentinelScene';

const MODE_LABELS: Record<SentinelMode, { label: string; status: string }> = {
  overview: { label: 'Overview', status: 'Telemetry Core · 1s WebSocket Stream' },
  compute: { label: 'CPU / GPU Core', status: 'Compute Layer · PDH + DXGI + NVML' },
  thermal: { label: 'Thermal & NVMe', status: 'Thermal Layer · IOCTL 51 + ACPI + LHM' },
  security: { label: 'Local Shield', status: 'Boundary · 127.0.0.1 + Argon2id + Tailscale' },
};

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

function buildApp(): void {
  const root = document.getElementById('app');
  if (!root) return;

  root.innerHTML = `
    <header class="shell-nav">
      <div class="container nav-inner">
        <a href="#top" class="brand">
          <span class="brand-mark" id="nav-logo"></span>
          <span>ZOR Sentinel</span>
        </a>
        <nav class="nav-links" aria-label="Site sections">
          <a href="#features">Architecture</a>
          <a href="#gallery">Live Screens</a>
          <a href="#download">Download</a>
        </nav>
        <div class="nav-actions">
          <a class="btn" href="${REPO_URL}" target="_blank" rel="noopener noreferrer" id="nav-github">GitHub</a>
          <a class="btn btn-primary" href="${DEFAULT_RELEASE.downloadUrl}" id="nav-download">Download ${DEFAULT_RELEASE.version}</a>
        </div>
      </div>
    </header>

    <main id="top">
      <section class="hero">
        <div class="container hero-grid">
          <div>
            <div class="eyebrow">
              <span class="eyebrow-dot" aria-hidden="true"></span>
              <span>Windows 10 / 11 x64 · Open Source MIT · Zero AI Bloat</span>
            </div>
            <h1 class="hero-title">Precision hardware telemetry, built natively for Windows.</h1>
            <p class="hero-sub">
              Inspect live CPU clocks, hybrid Intel/AMD/NVIDIA GPU VRAM, NVMe IOCTL temperatures, Wi-Fi link metrics,
              dual-battery wear, and safe process control from one local-first dashboard—with an interactive Three.js 3D hardware view right here on the web.
            </p>
            <div class="hero-cta-row">
              <a class="btn btn-accent" href="${DEFAULT_RELEASE.downloadUrl}" id="hero-download">
                <span>Download Portable ZIP (<span id="hero-version">${DEFAULT_RELEASE.version}</span> · <span id="hero-size">${DEFAULT_RELEASE.sizeLabel}</span>)</span>
              </a>
              <a class="btn" href="#gallery">Explore 15 Screens</a>
              <a class="btn" href="${REPO_URL}/releases" target="_blank" rel="noopener noreferrer">All Releases</a>
            </div>
            <div class="hero-meta">
              <span><strong style="color:var(--ink)">100%</strong> Offline telemetry engine</span>
              <span><strong style="color:var(--ink)">0</strong> Python/Node installs required in Portable ZIP</span>
              <span><strong style="color:var(--ink)">127.0.0.1</strong> Private Tailscale-ready remote control</span>
            </div>
          </div>

          <div class="stage-wrap" aria-label="Interactive Three.js 3D hardware monitor showcase">
            <div class="stage-caption">
              <span class="pill tnum" id="stage-status">${MODE_LABELS.overview.status}</span>
              <span class="pill tnum">Three.js WebGL</span>
            </div>
            <div class="stage-hud">
              <div class="mode-bar" role="group" aria-label="3D core inspection modes" id="mode-buttons"></div>
              <span class="stage-hint">Drag to orbit · Move cursor to tilt</span>
            </div>
          </div>
        </div>
      </section>

      <section class="band" id="features">
        <div class="container">
          <div class="section-head">
            <div>
              <h2 class="section-title">Engineered from Windows kernel APIs up</h2>
              <p class="section-desc">
                FastAPI + Uvicorn backend polling real Win32, PDH, WMI, DXGI, NVML, and LibreHardwareMonitor sensors on a single origin with honest unavailable states.
              </p>
            </div>
          </div>
          <div class="bento-grid" id="features-grid"></div>
        </div>
      </section>

      <section class="band" id="gallery">
        <div class="container">
          <div class="section-head">
            <div>
              <h2 class="section-title">15 live views in Light and Dark appearance</h2>
              <p class="section-desc">
                Captured directly from ZOR Sentinel running on Windows 11. Click any screen to inspect full resolution.
              </p>
            </div>
          </div>
          <div class="gallery-grid" id="gallery-grid"></div>
          <div class="screens-cloud" id="screens-cloud" aria-label="All 15 application screens"></div>
        </div>
      </section>

      <section class="band" id="download">
        <div class="container">
          <div class="section-head">
            <div>
              <h2 class="section-title">Download & run on any Windows laptop</h2>
              <p class="section-desc">
                Ships as a self-contained portable Windows x64 package (embedded Python 3.12 + pre-built UI + system tray) or straight from GitHub source.
              </p>
            </div>
          </div>

          <div class="download-box">
            <div>
              <h3 style="margin:0 0 8px;font-size:18px;">ZOR Sentinel <span id="dl-version">${DEFAULT_RELEASE.version}</span></h3>
              <p style="margin:0 0 18px;font-size:13px;color:var(--ink-muted);">
                Built for Intel Core / Ultra, AMD Ryzen, NVIDIA GeForce RTX, AMD Radeon, single/dual batteries, NVMe/SATA drives, and standard or elevated sessions.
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
                <button type="button" class="btn" style="height:26px;padding:0 9px;font-size:11px;margin-left:auto;" id="copy-sha-btn">
                  Copy SHA
                </button>
              </div>
            </div>

            <div>
              <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
                <div class="tab-bar" role="tablist" aria-label="Launch instructions" id="quickstart-tabs"></div>
                <button type="button" class="btn" style="height:30px;padding:0 10px;font-size:11px;margin-bottom:12px;" id="copy-code-btn">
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
          <a href="${REPO_URL}/blob/main/docs/PACKAGING.md" target="_blank" rel="noopener noreferrer">Packaging Guide</a>
          <a href="${REPO_URL}/actions" target="_blank" rel="noopener noreferrer">GitHub Actions CI</a>
        </div>
      </div>
    </footer>

    <div class="lightbox" id="lightbox" role="dialog" aria-modal="true" aria-label="Screenshot preview">
      <div class="lightbox-inner">
        <div class="lightbox-bar">
          <strong id="lightbox-title">Preview</strong>
          <button type="button" class="btn" style="height:28px;padding:0 9px;" id="lightbox-close" aria-label="Close preview"></button>
        </div>
        <img id="lightbox-img" alt="ZOR Sentinel screenshot preview" />
      </div>
    </div>
  `;

  // Inject crisp Lucide icons into header/buttons
  const logoEl = document.getElementById('nav-logo');
  if (logoEl) logoEl.appendChild(createElement(ShieldCheck, { size: 17, 'stroke-width': 2.1 }));

  const heroDl = document.getElementById('hero-download');
  if (heroDl) heroDl.prepend(createElement(Download, { size: 15 }));

  const dlPrimary = document.getElementById('dl-primary');
  if (dlPrimary) dlPrimary.prepend(createElement(Download, { size: 15 }));

  const navGh = document.getElementById('nav-github');
  if (navGh) navGh.appendChild(createElement(ExternalLink, { size: 13 }));

  const lbClose = document.getElementById('lightbox-close');
  if (lbClose) lbClose.appendChild(createElement(X, { size: 14 }));

  // Mount interactive Three.js canvas cleanly with graceful WebGL fallback
  const stageContainer = document.querySelector<HTMLElement>('.stage-wrap');
  const stageStatus = document.getElementById('stage-status');
  const modeButtonsWrap = document.getElementById('mode-buttons');
  let scene: SentinelScene | null = null;

  if (stageContainer) {
    try {
      scene = new SentinelScene(stageContainer);
      const canvas = stageContainer.querySelector('canvas');
      if (canvas) stageContainer.prepend(canvas);
    } catch {
      const fallback = el('div', 'pill', 'Interactive 3D view requires WebGL support');
      fallback.style.position = 'absolute';
      fallback.style.top = '50%';
      fallback.style.left = '50%';
      fallback.style.transform = 'translate(-50%, -50%)';
      stageContainer.appendChild(fallback);
    }
  }

  let currentMode: SentinelMode = 'overview';
  if (modeButtonsWrap) {
    (Object.keys(MODE_LABELS) as SentinelMode[]).forEach((modeKey) => {
      const btn = el('button', `mode-btn${modeKey === currentMode ? ' active' : ''}`, MODE_LABELS[modeKey].label);
      btn.type = 'button';
      btn.addEventListener('click', () => {
        currentMode = modeKey;
        Array.from(modeButtonsWrap.children).forEach((c) => c.classList.remove('active'));
        btn.classList.add('active');
        if (stageStatus) stageStatus.textContent = MODE_LABELS[modeKey].status;
        scene?.setMode(modeKey);
      });
      modeButtonsWrap.appendChild(btn);
    });
  }

  window.addEventListener(
    'scroll',
    () => {
      const ratio = Math.min(1, window.scrollY / 900);
      scene?.setScrollRatio(ratio);
    },
    { passive: true },
  );

  // Populate core capability cards
  const featuresGrid = document.getElementById('features-grid');
  if (featuresGrid) {
    CORE_FEATURES.forEach((f) => {
      const card = el('article', 'card');
      const iconBox = el('div', 'card-icon');
      iconBox.appendChild(renderIconSvg(f.icon));
      const h3 = el('h3', undefined, f.title);
      const p = el('p', undefined, f.detail);
      card.append(iconBox, h3, p);
      featuresGrid.appendChild(card);
    });
  }

  // Populate live screenshots gallery + lightbox
  const galleryGrid = document.getElementById('gallery-grid');
  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightbox-img') as HTMLImageElement | null;
  const lightboxTitle = document.getElementById('lightbox-title');

  const closeLightbox = () => lightbox?.classList.remove('open');
  lbClose?.addEventListener('click', closeLightbox);
  lightbox?.addEventListener('click', (e) => {
    if (e.target === lightbox) closeLightbox();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeLightbox();
  });

  if (galleryGrid) {
    SCREENSHOTS.forEach((shot) => {
      const btn = el('button', 'shot-card');
      btn.type = 'button';
      const img = document.createElement('img');
      img.src = shot.src;
      img.alt = `${shot.title} — ${shot.subtitle}`;
      img.loading = 'lazy';
      const meta = el('div', 'shot-meta');
      const textWrap = el('div');
      textWrap.append(el('strong', undefined, shot.title), el('span', undefined, shot.subtitle));
      const icon = createElement(Sparkles, { size: 14 });
      meta.append(textWrap, icon);
      btn.append(img, meta);
      btn.addEventListener('click', () => {
        if (lightbox && lightboxImg && lightboxTitle) {
          lightboxImg.src = shot.src;
          lightboxImg.alt = shot.title;
          lightboxTitle.textContent = `${shot.title} — ${shot.subtitle}`;
          lightbox.classList.add('open');
        }
      });
      galleryGrid.appendChild(btn);
    });
  }

  // Populate 15 screens badges
  const screensCloud = document.getElementById('screens-cloud');
  if (screensCloud) {
    APP_SCREENS.forEach((s) => {
      const chip = el('div', 'screen-chip');
      const name = el('strong', undefined, s.name);
      chip.append(name, document.createTextNode(` · ${s.scope}`));
      screensCloud.appendChild(chip);
    });
  }

  // Populate Quickstart script tabs & copy buttons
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
      const btn = el('button', `tab-btn${k === activeTab ? ' active' : ''}`, k === 'portable' ? 'Portable ZIP' : k === 'source' ? 'From Source' : 'Tailscale');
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
    button.prepend(createElement(defaultLabel.includes('Script') ? Terminal : Copy, { size: 12 }));
    button.addEventListener('click', () => {
      void navigator.clipboard?.writeText(getText()).then(() => {
        const old = button.textContent;
        button.textContent = '';
        button.append(createElement(Check, { size: 12 }), document.createTextNode(' Copied'));
        setTimeout(() => {
          button.textContent = old ?? defaultLabel;
          button.prepend(createElement(defaultLabel.includes('Script') ? Terminal : Copy, { size: 12 }));
        }, 1600);
      });
    });
  };
  wireCopy(copyCodeBtn, () => QUICKSTART_TABS[activeTab].code, 'Copy Script');
  wireCopy(copyShaBtn, () => document.getElementById('dl-sha')?.textContent ?? DEFAULT_RELEASE.sha256, 'Copy SHA');

  // Hydrate latest release info dynamically from GitHub API when online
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
