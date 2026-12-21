type State = { running: Promise<void>; waiting?: Promise<void> };
const states = new Map<string, State>();

function begin(key: string, state: State, work: () => Promise<void>): Promise<void> {
  state.running = work().finally(() => { if (!state.waiting) states.delete(key); });
  return state.running;
}

// For work that only has to see the latest state, such as counting the answers of a round. At most one run per key is
// active. Callers that arrive during it share one more run, which starts when it ends, so every caller gets a run that
// began after its own change. A thousand answers at once then cost a few counts instead of a thousand.
export function shareRun(key: string, work: () => Promise<void>): Promise<void> {
  const state = states.get(key);
  if (!state) {
    const fresh = {} as State;
    states.set(key, fresh);
    return begin(key, fresh, work);
  }
  state.waiting ??= state.running.catch(() => undefined).then(() => {
    state.waiting = undefined;
    return begin(key, state, work);
  });
  return state.waiting;
}
