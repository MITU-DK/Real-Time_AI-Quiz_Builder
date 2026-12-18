# B3 + B4: Team Mode and Live Extras — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (inline). Steps use checkbox syntax.

**Goal:** Live games gain optional teams (2–4, auto-balanced, host can move players, team score = average), a streak bonus, emoji reactions and a read-only projector view.

**Architecture:** One migration (005) adds `responses.streak/streak_bonus`, `game_sessions.team_count`, `participants.team_index`. Streak is computed inside the existing accepted-answer INSERT and folded into `points_awarded`, so every existing score sum stays correct. Teams are assigned in the lobby by new host-only socket events; team standings are a pure function (`services/teams.ts`) fed the same standings rows the individual leaderboard uses, so there is one source of scores. Reactions are a rate-limited, unstored relay to the host room.

**Tech Stack:** Express, Socket.IO, PostgreSQL, Redis, React 19, Zustand, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-17-quizarena-upgrade-roadmap-design.md` (B3, B4).

## Global Constraints

- Streak bonus: fixed +50 per consecutive correct answer, capped at +150. **Ruling:** the first correct answer of a run earns no bonus; the 2nd consecutive correct earns +50, the 3rd +100, the 4th and later +150 (`LEAST(150, 50 * (streak - 1))`). A wrong or missing answer resets the streak to 0. Stored in the response row (`streak`, `streak_bonus`) and included in `points_awarded`. Homework mode has no streak.
- Teams: 2–4, named "Team 1".."Team 4". Team score = **average** of its members' scores (members = every participant row on the team, connected or not, because their answers already count). A team with no participants is omitted from standings. Ranking by exact average, ties by lower team number; the payload shows the average to one decimal.
- Teams can only be changed in the lobby (`lobby_waiting`) and only by the session's host. A player who joins after teams are on goes to the smallest team (ties: lowest number). A resumed player keeps their team.
- Reactions: five emoji `👍 😂 😮 🔥 👏`, one per second per player (Redis, so it holds across instances), only to the host room, never stored.
- Projector view `/host/:pin/screen`: host login required, read-only (no controls), large text.
- Existing suites keep passing (backend 63, frontend 27, e2e 2). Owner commits at the end.

## Review Focus

1. Uneven teams (2+1): the average, not the sum, decides the winner (Task 3).
2. A player joining after teams are on, and after the host moved someone (Task 3).
3. A team whose members have all disconnected keeps its standing; an empty team is not divided by zero (Task 3/4).
4. A non-host or a player cannot change teams; changes after the game starts are refused (Task 3).
5. A reaction flood is limited and a made-up emoji is rejected (Task 2).

### Task 1: Migration 005 and streak bonus
**Files:** Create `backend/src/db/migrations/005_teams_and_streaks.sql`, `backend/tests/streak-bonus.test.cjs`; Modify `backend/src/socket/handlers/submitAnswer.ts`, `backend/src/socket/handlers/endQuestion.ts`, `backend/src/types/socket.types.ts`, `backend/tests/migrations.test.cjs`.
**Interfaces:** Produces `responses.streak`, `responses.streak_bonus`; `LeaderboardEntry` in `question_end` gains optional `streak` (run length after this question) and `bonus` (this question's bonus) so only the player's own entry reveals it after the round closes (never at answer time, which would leak correctness).
- [ ] Failing tests (handler level, real schema): bonuses 0/50/100/150/150 over five consecutive correct answers; a wrong answer resets so the next correct is 0; an unanswered question breaks the run; bonus is inside `points_awarded` and the participant score sum; `question_end` entries carry `streak`/`bonus`.
- [ ] Implement in the accepted-answer INSERT and the close-round standings query.
### Task 2: Reactions
**Files:** Create `backend/src/config/reactions.ts`, `backend/src/socket/handlers/reaction.handler.ts`, `backend/tests/reactions.test.cjs`; Modify `backend/src/socket/validateEvent.ts`, `backend/src/socket/handlers/game.handler.ts`, `backend/src/types/socket.types.ts`.
**Interfaces:** Produces client→server `send_reaction {pin, emoji}`; server→host room `reaction {emoji, nickname}`.
- [ ] Failing tests: allowed emoji reaches only the host room; a made-up emoji and a non-member are rejected; a second reaction inside a second is dropped, another player is unaffected; validator rejects bad payloads; nothing is written to the database.
### Task 3: Teams in the lobby
**Files:** Create `backend/src/services/teams.ts`, `backend/src/socket/handlers/teams.handler.ts`, `backend/tests/teams.test.cjs`; Modify `backend/src/socket/handlers/connection.handler.ts`, `backend/src/socket/handlers/game.handler.ts`, `backend/src/socket/validateEvent.ts`, `backend/src/types/socket.types.ts`.
**Interfaces:** Produces pure `pickTeam(counts: number[]): number`, `balancedAssignments(playerIds: number[], teamCount: number): Map<number, number>`, `teamStandings(members: {teamIndex: number | null; score: number}[], teamCount: number): TeamStanding[]` with `TeamStanding = { teamIndex: number; name: string; members: number; average: number }`; client→server `set_teams {pin, teamCount: 0|2|3|4}`, `move_player {pin, playerId, teamIndex}`; server→room `teams_updated {teamCount, assignments: {playerId, teamIndex}[]}`.
- [ ] Failing tests: pure functions (uneven 5 players in 2 teams, 4 teams for 2 players, empty team omitted, tie order, average one decimal); database-backed handlers: turning teams on balances everyone, a late joiner takes the smallest team, a moved player stays moved when others join, a resumed player keeps their team, non-host / wrong PIN / started game / bad team index are refused, turning teams off clears assignments.
### Task 4: Team standings in game events, snapshots and results
**Files:** Modify `backend/src/socket/handlers/endQuestion.ts`, `backend/src/services/gameSnapshot.ts`, `backend/src/services/scheduler.service.ts`, `backend/src/controllers/game/results.ts`, `backend/src/types/*.ts`, `backend/openapi.yaml`, `backend/tests/teams.test.cjs`.
**Interfaces:** `question_end`, `game_over`, `reconciled` gain `teams: TeamStanding[]` (empty when teams are off); `reconciled` gains `teamCount` and `assignments`; `LeaderboardEntry` gains optional `teamIndex`; `GET /api/game/:pin/results` gains `teams`.
- [ ] Failing tests: `question_end` and results report team averages for 2+1 teams where the sum would pick the other team; all members of a team disconnected still ranks it; a game with teams off emits `teams: []` and nothing else changes; reconcile carries assignments.
### Task 5: Frontend foundation
**Files:** Create `frontend/src/services/liveExtras.ts`, `frontend/src/services/liveExtras.test.ts`; Modify `frontend/src/types/index.ts`, `frontend/src/store/useGameStore.ts`, `frontend/src/hooks/useGameSocket.ts`.
**Interfaces:** Produces `teamName(i)`, `teamColor(i)`, `streakMessage(streak, bonus): string | null`, `groupByTeam(players, assignments, teamCount)`; store `teamCount`, `assignments`, `teams`.
- [ ] Failing Vitest tests for the four helpers, then the types/store/socket wiring.
### Task 6: Host screens
**Files:** Create `frontend/src/components/shared/TeamStandings.tsx`, `frontend/src/components/shared/ReactionLayer.tsx`, `frontend/src/pages/ProjectorPage.tsx`; Modify `frontend/src/components/host/LobbyView.tsx`, `LeaderboardView.tsx`, `GameOverView.tsx`, `frontend/src/pages/HostGamePage.tsx`, `useHostGame.ts`, `PastResultsPage.tsx`, `frontend/src/App.tsx`, `frontend/src/services/api.ts`.
- [ ] Lobby team controls (Off/2/3/4, per-player move select), team standings beside the individual ones, floating reactions, "Open projector view" link, projector page; lint/test/build.
### Task 7: Player screens
**Files:** Create `frontend/src/components/player/ReactionBar.tsx`; Modify `WaitingView.tsx`, `ResultView.tsx`, `LeaderboardView.tsx`, `GameOverView.tsx`, `frontend/src/pages/PlayerGamePage.tsx`, `usePlayerGame.ts`.
- [ ] Team badge in the lobby, reaction bar, streak line on the result screen, team standings on leaderboard and game over; lint/test/build.
### Task 8: End-to-end
**Files:** Create `e2e/tests/live-extras.spec.ts`; Modify `e2e/tests/helpers.ts` if a helper is shared.
- [ ] Host turns on 2 teams with 3 players (2+1), plays three questions: team averages shown on host and players match the API results; a player sees a streak bonus; a reaction appears on the host screen; the projector view shows the PIN, the question and the team standings and has no Start button.
### Task 9: Docs
- [ ] README (features, socket events note), roadmap B3/B4 done, final full checks.
