import { redis } from '../config/redis';
import { GameNamespace, GameSocket } from '../types';

export const presenceKey = (pin: string) => `room:${pin}:connections`;
// When each player who is away disconnected.
export const leftKey = (pin: string) => `room:${pin}:left`;
export const hostRoom = (pin: string) => `${pin}:host`;

// Presence is rebuilt from live sockets. The expiry only reclaims keys of abandoned rooms.
const PRESENCE_TTL_SECONDS = 24 * 60 * 60;
// A phone that loses its signal for a moment is still playing.
const GONE_AFTER_MS = 10_000;

export async function enterRoom(namespace: GameNamespace, socket: GameSocket,
  membership: { sessionId: number; playerId: number; pin: string }, nickname: string, renamed = false) {
  const { pin, playerId } = membership;
  socket.data.playerSession = membership;
  socket.data.nickname = nickname;
  const added = await redis.hset(presenceKey(pin), String(playerId), socket.id);
  await redis.expire(presenceKey(pin), PRESENCE_TTL_SECONDS);
  await redis.hdel(leftKey(pin), String(playerId));
  if (socket.disconnected) {
    await leaveRoom(namespace, socket);
    return;
  }
  await socket.join(pin);
  // Only the host screens list the players. Telling every player about every other one made a full lobby send N x N messages.
  if (added || renamed) namespace.to(hostRoom(pin)).emit('player_joined', {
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
    redis.call('HSET', KEYS[2], ARGV[1], ARGV[3])
    redis.call('EXPIRE', KEYS[2], ARGV[4])
    return redis.call('HLEN', KEYS[1])
  `, 2, presenceKey(pin), leftKey(pin), playerId, socket.id, Date.now(), PRESENCE_TTL_SECONDS));
  if (count >= 0) namespace.to(hostRoom(pin)).emit('player_left', {
    playerId, nickname: socket.data.nickname ?? '', totalPlayers: count,
  });
}

// The players who have been away long enough that nobody should wait for their answer.
export async function playersGone(pin: string): Promise<number[]> {
  const left = await redis.hgetall(leftKey(pin));
  return Object.entries(left).filter(([, at]) => Date.now() - Number(at) >= GONE_AFTER_MS).map(([playerId]) => Number(playerId));
}
