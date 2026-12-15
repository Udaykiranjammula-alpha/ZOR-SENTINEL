/** Formatting helpers. Tabular numerals are applied by the `.tnum` class. */

const BYTE_UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'] as const;

function stripNegativeZero(text: string): string {
  return text.startsWith('-') && Number(text) === 0 ? text.slice(1) : text;
}

function formatFixed(value: number, digits: number): string {
  const safeDigits = Math.max(0, Math.min(20, Math.trunc(digits)));
  return stripNegativeZero(value.toFixed(safeDigits));
}

function parseDate(value: string | number | null | undefined): Date | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number' && !Number.isFinite(value)) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed || trimmed === '-' || trimmed === '—') return null;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

export function bytes(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return '—';
  if (value < 1) {
    const rounded = Math.round(value);
    return `${rounded === 0 ? 0 : rounded} B`;
  }
  const exponent = Math.min(BYTE_UNITS.length - 1, Math.floor(Math.log(value) / Math.log(1024)));
  const scaled = value / 1024 ** exponent;
  const places = scaled >= 100 || exponent === 0 ? 0 : digits;
  return `${formatFixed(scaled, places)} ${BYTE_UNITS[exponent]}`;
}

export function bytesParts(value: number | null | undefined): { value: string; unit: string } {
  const text = bytes(value);
  const [amount, unit = ''] = text.split(' ');
  return { value: amount ?? '—', unit };
}

export function rate(value: number | null | undefined, digits = 1): string {
  const text = bytes(value, digits);
  return text === '—' ? '—' : `${text}/s`;
}

export function percent(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${formatFixed(value, digits)}%`;
}

export function number(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const safeDigits = Math.max(0, Math.min(20, Math.trunc(digits)));
  const normalized = Number(value.toFixed(safeDigits)) === 0 ? 0 : value;
  return normalized.toLocaleString('en-US', {
    minimumFractionDigits: safeDigits,
    maximumFractionDigits: safeDigits,
  });
}

export function celsius(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${formatFixed(value, digits)}°C`;
}

export function fahrenheit(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return `${formatFixed((value * 9) / 5 + 32, digits)}°F`;
}

export function megahertz(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return '—';
  if (value >= 1000) return `${formatFixed(value / 1000, 2)} GHz`;
  return `${Math.round(value)} MHz`;
}

export function bitRate(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return '—';
  const bits = value * 8;
  if (bits >= 1e9) return `${formatFixed(bits / 1e9, 1)} Gb/s`;
  if (bits >= 1e6) return `${formatFixed(bits / 1e6, 1)} Mb/s`;
  if (bits >= 1e3) return `${formatFixed(bits / 1e3, 0)} kb/s`;
  return `${formatFixed(bits, 0)} b/s`;
}

export function duration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.floor(seconds);
  const days = Math.floor(total / 86400);
  const hours = Math.floor((total % 86400) / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  if (minutes > 0) return `${minutes}m`;
  return `${total}s`;
}

export function clockTime(value: string | number | null | undefined): string {
  const date = parseDate(value);
  if (!date) return '—';
  return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
}

export function dateTime(value: string | number | null | undefined): string {
  const date = parseDate(value);
  if (!date) return '—';
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function ago(timestamp: number | null | undefined, now = Date.now()): string {
  if (timestamp === null || timestamp === undefined || !Number.isFinite(timestamp) || timestamp <= 0) return '—';
  const ref = Number.isFinite(now) ? now : Date.now();
  const delta = Math.max(0, Math.round((ref - timestamp) / 1000));
  if (delta < 2) return 'just now';
  if (delta < 60) return `${delta} s ago`;
  if (delta < 3600) return `${Math.floor(delta / 60)} min ago`;
  if (delta < 86400) return `${Math.floor(delta / 3600)} h ago`;
  return `${Math.floor(delta / 86400)} d ago`;
}

export function bytesShare(value: number | null | undefined, total: number | null | undefined): number | null {
  if (
    value === null ||
    value === undefined ||
    total === null ||
    total === undefined ||
    !Number.isFinite(value) ||
    !Number.isFinite(total) ||
    value < 0 ||
    total <= 0
  ) {
    return null;
  }
  return (value / total) * 100;
}

export function signed(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const text = formatFixed(value, digits);
  return Number(text) > 0 ? `+${text}` : text;
}

/** Null-safe formatters for ECharts axis labels and tooltip `valueFormatter` callbacks. */
export function formatChartBytes(value: unknown, digits = 1): string {
  return bytes(toFiniteNumber(value), digits);
}

export function formatChartRate(value: unknown, digits = 1): string {
  return rate(toFiniteNumber(value), digits);
}

export function formatChartPercent(value: unknown, digits = 1): string {
  return percent(toFiniteNumber(value), digits);
}

export function formatChartCelsius(value: unknown, digits = 1): string {
  return celsius(toFiniteNumber(value), digits);
}
