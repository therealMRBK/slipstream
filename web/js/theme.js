// Theme: stored per device. "auto" follows the OS.
const KEY = 'slipstream.theme';
export const getTheme = () => { try { return localStorage.getItem(KEY) || 'auto'; } catch { return 'auto'; } };
export function setTheme(v) {
  try { if (v === 'auto') localStorage.removeItem(KEY); else localStorage.setItem(KEY, v); } catch { /* storage may be blocked */ }
  applyTheme();
}
export const effective = () => { const th = getTheme(); return th === 'auto' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : th; };
export function applyTheme() {
  const th = getTheme();
  if (th === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = th;
  const color = effective() === 'dark' ? '#0d0e10' : '#ffffff';
  document.querySelectorAll('meta[name=theme-color]').forEach((m) => m.remove());
  const m = document.createElement('meta'); m.name = 'theme-color'; m.content = color; document.head.append(m);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);
