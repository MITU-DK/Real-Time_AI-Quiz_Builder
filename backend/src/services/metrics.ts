// In-process counters for game health. They answer "is anything stalling, retrying or failing?"
// without logging participant data. Counters reset when the process restarts.

type Timing = { count: number; totalMs: number; maxMs: number };

const counters = new Map<string, number>();
const gauges = new Map<string, number>();
const timings = new Map<string, Timing>();

export const increment = (name: string, by = 1) => { counters.set(name, (counters.get(name) ?? 0) + by); };

export const setGauge = (name: string, value: number) => { gauges.set(name, value); };

export const observe = (name: string, ms: number) => {
  const t = timings.get(name) ?? { count: 0, totalMs: 0, maxMs: 0 };
  t.count++; t.totalMs += ms; t.maxMs = Math.max(t.maxMs, ms);
  timings.set(name, t);
};

export const snapshot = () => ({
  counters: Object.fromEntries(counters),
  gauges: Object.fromEntries(gauges),
  timings: Object.fromEntries([...timings].map(([name, t]) =>
    [name, { count: t.count, avgMs: Math.round(t.totalMs / t.count), maxMs: Math.round(t.maxMs) }])),
});

export const resetMetrics = () => { counters.clear(); gauges.clear(); timings.clear(); };

const promName = (name: string) => `quizarena_${name.replace(/[^a-zA-Z0-9_]/g, '_')}`;

// The same numbers in Prometheus text exposition format, for a scraper. Timings become a summary (count and sum,
// so an average can be graphed) plus a separate gauge for the largest observation.
export const prometheusText = (): string => {
  const lines: string[] = [];
  for (const [name, value] of counters) {
    lines.push(`# TYPE ${promName(name)}_total counter`, `${promName(name)}_total ${value}`);
  }
  for (const [name, value] of gauges) {
    lines.push(`# TYPE ${promName(name)} gauge`, `${promName(name)} ${value}`);
  }
  for (const [name, t] of timings) {
    const base = promName(name);
    lines.push(`# TYPE ${base} summary`, `${base}_count ${t.count}`, `${base}_sum ${Math.round(t.totalMs)}`,
      `# TYPE ${base}_max gauge`, `${base}_max ${Math.round(t.maxMs)}`);
  }
  return lines.join('\n') + '\n';
};
