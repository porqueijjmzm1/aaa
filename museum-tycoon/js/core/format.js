export function money(n, compact = false) {
  if (!Number.isFinite(n)) n = 0;
  const sign = n < 0 ? '−' : '';
  const a = Math.abs(n);
  if (compact) {
    if (a >= 1e9) return `${sign}€${(a / 1e9).toFixed(2)}B`;
    if (a >= 1e6) return `${sign}€${(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)}M`;
    if (a >= 1e4) return `${sign}€${(a / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k`;
  }
  return `${sign}€${Math.round(a).toLocaleString('en-US')}`;
}

export function clock(minutes) {
  const m = ((Math.floor(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  const mm = m % 60;
  return `${String(h).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export const pct = (x, d = 0) => `${(x * 100).toFixed(d)}%`;

export function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Round prices to "human" numbers: 1,234 -> 1,230 ; 48,712 -> 48,700
export function niceRound(n) {
  if (n < 100) return Math.max(1, Math.round(n));
  if (n < 1000) return Math.round(n / 5) * 5;
  if (n < 10000) return Math.round(n / 10) * 10;
  if (n < 100000) return Math.round(n / 100) * 100;
  if (n < 1000000) return Math.round(n / 1000) * 1000;
  return Math.round(n / 10000) * 10000;
}

export function stars(rating) {
  const full = Math.round(rating);
  return '★★★★★'.slice(0, full) + '☆☆☆☆☆'.slice(0, 5 - full);
}

export function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}
