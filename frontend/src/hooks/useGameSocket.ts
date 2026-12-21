// Custom hook that owns all Socket.IO event listeners for a game session.
// Registers listeners on mount, removes them on unmount.
// Calls useGameStore actions to update shared state when events arrive.
//
// Usage: call once at the top of HostGamePage or PlayerGamePage.

import { useEffect } from 'react';
import { getSocket } from '../services/socket';
import { useGameStore } from '../store/useGameStore';
import { haulLines } from '../services/heist';
import type {
  GameMode,
  HeistChest,
  HeistEndPayload,
  HeistMovePayload,
  TeamAssignment,
  PlayerJoinedPayload,
  PlayerLeftPayload,
  QuestionStartPayload,
  QuestionEndPayload,
  GameOverPayload,
  SyncTimeResponsePayload,
  ReconciliationPayload,
} from '../types';

const CLOSED_CHEST: HeistChest = { picked: null, boxes: null, gained: 0, stolen: 0, victim: null, done: false };

export const useGameSocket = (pin: string | undefined, token?: string | null) => {
  useEffect(() => {
    const socket = getSocket();
    let resultsTimer: ReturnType<typeof setTimeout>;

    //Lobby: player joined / left
    socket.on('player_joined', (data: PlayerJoinedPayload) => {
      useGameStore.setState((state) => ({
        players: [
          ...state.players.filter((p) => p.playerId !== data.playerId),
          { playerId: data.playerId, nickname: data.nickname },
        ],
        totalPlayers: data.totalPlayers,
      }));
    });

    socket.on('player_left', (data: PlayerLeftPayload) => {
      useGameStore.setState((state) => ({
        players: state.players.filter((p) => p.playerId !== data.playerId),
        totalPlayers: data.totalPlayers,
      }));
    });

    //Teams: the lobby split changed
    socket.on('teams_updated', (data: { teamCount: number; assignments: TeamAssignment[] }) => {
      useGameStore.setState({
        teamCount: data.teamCount,
        assignments: Object.fromEntries(data.assignments.map(a => [a.playerId, a.teamIndex])),
      });
    });

    //NTP clock sync
    socket.on('sync_time_response', (data: SyncTimeResponsePayload) => {
      const t3 = Date.now();
      const offset = ((data.t1 - data.t0) + (data.t2 - t3)) / 2;
      useGameStore.setState({ clockOffset: offset });
    });

    //Game loop: new question arrives
    socket.on('question_start', (data: QuestionStartPayload) => {
      useGameStore.setState({
        phase: 'question', pending: false, error: '',
        currentQuestion: data,
        tDeadline: data.tDeadline,
        myAnswer: null,
        isLocked: false,
        answerCount: 0,
        heist: null,
        haul: [],
        correctOptionIndex: null,
        correctAnswer: null,
        myCorrect: false,
        explanation: null,
      });
    });

    socket.on('answer_count_updated', (data: { answerCount: number; questionIndex: number }) => {
      const state = useGameStore.getState();
      if (state.phase === 'question' && state.currentQuestion?.questionIndex === data.questionIndex)
        useGameStore.setState({ answerCount: Math.max(state.answerCount, data.answerCount) });
    });

    //Game loop: question ends, show results then auto-transition to leaderboard
    socket.on('question_end', (data: QuestionEndPayload) => {
      const myId = useGameStore.getState().myPlayerId;
      const myEntry = data.leaderboard.find((e) => e.playerId === myId);

      useGameStore.setState({
        phase: 'results', pending: false, error: '',
        correctOptionIndex: data.correctOptionIndex,
        correctAnswer: data.correctAnswer,
        myCorrect: (myEntry?.streak ?? 0) > 0,   // a right answer always makes the streak at least 1
        explanation: data.explanation ?? null,
        heist: data.heist && { chests: data.heist.chests, finished: 0, mine: (myEntry?.streak ?? 0) > 0 ? CLOSED_CHEST : null, targets: [], note: '', feed: [] },
        tDeadline: data.heist?.tDeadline ?? useGameStore.getState().tDeadline,
        leaderboard: data.leaderboard,
        myPlace: data.you ?? null,
        teams: data.teams,
        myScore: myEntry?.score ?? useGameStore.getState().myScore,
      });

      // After 3 seconds: the chests in a heist, otherwise the leaderboard
      clearTimeout(resultsTimer);
      resultsTimer = setTimeout(() => {
        if (useGameStore.getState().phase === 'results') {
          useGameStore.setState({ phase: data.heist ? 'heist' : 'leaderboard' });
        }
      }, 3000);

    });

    //Heist: the host's choice of game, the running commentary, and the end
    socket.on('mode_updated', (data: { mode: GameMode }) => useGameStore.setState({ mode: data.mode }));
    socket.on('heist_move', (data: HeistMovePayload) => {
      useGameStore.setState(({ heist }) => (heist
        ? { heist: { ...heist, chests: data.chests, finished: Math.max(heist.finished, data.finished), feed: [{ ...data, id: heist.feed.length }, ...heist.feed] } } : {}));
    });
    socket.on('heist_end', (data: HeistEndPayload) => {
      clearTimeout(resultsTimer);
      const { myPlayerId, myScore } = useGameStore.getState();
      useGameStore.setState({
        phase: 'leaderboard', pending: false, error: '', heist: null,
        haul: haulLines(data.moves, data.people ?? [], myPlayerId),
        leaderboard: data.leaderboard, myPlace: data.you ?? null, teams: data.teams,
        myScore: data.leaderboard.find(entry => entry.playerId === myPlayerId)?.score ?? myScore,
      });
    });

    //Game over
    socket.on('game_over', (data: GameOverPayload) => {
      useGameStore.setState({
        phase: 'game_over',
        finalLeaderboard: data.finalLeaderboard,
        myPlace: data.you ?? null,
        teams: data.teams,
        myScore: data.finalLeaderboard.find(entry => entry.playerId === useGameStore.getState().myPlayerId)?.score ?? 0,
      });
    });

    //Host confirmation — clear stale player list from any previous session
    const offline = () => useGameStore.setState({ error: 'Connection interrupted. Reconnecting…', pending: false });
    socket.on('disconnect', offline);
    socket.on('connect_error', offline);

    socket.on('error', (message: string) => {
      useGameStore.setState({ error: message, pending: false });
    });

    // Reconciliation: player rejoined after network dropout.
    // Restores their score and question index.
    // If activeQuestion is present, they reconnected mid-question —
    // render the live question immediately so they don't see a blank screen.
    socket.on('reconciled', (data: ReconciliationPayload) => {
      useGameStore.setState({
        phase: data.phase, pending: false, error: '', players: data.players, totalPlayers: data.players.length,
        currentQuestion: data.question, tDeadline: data.heist?.tDeadline ?? data.question?.tDeadline ?? 0,
        mode: data.mode, haul: [], heist: data.heist && { ...data.heist, note: '', feed: [] },
        myAnswer: data.myAnswer, isLocked: data.myAnswer !== null, myScore: data.myScore,
        answerCount: data.answerCount, correctOptionIndex: data.correctOptionIndex, correctAnswer: data.correctAnswer, myCorrect: data.myCorrect ?? false, explanation: data.explanation ?? null,
        leaderboard: data.leaderboard, myPlace: data.you ?? null, finalLeaderboard: data.phase === 'game_over' ? data.leaderboard : [],
        teamCount: data.teamCount, teams: data.teams,
        assignments: Object.fromEntries(data.assignments.map(a => [a.playerId, a.teamIndex])),
      });
    });

    //Cleanup: remove all listeners when the page unmounts
    return () => {
      clearTimeout(resultsTimer);
      socket.off('player_joined');
      socket.off('player_left');
      socket.off('teams_updated');
      socket.off('sync_time_response');
      socket.off('question_start');
      socket.off('answer_count_updated');
      socket.off('question_end');
      socket.off('mode_updated');
      socket.off('heist_move');
      socket.off('heist_end');
      socket.off('game_over');
      socket.off('disconnect', offline);
      socket.off('connect_error', offline);
      socket.off('error');
      socket.off('reconciled');
    };
  },
    [pin, token]);
};
