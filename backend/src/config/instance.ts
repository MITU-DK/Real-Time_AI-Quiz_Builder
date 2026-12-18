import os from 'node:os';

// Names this process in logs and in scheduler leases, so a multi-instance deployment can tell
// who did what. Set INSTANCE_ID explicitly (for example backend-1); the default is unique per process.
export const INSTANCE_ID: string = process.env.INSTANCE_ID?.trim() || `${os.hostname()}-${process.pid}`;

const DEFAULT_LEASE_MS = 5000;
const configuredLease = Number(process.env.SCHEDULER_LEASE_MS);

// How long a claimed transition may run before another instance may take it over. It must exceed the
// slowest normal transition; the conditional UPDATEs keep a late takeover harmless.
export const SCHEDULER_LEASE_MS: number =
  Number.isInteger(configuredLease) && configuredLease > 0 ? configuredLease : DEFAULT_LEASE_MS;
