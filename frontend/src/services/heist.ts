import type { HeistMove } from '../types';

// Heist results in words, for the host's running commentary and for each player's own summary.
export const moveLine = ({ nickname, victim, amount }: { nickname: string; victim: string | null; amount: number }) =>
  victim === null ? `${nickname} found ${amount}` : `${nickname} stole ${amount} from ${victim}`;

// What the heist did to one player: their own move first, then everyone who robbed them.
export function haulLines(moves: HeistMove[], players: { playerId: number; nickname: string }[], myId: number | null): string[] {
  const name = (id: number) => players.find(p => p.playerId === id)?.nickname ?? 'someone';
  const mine = moves.filter(m => m.playerId === myId)
    .map(m => (m.victimId === null ? `You found ${m.amount}` : `You stole ${m.amount} from ${name(m.victimId)}`));
  const losses = moves.filter(m => m.victimId !== null && m.victimId === myId).map(m => `${name(m.playerId)} stole ${m.amount} from you`);
  return [...mine, ...losses];
}
