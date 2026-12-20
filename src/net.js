/**
 * Polite fetch: every request has a timeout, and requests to the same host
 * start at least `minGapMs` apart. The public OSM-run servers we still lean on
 * (Nominatim, OSRM, Valhalla) ask for at most one request a second.
 */
const lastStart = new Map();
const chains = new Map();

export async function politeFetch(url, options = {}, { timeoutMs = 20000, minGapMs = 1000 } = {}) {
  const host = new URL(url, globalThis.location?.href).host;
  const prev = chains.get(host) || Promise.resolve();
  const turn = prev.then(async () => {
    const wait = (lastStart.get(host) || 0) + minGapMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastStart.set(host, Date.now());
  });
  chains.set(host, turn);
  await turn;

  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
  } catch (err) {
    if (err?.name === 'TimeoutError') {
      throw new Error(`${host} did not answer within ${Math.round(timeoutMs / 1000)} s`);
    }
    throw err;
  }
}
