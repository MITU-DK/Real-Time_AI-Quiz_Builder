//Game Store (Zustand)

import { create } from 'zustand';
import { answerPayload } from '../services/answers';
import type { AnswerKey, AnswerReceipt, GamePhase, Player, PlayerAnswer, LeaderboardEntry, QuestionStartPayload, TeamStanding } from '../types';
import { getSocket } from '../services/socket';

interface GameState {
  //Connection
  phase: GamePhase; //idle,lobby,countdown,question,result,leaderboard,gameover
  pin: string;
  isHost: boolean;

  //Lobby
  players: Player[];  //id,nickname
  totalPlayers: number;

  //Question
  currentQuestion: QuestionStartPayload | null;  //questoin index,text,options,timeLimit,startTime
  tDeadline: number;
  clockOffset: number; // NTP-computed offset (ms)

  //Player answer
  myAnswer: PlayerAnswer | null;
  myCorrect: boolean; // the server's verdict on this round; a typed answer cannot be judged here
  isLocked: boolean;
  pending: boolean;
  error: string;
  answerCount: number; // how many players have answered current question

  //Teams (teamCount 0 = off). assignments maps playerId to a zero-based team number.
  teamCount: number;
  assignments: Record<number, number>;
  teams: TeamStanding[];

  //Results
  correctOptionIndex: number | null;
  correctAnswer: AnswerKey;
  explanation: string | null;
  leaderboard: LeaderboardEntry[];
  finalLeaderboard: LeaderboardEntry[];

  //Player identity (for player view)
  myPlayerId: number | null;
  myNickname: string;
  myScore: number;

  //Actions
  setPin: (pin: string) => void;
  setIsHost: (isHost: boolean) => void;
  setPhase: (phase: GamePhase) => void;
  setAnswerCount: (count: number) => void;
  setMyPlayer: (playerId: number, nickname: string) => void;
  setTeams: (teamCount: number) => void;
  movePlayer: (playerId: number, teamIndex: number) => void;
  sendReaction: (emoji: string) => void;
  submitAnswer: (answer: PlayerAnswer) => void;
  resetGame: () => void;
}

const initialState = {
  phase: 'idle' as GamePhase,
  pin: '',
  isHost: false,
  players: [] as Player[],
  totalPlayers: 0,
  currentQuestion: null as QuestionStartPayload | null,
  tDeadline: 0,
  clockOffset: 0,
  myAnswer: null as PlayerAnswer | null,
  myCorrect: false,
  isLocked: false,
  pending: false,
  error: '',
  answerCount: 0,
  teamCount: 0,
  assignments: {} as Record<number, number>,
  teams: [] as TeamStanding[],
  correctOptionIndex: null as number | null,
  correctAnswer: null as AnswerKey,
  explanation: null as string | null,
  leaderboard: [] as LeaderboardEntry[],
  finalLeaderboard: [] as LeaderboardEntry[],
  myPlayerId: null as number | null,
  myNickname: '',
  myScore: 0,
};

export const useGameStore = create<GameState>((set, get) => ({
  ...initialState,

  setPin: (pin) => set({ pin }),
  setIsHost: (isHost) => set({ isHost }),
  setPhase: (phase) => set({ phase }),
  setAnswerCount: (count) => set({ answerCount: count }),
  setMyPlayer: (playerId, nickname) => set({ myPlayerId: playerId, myNickname: nickname }),

  submitAnswer: (answer) => {
    const state = get();

    const { pin, currentQuestion, myPlayerId } = state;
    if (state.phase !== 'question' || !currentQuestion || state.isLocked || state.pending ||
        Date.now() + state.clockOffset >= currentQuestion.tDeadline) return;
    const socket = getSocket();
    if (!socket.connected) { set({ error: 'Waiting for a connection.' }); return; }
    const { questionIndex } = currentQuestion;
    set({ pending: true, error: '' });
    socket.timeout(5000).emit('submit_answer', { pin, questionIndex, ...answerPayload(answer) },
      (err: Error | null, receipt?: AnswerReceipt) => {
        const current = get();
        if (current.pin !== pin || current.myPlayerId !== myPlayerId || current.phase !== 'question' ||
            current.currentQuestion?.questionIndex !== questionIndex || current.isLocked) return;
        if (err || receipt?.pin !== pin || receipt.questionIndex !== questionIndex) {
          set({ pending: false, error: 'Answer unconfirmed. Send it again.' });
        } else if (receipt.status === 'closed') {
          set({ pending: false, error: 'This question has closed.' });
        } else {
          set({ pending: false, myAnswer: receipt.choice, isLocked: true, error: '' });
        }
      });
  },

  // Host controls (the server refuses anyone else and anything after the lobby).
  setTeams: (teamCount) => getSocket().emit('set_teams', { pin: get().pin, teamCount }),
  movePlayer: (playerId, teamIndex) => getSocket().emit('move_player', { pin: get().pin, playerId, teamIndex }),
  sendReaction: (emoji) => getSocket().emit('send_reaction', { pin: get().pin, emoji }),

  resetGame: () => set({ ...initialState }),

}));
