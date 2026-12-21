import { GameNamespace, GameOverPayload, HeistEndPayload, LeaderboardEntry, OwnPlace, QuestionEndPayload, TeamsPayload } from '../types';
import { hostRoom } from './presence';

// Who gets which part of the standings. The host screens need every player; a player's screen shows the top five and
// their own place. Sending everyone the full list made one round of a 1,000 player game about 94 MB.

type Full = { question_end: QuestionEndPayload; heist_end: HeistEndPayload; game_over: GameOverPayload; teams_updated: TeamsPayload };
export type PersonalEvent = keyof Full;

const TOP = 5;

// The part of ranked standings one player needs: the top rows and their own, and their place in the whole list.
export function placeOf<T extends LeaderboardEntry>(standings: T[], playerId: number, rankOf = ranks(standings)): { rows: T[]; you: OwnPlace } {
  const position = rankOf.get(playerId);
  const rows = standings.slice(0, TOP);
  if (position !== undefined && position >= TOP) rows.push(standings[position]);
  return { rows, you: { rank: position === undefined ? null : position + 1, players: standings.length } };
}

const ranks = (standings: LeaderboardEntry[]) => new Map(standings.map((row, position) => [row.playerId, position]));

// Prepares an event once and returns the version of any one player.
function versions<E extends PersonalEvent>(event: E, payload: Full[E]): (playerId: number) => Full[E] {
  if (event === 'teams_updated') {
    const { teamCount, assignments } = payload as TeamsPayload;
    const teamOf = new Map(assignments.map(a => [a.playerId, a]));
    return playerId => ({ teamCount, assignments: teamOf.has(playerId) ? [teamOf.get(playerId)!] : [] }) as Full[E];
  }
  if (event === 'game_over') {
    const { finalLeaderboard, ...rest } = payload as GameOverPayload;
    const rankOf = ranks(finalLeaderboard);
    return playerId => {
      const { rows, you } = placeOf(finalLeaderboard, playerId, rankOf);
      return { ...rest, finalLeaderboard: rows, you } as Full[E];
    };
  }
  const { leaderboard, ...rest } = payload as QuestionEndPayload | HeistEndPayload;
  const rankOf = ranks(leaderboard);
  const nameOf = (id: number) => ({ playerId: id, nickname: leaderboard[rankOf.get(id) ?? -1]?.nickname ?? '' });
  return playerId => {
    const { rows, you } = placeOf(leaderboard, playerId, rankOf);
    if (!('moves' in rest)) return { ...rest, leaderboard: rows, you } as Full[E];
    // A player hears about their own theft and who robbed them, with the names that go with it.
    const moves = rest.moves.filter(m => m.playerId === playerId || m.victimId === playerId);
    const people = moves.flatMap(m => (m.playerId === playerId ? m.victimId ?? [] : m.playerId)).map(nameOf);
    return { ...rest, leaderboard: rows, you, moves, people } as Full[E];
  };
}

// Sends each player connected to this server their own version.
export function sendToLocalPlayers<E extends PersonalEvent>(namespace: GameNamespace, pin: string, event: E, payload: Full[E]) {
  const versionFor = versions(event, payload);
  for (const socketId of namespace.adapter.rooms.get(pin) ?? []) {
    const player = namespace.sockets.get(socketId)?.data.playerSession;
    if (player?.pin !== pin) continue; // a host screen is in this room too
    // `local`: this server has the connection, so the message need not travel through Redis.
    (namespace.local.to(socketId) as unknown as { emit(event: PersonalEvent, data: unknown): void }).emit(event, versionFor(player.playerId));
  }
}

const RELAY = 'send_to_players';
type Relay = { serverSideEmit(name: typeof RELAY, pin: string, event: PersonalEvent, payload: unknown): void };
type RelayListener = { on(name: typeof RELAY, listener: (pin: string, event: PersonalEvent, payload: never) => void): void };

// The full version to the host screens, and to every player their own. Other servers get the full version once and send
// it on to the players connected to them.
export function announce<E extends PersonalEvent>(namespace: GameNamespace, pin: string, event: E, payload: Full[E]) {
  (namespace.to(hostRoom(pin)) as unknown as { emit(event: PersonalEvent, data: unknown): void }).emit(event, payload);
  sendToLocalPlayers(namespace, pin, event, payload);
  (namespace as unknown as Relay).serverSideEmit(RELAY, pin, event, payload);
}

export const listenForAnnouncements = (namespace: GameNamespace) =>
  (namespace as unknown as RelayListener).on(RELAY, (pin, event, payload) => sendToLocalPlayers(namespace, pin, event, payload));
