import { describe, expect, it } from 'vitest';
import { groupByTeam, REACTIONS, streakMessage, teamColor, teamName } from './liveExtras';

describe('teamName and teamColor', () => {
  it('numbers teams from one', () => {
    expect([0, 1, 3].map(teamName)).toEqual(['Team 1', 'Team 2', 'Team 4']);
  });
  it('gives each of the four teams its own colour classes', () => {
    const colours = [0, 1, 2, 3].map(i => teamColor(i).chip);
    expect(new Set(colours).size).toBe(4);
    expect(teamColor(4)).toEqual(teamColor(0));
  });
});

describe('streakMessage', () => {
  it('says nothing for no streak or a single correct answer', () => {
    expect(streakMessage(0, 0)).toBeNull();
    expect(streakMessage(1, 0)).toBeNull();
    expect(streakMessage(undefined, undefined)).toBeNull();
  });
  it('shows the run and the bonus from the second correct answer on', () => {
    expect(streakMessage(2, 50)).toBe('🔥 2 in a row · +50 bonus');
    expect(streakMessage(7, 150)).toBe('🔥 7 in a row · +150 bonus');
  });
});

describe('groupByTeam', () => {
  const players = [
    { playerId: 1, nickname: 'Ann' }, { playerId: 2, nickname: 'Bo' }, { playerId: 3, nickname: 'Cy' }, { playerId: 4, nickname: 'Di' },
  ];
  it('puts players under their team and keeps empty teams visible', () => {
    const { teams, unassigned } = groupByTeam(players, { 1: 0, 2: 0, 3: 1 }, 3);
    expect(teams.map(t => [t.teamIndex, t.players.map(p => p.nickname)])).toEqual([[0, ['Ann', 'Bo']], [1, ['Cy']], [2, []]]);
    expect(unassigned.map(p => p.nickname)).toEqual(['Di']);
  });
  it('treats an assignment to a team that does not exist as unassigned', () => {
    const { teams, unassigned } = groupByTeam(players.slice(0, 1), { 1: 3 }, 2);
    expect(teams.every(t => t.players.length === 0)).toBe(true);
    expect(unassigned).toHaveLength(1);
  });
  it('returns no teams when teams are off', () => {
    expect(groupByTeam(players, {}, 0)).toEqual({ teams: [], unassigned: players });
  });
});

describe('REACTIONS', () => {
  it('offers the same five emoji the server accepts', () => {
    expect([...REACTIONS]).toEqual(['👍', '😂', '😮', '🔥', '👏']);
  });
});
