import {
  TELEMETRY_PRESETS,
  type WorkloadPreset,
  type WorkloadPresetId,
} from '../data/content';
import type { TelemetryDriveState } from '../three/SentinelWorld';

export interface TelemetrySimController {
  setPreset: (id: WorkloadPresetId) => void;
  dispose: () => void;
}

export function mountTelemetrySimulator(
  container: HTMLElement,
  onDriveChange: (state: TelemetryDriveState, preset: WorkloadPreset, userTriggered: boolean) => void,
): TelemetrySimController {
  let activePresetId: WorkloadPresetId = 'idle';
  const cpuHistory: number[] = Array.from({ length: 28 }, () => TELEMETRY_PRESETS.idle.cpuPercent);
  const tempHistory: number[] = Array.from({ length: 28 }, () => TELEMETRY_PRESETS.idle.gpuTempC);
  let tickPhase = 0;

  container.innerHTML = `
    <div class="sim-head">
      <div>
        <div class="sim-title-row">
          <span class="live-dot" aria-hidden="true"></span>
          <h3>Hardware Telemetry Simulator</h3>
        </div>
        <p class="sim-subtitle">Calibrated to verified Ryzen 7 7435HS + RTX 3050 benchmarks · drives the 3D rig live</p>
      </div>
      <span class="pill tnum" id="sim-badge">${TELEMETRY_PRESETS.idle.badge}</span>
    </div>

    <div class="sim-presets" role="group" aria-label="Workload simulation presets" id="sim-preset-bar"></div>

    <div class="sim-kpis">
      <div class="sim-kpi">
        <span class="sim-kpi-label">CPU Load</span>
        <strong class="sim-kpi-val tnum" id="sim-cpu-val">4%</strong>
        <span class="sim-kpi-sub tnum" id="sim-clock-val">2420 MHz</span>
      </div>
      <div class="sim-kpi">
        <span class="sim-kpi-label">dGPU State</span>
        <strong class="sim-kpi-val tnum" id="sim-gpu-val">3%</strong>
        <span class="sim-kpi-sub tnum" id="sim-gpu-sub">52°C · 4.0 W</span>
      </div>
      <div class="sim-kpi">
        <span class="sim-kpi-label">NVMe IOCTL</span>
        <strong class="sim-kpi-val tnum" id="sim-nvme-val">40°C</strong>
        <span class="sim-kpi-sub tnum">Prop 51 · Healthy</span>
      </div>
      <div class="sim-kpi">
        <span class="sim-kpi-label">Cooling Fan</span>
        <strong class="sim-kpi-val tnum" id="sim-fan-val">18%</strong>
        <span class="sim-kpi-sub tnum" id="sim-fan-sub">Low-noise floor</span>
      </div>
    </div>

    <div class="sim-chart-box" aria-label="Simulated 1-second telemetry waveform">
      <div class="sim-chart-legend">
        <span><i class="leg-dot leg-cpu"></i>CPU Utilization (%)</span>
        <span><i class="leg-dot leg-temp"></i>GPU Thermal (°C)</span>
        <span class="tnum" style="margin-left:auto;color:var(--ink-faint);">1s cadence</span>
      </div>
      <svg id="sim-sparkline" viewBox="0 0 420 96" preserveAspectRatio="none" role="img" aria-label="CPU and thermal telemetry graph">
        <defs>
          <linearGradient id="cpuAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.32" />
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.0" />
          </linearGradient>
        </defs>
        <line x1="0" y1="14" x2="420" y2="14" stroke="rgba(255,255,255,0.08)" stroke-dasharray="2 4" />
        <line x1="0" y1="50" x2="420" y2="50" stroke="rgba(255,255,255,0.08)" stroke-dasharray="2 4" />
        <line x1="0" y1="86" x2="420" y2="86" stroke="rgba(255,255,255,0.08)" stroke-dasharray="2 4" />
        <text x="4" y="11" fill="rgba(154,165,184,0.62)" font-size="8.5" font-family="monospace">100</text>
        <text x="4" y="47" fill="rgba(154,165,184,0.62)" font-size="8.5" font-family="monospace">50</text>
        <text x="4" y="83" fill="rgba(154,165,184,0.62)" font-size="8.5" font-family="monospace">0</text>
        <path id="sim-cpu-area" fill="url(#cpuAreaGrad)" d="" />
        <path id="sim-cpu-line" fill="none" stroke="#38bdf8" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="" />
        <path id="sim-temp-line" fill="none" stroke="#f59e0b" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="" />
      </svg>
    </div>

    <div class="sim-cores-head">
      <span>16 Logical Threads (0–15) · Mirrored on 3D Die Array</span>
      <span class="tnum" id="sim-note" style="color:var(--ink-muted);"></span>
    </div>
    <div class="sim-cores-grid" id="sim-cores-grid" aria-label="16 logical CPU core bars"></div>
  `;

  const presetBar = container.querySelector('#sim-preset-bar');
  const coresGrid = container.querySelector('#sim-cores-grid');
  const coreFills: HTMLElement[] = [];

  if (coresGrid) {
    for (let i = 0; i < 16; i += 1) {
      const cell = document.createElement('div');
      cell.className = 'sim-core-cell';
      const track = document.createElement('div');
      track.className = 'sim-core-track';
      const fill = document.createElement('div');
      fill.className = 'sim-core-fill';
      track.appendChild(fill);
      const lbl = document.createElement('span');
      lbl.className = 'tnum';
      lbl.textContent = String(i);
      cell.append(track, lbl);
      coresGrid.appendChild(cell);
      coreFills.push(fill);
    }
  }

  const presetButtons = new Map<WorkloadPresetId, HTMLButtonElement>();
  if (presetBar) {
    (Object.keys(TELEMETRY_PRESETS) as WorkloadPresetId[]).forEach((pid) => {
      const p = TELEMETRY_PRESETS[pid];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `mode-btn${pid === activePresetId ? ' active' : ''}`;
      btn.setAttribute('aria-pressed', String(pid === activePresetId));
      btn.textContent = p.label;
      btn.addEventListener('click', () => setPreset(pid));
      presetBar.appendChild(btn);
      presetButtons.set(pid, btn);
    });
  }

  const buildPath = (values: number[], maxVal: number): { line: string; area: string } => {
    const w = 420;
    const h = 92;
    const step = w / Math.max(1, values.length - 1);
    const pts = values.map((v, idx) => {
      const x = idx * step;
      const clamped = Math.max(0, Math.min(1, v / maxVal));
      const y = 86 - clamped * 72;
      return [x, y] as const;
    });
    const line = pts.map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
    const area = `${line} L${w},${h} L0,${h} Z`;
    return { line, area };
  };

  const renderSample = (userTriggered = false) => {
    tickPhase += 1;
    const preset = TELEMETRY_PRESETS[activePresetId];
    const jitter = Math.sin(tickPhase * 0.9) * 2.5 + Math.cos(tickPhase * 0.43) * 1.5;
    const cpuLive = Math.max(1, Math.min(100, Math.round(preset.cpuPercent + jitter)));
    const gpuLive = preset.dgpuSleep
      ? 0
      : Math.max(0, Math.min(100, Math.round(preset.gpuPercent + Math.cos(tickPhase * 0.7) * 2)));
    const tempLive = Math.max(35, Math.min(95, Math.round(preset.gpuTempC + Math.sin(tickPhase * 0.4) * 1.2)));

    cpuHistory.push(cpuLive);
    if (cpuHistory.length > 28) cpuHistory.shift();
    tempHistory.push(tempLive);
    if (tempHistory.length > 28) tempHistory.shift();

    const cpuPath = buildPath(cpuHistory, 100);
    const tempPath = buildPath(tempHistory, 100);
    container.querySelector('#sim-cpu-line')?.setAttribute('d', cpuPath.line);
    container.querySelector('#sim-cpu-area')?.setAttribute('d', cpuPath.area);
    container.querySelector('#sim-temp-line')?.setAttribute('d', tempPath.line);

    const setTxt = (sel: string, val: string) => {
      const node = container.querySelector(sel);
      if (node) node.textContent = val;
    };

    setTxt('#sim-badge', preset.badge);
    setTxt('#sim-cpu-val', `${cpuLive}%`);
    setTxt('#sim-clock-val', `${preset.cpuClockMhz} MHz`);
    setTxt('#sim-gpu-val', preset.dgpuSleep ? 'D3cold' : `${gpuLive}%`);
    setTxt('#sim-gpu-sub', preset.dgpuSleep ? 'Asleep · Zero wake' : `${tempLive}°C · ${preset.gpuPowerW.toFixed(1)} W`);
    setTxt('#sim-nvme-val', `${preset.nvmeTempC}°C`);
    setTxt('#sim-fan-val', `${Math.round(preset.fanRpmRatio * 100)}%`);
    setTxt(
      '#sim-fan-sub',
      preset.fanRpmRatio < 0.25 ? 'Low-noise floor' : preset.fanRpmRatio < 0.7 ? 'Balanced ramp' : 'Active exhaust',
    );
    setTxt('#sim-note', preset.note);

    const liveSpread = preset.coreSpread.map((base, idx) => {
      const osc = Math.round(Math.sin(tickPhase * 0.8 + idx * 0.65) * (preset.id === 'idle' ? 2 : 5));
      return Math.max(1, Math.min(100, base + osc));
    });

    coreFills.forEach((fill, idx) => {
      const val = liveSpread[idx] ?? 5;
      const visualPct = Math.max(20, Math.min(100, Math.round(16 + Math.pow(val / 100, 0.72) * 84)));
      fill.style.height = `${visualPct}%`;
      fill.dataset.load = String(val);
      fill.setAttribute('title', `Thread ${idx}: ${val}%`);
      fill.style.background =
        val > 80
          ? 'linear-gradient(180deg, #fbbf24 0%, #d97706 100%)'
          : preset.id === 'compute'
            ? 'linear-gradient(180deg, #7dd3fc 0%, #0284c7 100%)'
            : preset.id === 'battery'
              ? 'linear-gradient(180deg, #c4b5fd 0%, #7c3aed 100%)'
              : 'linear-gradient(180deg, #7dd3fc 0%, #0a84ff 100%)';
    });

    onDriveChange(
      {
        cpuPercent: cpuLive,
        gpuPercent: gpuLive,
        gpuTempC: tempLive,
        nvmeTempC: preset.nvmeTempC,
        fanRpmRatio: preset.fanRpmRatio,
        dgpuSleep: preset.dgpuSleep,
        coreSpread: liveSpread,
      },
      preset,
      userTriggered,
    );
  };

  const setPreset = (id: WorkloadPresetId) => {
    activePresetId = id;
    presetButtons.forEach((btn, key) => {
      const active = key === id;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    renderSample(true);
  };

  renderSample(false);
  const intervalId = window.setInterval(() => renderSample(false), 1000);

  return {
    setPreset,
    dispose: () => {
      window.clearInterval(intervalId);
    },
  };
}
