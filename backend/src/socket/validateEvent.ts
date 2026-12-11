import { GameSocket } from '../types';

const limits = new Map(Object.entries({
  join_room: 5, rejoin_room: 8, join_as_host: 8, start_game: 5, submit_answer: 30, sync_time: 30,
}));

export function validateEvents(socket: GameSocket) {
  const counts = new Map<string, number>();
  let resetAt = 0;
  socket.use(([event, payload, ...extra], next) => {
    if (Date.now() >= resetAt) {
      counts.clear();
      resetAt = Date.now() + 10000;
    }
    const limit = limits.get(event);
    if (!limit) return;
    const count = (counts.get(event) ?? 0) + 1;
    counts.set(event, count);
    if (count > limit) {
      if (count === limit + 1) socket.emit('error', 'Too many requests. Try again in a few seconds.');
      return;
    }
    const validPin = typeof payload?.pin === 'string' && /^\d{6}$/.test(payload.pin);
    let valid = validPin;
    switch (event) {
      case 'sync_time': valid = Number.isSafeInteger(payload?.t0); break;
      case 'join_room': valid &&= typeof payload.nickname === 'string' && payload.nickname.trim().length > 0 && payload.nickname.length <= 50 &&
        (payload.resumeToken === undefined || typeof payload.resumeToken === 'string' && /^[a-f0-9]{64}$/.test(payload.resumeToken)); break;
      case 'join_as_host': valid &&= typeof payload.token === 'string' && payload.token.length <= 4096; break;
      case 'rejoin_room': valid &&= Number.isSafeInteger(payload.playerId) && payload.playerId > 0; break;
      case 'submit_answer': valid &&= Number.isSafeInteger(payload.questionIndex) && payload.questionIndex >= 0 &&
        [0, 1, 2, 3].includes(payload.selectedOptionIndex); break;
    }
    const argsValid = extra.length === 0 || (event === 'submit_answer' && extra.length === 1 && typeof extra[0] === 'function');
    if (valid && argsValid) next();
    else socket.emit('error', 'Invalid game request.');
  });
}
