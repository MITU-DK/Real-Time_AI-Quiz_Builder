// Small pure helpers for team mode, the streak line and reactions, kept out of the components so they can be tested.

import type { Player } from '../types';

// The five emoji a player can send; the server accepts exactly these.
export const REACTIONS = ['👍', '😂', '😮', '🔥', '👏'] as const;

export const teamName = (teamIndex: number): string => `Team ${teamIndex + 1}`;

// Colour classes per team. Never the only signal: the team name is always shown as text too.
const TEAM_COLOURS = [
  { chip: 'bg-blue-100 text-blue-800 border-blue-200', bar: 'bg-blue-500', ring: 'ring-blue-300' },
  { chip: 'bg-rose-100 text-rose-800 border-rose-200', bar: 'bg-rose-500', ring: 'ring-rose-300' },
  { chip: 'bg-emerald-100 text-emerald-800 border-emerald-200', bar: 'bg-emerald-500', ring: 'ring-emerald-300' },
  { chip: 'bg-amber-100 text-amber-800 border-amber-200', bar: 'bg-amber-500', ring: 'ring-amber-300' },
];
export const teamColor = (teamIndex: number) => TEAM_COLOURS[teamIndex % TEAM_COLOURS.length];

// "🔥 3 in a row · +100 bonus", shown from the second correct answer in a row.
export const streakMessage = (streak: number | undefined, bonus: number | undefined): string | null =>
  streak !== undefined && streak >= 2 && bonus ? `🔥 ${streak} in a row · +${bonus} bonus` : null;

// Lays players out under their teams. Empty teams stay in the list; players with no (or an impossible) team are
// returned separately so the host can still see and place them.
export const groupByTeam = (players: Player[], assignments: Record<number, number>, teamCount: number) => {
  if (teamCount <= 0) return { teams: [] as { teamIndex: number; players: Player[] }[], unassigned: players };
  const teams = Array.from({ length: teamCount }, (_, teamIndex) => ({ teamIndex, players: [] as Player[] }));
  const unassigned: Player[] = [];
  for (const player of players) {
    const team = teams[assignments[player.playerId]];
    if (team) team.players.push(player); else unassigned.push(player);
  }
  return { teams, unassigned };
};
