import { GameSocket } from '../types';
import { fitsAnAnswer } from '../schemas/quizValidation';
import { isReaction } from '../config/reactions';

const limits = new Map(Object.entries({
  join_room: 5, rejoin_room: 8, join_as_host: 8, start_game: 5, submit_answer: 30, sync_time: 30, send_reaction: 30, set_teams: 20, move_player: 60, remove_player: 30, close_lobby: 5,
  set_mode: 20, open_chest: 15, steal_from: 30,
}));

const ANSWERED = new Set(['submit_answer', 'open_chest', 'steal_from']); // events that take an acknowledgement
const isIndex = (n: unknown) => Number.isSafeInteger(n) && (n as number) >= 0 && (n as number) < 1000;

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
      case 'set_teams': valid &&= [0, 2, 3, 4].includes(payload.teamCount); break;
      case 'move_player': valid &&= Number.isSafeInteger(payload.playerId) && payload.playerId > 0 &&
        Number.isSafeInteger(payload.teamIndex) && payload.teamIndex >= 0 && payload.teamIndex <= 3; break;
      case 'remove_player': valid &&= Number.isSafeInteger(payload.playerId) && payload.playerId > 0; break;
      case 'set_mode': valid &&= payload.mode === 'classic' || payload.mode === 'heist'; break;
      case 'open_chest': valid &&= isIndex(payload.questionIndex) && [0, 1, 2].includes(payload.box); break;
      case 'steal_from': valid &&= isIndex(payload.questionIndex) && Number.isSafeInteger(payload.playerId) && payload.playerId > 0; break;
      case 'send_reaction': valid &&= isReaction(payload.emoji); break;
      case 'submit_answer': valid &&= isIndex(payload.questionIndex) &&
        fitsAnAnswer(payload); break;
    }
    const argsValid = extra.length === 0 || (ANSWERED.has(event) && extra.length === 1 && typeof extra[0] === 'function');
    if (valid && argsValid) next();
    else socket.emit('error', 'Invalid game request.');
  });
}
