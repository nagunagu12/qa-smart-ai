/* Reproduces intermittent request stalls: keep-alive requests with pauses around the server's
   keep-alive timeout. Every request has a deadline, so a stall is counted, not waited for forever.
   Usage: PROBE_SECONDS=180 PROBE_CLIENTS=4 node stall-probe.js */
const API = process.env.API_URL || 'http://127.0.0.1:8120';
const seconds = Number(process.env.PROBE_SECONDS || 180);
const clients = Number(process.env.PROBE_CLIENTS || 4);
const deadlineMs = Number(process.env.PROBE_DEADLINE_MS || 10000);
const pauses = [0, 50, 500, 2000, 4800, 4900, 5000, 5050, 5100, 5200, 6000];
const stats = { requests: 0, ok: 0, stalled: 0, errors: 0, slow: 0, slowest: 0, stalls: [], slowSamples: [], errorSamples: [] };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function client(id) {
  const end = Date.now() + seconds * 1000;
  let i = 0;
  while (Date.now() < end) {
    const started = Date.now();
    stats.requests++;
    try {
      const response = await fetch(`${API}/health`, { signal: AbortSignal.timeout(deadlineMs) });
      await response.text();
      stats.ok++;
      const took = Date.now() - started;
      stats.slowest = Math.max(stats.slowest, took);
      if (took > 1000) {
        stats.slow++;
        if (stats.slowSamples.length < 20) stats.slowSamples.push({ ms: took, afterPauseMs: i ? pauses[(i - 1 + id) % pauses.length] : 0 });
      }
    } catch (error) {
      if (error.name === 'TimeoutError') {
        stats.stalled++;
        stats.stalls.push({ client: id, request: i, afterPauseMs: pauses[(i + id) % pauses.length], at: new Date().toISOString() });
      } else {
        stats.errors++;
        if (stats.errorSamples.length < 5) stats.errorSamples.push(`${error.name}: ${error.cause?.code || error.message}`);
      }
    }
    await sleep(pauses[(i + id) % pauses.length]);
    i++;
  }
}

(async () => {
  await Promise.all(Array.from({ length: clients }, (_, id) => client(id)));
  console.log(JSON.stringify(stats));
  console.log(`PROBE requests=${stats.requests} ok=${stats.ok} slow_over_1s=${stats.slow} stalled=${stats.stalled} errors=${stats.errors} slowest_ok_ms=${stats.slowest}`);
})();
