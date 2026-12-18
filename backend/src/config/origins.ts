export function allowedOrigin(origin: string | undefined) {
  if (origin === undefined) return true;
  const local = process.env.NODE_ENV === 'production' ? [] : ['http://localhost:5173', 'http://127.0.0.1:5173'];
  const configured = (process.env.FRONTEND_ORIGIN ?? '').split(',').map(s => s.trim().replace(/\/$/, ''));
  return [...local, ...configured].includes(origin);
}
