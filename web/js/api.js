// fetch wrapper. 401 sends the user back to the login screen.
export class ApiError extends Error { constructor(status, code) { super(code || String(status)); this.status = status; this.code = code; } }

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

async function call(method, url, body, headers = {}) {
  const res = await fetch(url, {
    method, credentials: 'same-origin', cache: 'no-store',
    headers: body === undefined ? headers : { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    if (res.status === 401 && !url.includes('/auth/login') && !url.includes('/setup/')) onUnauthorized();
    throw new ApiError(res.status, data?.error);
  }
  return data;
}
export const get = (path) => call('GET', '/api/v1/' + path);
export const post = (path, body, headers) => call('POST', '/api/v1/' + path, body ?? {}, headers);

const cache = new Map();
/** query by name; identical requests within 20 s share one answer so quick back/forward navigation stays instant */
export function query(name, params = {}) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') qs.set(k, v instanceof Date ? v.toISOString() : v);
  const key = name + '?' + qs;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < 20000) return hit.p;
  const p = get(`q/${name}?${qs}`);
  cache.set(key, { t: Date.now(), p });
  p.catch(() => cache.delete(key));
  if (cache.size > 60) cache.delete(cache.keys().next().value);
  return p;
}
export const dropCache = () => cache.clear();
