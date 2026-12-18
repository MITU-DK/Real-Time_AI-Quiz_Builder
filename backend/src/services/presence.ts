import { redis } from '../config/redis';
import { GameNamespace, GameSocket } from '../types';

export const presenceKey = (pin: string) => `room:${pin}:connections`;
export const hostRoom = (pin: string) => `${pin}:host`;

// Presence is rebuilt from live sockets. The expiry only reclaims keys of abandoned rooms.
const PRESENCE_TTL_SECONDS = 24 * 60 * 60;

export async function enterRoom(namespace: GameNamespace, socket: GameSocket,
  membership: { sessionId: number; playerId: number; pin: string }, nickname: string) {
  const { pin, playerId } = membership;
  socket.data.playerSession = membership;
  socket.data.nickname = nickname;
  const added = await redis.hset(presenceKey(pin), String(playerId), socket.id);
  await redis.expire(presenceKey(pin), PRESENCE_TTL_SECONDS);
  if (socket.disconnected) {
    await leaveRoom(namespace, socket);
    return;
  }
  await socket.join(pin);
  if (added) namespace.to(pin).emit('player_joined', {
    playerId, nickname, totalPlayers: await redis.hlen(presenceKey(pin)),
  });
}

export async function leaveRoom(namespace: GameNamespace, socket: GameSocket) {
  const member = socket.data.playerSession;
  if (!member) return;
  const { pin, playerId } = member;
  const count = Number(await redis.eval(`
    if redis.call('HGET', KEYS[1], ARGV[1]) ~= ARGV[2] then return -1 end
    redis.call('HDEL', KEYS[1], ARGV[1])
    return redis.call('HLEN', KEYS[1])
  `, 1, presenceKey(pin), playerId, socket.id));
  if (count >= 0) namespace.to(pin).emit('player_left', {
    playerId, nickname: socket.data.nickname ?? '', totalPlayers: count,
  });
}
