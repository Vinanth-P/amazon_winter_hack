// One request at a time per feed. A write needs a fresh read even if an older
// poll was already in flight. Stagger tabs so their retries don't hit together.
export function poll(load: () => Promise<void | false>, period: number, spread = 0) {
  let timer = 0, failures = 0, stopped = false;
  let pending: Promise<void | false> | undefined;
  function schedule(delay: number) {
    window.clearTimeout(timer);
    timer = window.setTimeout(refresh, delay);
  }
  async function refresh() {
    if (pending) await pending;
    if (stopped) return;
    // A second caller waiting for the old poll can share this new result.
    if (pending) { await pending; return; }
    window.clearTimeout(timer);
    const started = Date.now();
    pending = load().catch(() => false as const);
    const result = await pending;
    pending = undefined;
    if (stopped) return;
    failures = result === false ? Math.min(failures + 1, 2) : 0;
    const interval = Math.max(document.hidden ? 12000 : 0, Math.min(period * 2 ** failures, 30000));
    const elapsed = failures ? 0 : Date.now() - started;
    schedule(Math.max(500, interval * (0.92 + Math.random() * 0.16) - elapsed));
  }
  function resume() {
    if (!document.hidden && !pending) {
      failures = 0;
      schedule(Math.random() * spread);
    }
  }
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("online", resume);
  if (spread) schedule(Math.random() * spread);
  else void refresh();
  return {
    refresh,
    stop() {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    },
  };
}
