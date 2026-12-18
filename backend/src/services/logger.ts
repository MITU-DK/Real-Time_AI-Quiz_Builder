// Structured, privacy-conscious logging.
//
// Every line is one JSON object: { ts, level, event, ...fields }. Routine events carry
// numeric correlation IDs (sessionId, questionIndex, participantId) and never nicknames,
// PINs, resume tokens or individual answers. Errors are reduced to name, message and
// database code, because driver errors can embed row values (for example a nickname in a
// unique-violation detail).

import { INSTANCE_ID } from '../config/instance';

type Level = 'debug' | 'info' | 'warn' | 'error';
type Fields = Record<string, unknown>;

const ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const FORBIDDEN = new Set(['nickname', 'pin', 'password', 'token', 'resumeToken', 'answer', 'selectedOptionIndex', 'email']);

const threshold = (): number => ORDER[(process.env.LOG_LEVEL as Level) in ORDER ? (process.env.LOG_LEVEL as Level) : 'info'];

export const describeError = (error: unknown): Fields => {
  if (!(error instanceof Error)) return { message: String(error).slice(0, 200) };
  const { code, constraint } = error as Error & { code?: unknown; constraint?: unknown };
  return {
    name: error.name, message: error.message.slice(0, 300),
    ...(typeof code === 'string' ? { code } : {}), ...(typeof constraint === 'string' ? { constraint } : {}),
  };
};

const clean = (fields: Fields): Fields => {
  const out: Fields = {};
  for (const [key, value] of Object.entries(fields)) {
    if (FORBIDDEN.has(key)) continue;
    out[key] = key === 'err' ? describeError(value) : value;
  }
  return out;
};

const write = (level: Level, event: string, fields: Fields = {}) => {
  if (ORDER[level] < threshold()) return;
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, instance: INSTANCE_ID, ...clean(fields) });
  (level === 'error' || level === 'warn' ? console.error : console.log)(line);
};

export const logger = {
  debug: (event: string, fields?: Fields) => write('debug', event, fields),
  info: (event: string, fields?: Fields) => write('info', event, fields),
  warn: (event: string, fields?: Fields) => write('warn', event, fields),
  error: (event: string, fields?: Fields) => write('error', event, fields),
};
