// Client view of the /game namespace contract. Keep in step with
// backend/src/types/socket.types.ts: the Socket.IO client is typed with these maps,
// so a handler or emit that disagrees with an event's payload fails to compile.
import type {
  AnswerReceipt, GameMode, GameOverPayload, HeistEndPayload, HeistMovePayload, HeistReceipt, PlayerJoinedPayload, PlayerLeftPayload, QuestionEndPayload,
  QuestionStartPayload, ReconciliationPayload, SyncTimeResponsePayload, TeamAssignment,
} from './index';

export interface ServerToClientEvents {
  player_registered: (data: { playerId: number; nickname: string; pin: string; resumeToken: string }) => void;
  player_joined: (data: PlayerJoinedPayload) => void;
  player_left: (data: PlayerLeftPayload) => void;
  removed_from_game: (data: { pin: string }) => void; // only to the player the host removed
  game_closed: (data: { pin: string }) => void;       // the host left the lobby before starting
  reconciled: (data: ReconciliationPayload) => void;
  error: (message: string) => void;
  show_countdown: (data: { tDeadline: number }) => void;
  sync_time_response: (data: SyncTimeResponsePayload) => void;
  answer_count_updated: (data: { answerCount: number; questionIndex: number }) => void;
  question_start: (data: QuestionStartPayload) => void;
  question_end: (data: QuestionEndPayload) => void;
  game_over: (data: GameOverPayload) => void;
  teams_updated: (data: { teamCount: number; assignments: TeamAssignment[] }) => void;
  mode_updated: (data: { mode: GameMode }) => void;
  heist_move: (data: HeistMovePayload) => void; // host screens only
  heist_end: (data: HeistEndPayload) => void;
  reaction: (data: { emoji: string; nickname: string }) => void; // host screens only
}

export interface ClientToServerEvents {
  join_room: (payload: { pin: string; nickname: string; resumeToken?: string }) => void;
  rejoin_room: (payload: { playerId: number; pin: string; resumeToken: string }) => void;
  join_as_host: (payload: { pin: string; token: string }) => void;
  sync_time: (payload: { t0: number }) => void;
  start_game: (payload: { pin: string }) => void;
  set_teams: (payload: { pin: string; teamCount: number }) => void;                    // host, lobby only
  move_player: (payload: { pin: string; playerId: number; teamIndex: number }) => void;  // host, lobby only
  remove_player: (payload: { pin: string; playerId: number }) => void;                  // host, lobby or game
  close_lobby: (payload: { pin: string }) => void;                                       // host, lobby only
  set_mode: (payload: { pin: string; mode: GameMode }) => void;                        // host, lobby only
  open_chest: (payload: { pin: string; questionIndex: number; box: number }, acknowledge: (receipt: HeistReceipt) => void) => void;
  steal_from: (payload: { pin: string; questionIndex: number; playerId: number }, acknowledge: (receipt: HeistReceipt) => void) => void;
  send_reaction: (payload: { pin: string; emoji: string }) => void;                      // player
  submit_answer: (
    payload: { pin: string; questionIndex: number; selectedOptionIndex?: number; answer?: number[] | string },
    acknowledge: (receipt: AnswerReceipt) => void,
  ) => void;
}
