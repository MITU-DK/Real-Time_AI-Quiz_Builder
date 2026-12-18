import type { QuizDraft } from '../types';

// The AI generator on the dashboard, as one pure state machine so every way in and out of it is testable.
export type GeneratorStatus = 'idle' | 'queued' | 'running' | 'failed';
export type GeneratorState = {
  open: boolean;
  source: 'topic' | 'material';
  topic: string;
  materialFile: File | null;
  materialText: string;
  difficulty: 'easy' | 'medium' | 'hard';
  numQuestions: number;
  status: GeneratorStatus;
  error: string;
  draft: QuizDraft | null;
};

export type GeneratorAction =
  | { type: 'open' } | { type: 'close' }
  | { type: 'discard' } | { type: 'cancel' } | { type: 'saved' } | { type: 'dismiss' } | { type: 'edit'; draft: QuizDraft }
  | { type: 'started' } | { type: 'status'; status: 'queued' | 'running' }
  | { type: 'generated'; draft: QuizDraft; run?: number; currentRun?: number }
  | { type: 'failed'; message: string }
  | { type: 'restore'; draft: QuizDraft; topic: string }
  | { type: 'source'; source: GeneratorState['source'] }
  | { type: 'topic'; topic: string } | { type: 'file'; file: File | null } | { type: 'text'; text: string }
  | { type: 'difficulty'; difficulty: GeneratorState['difficulty'] } | { type: 'count'; count: number };

export const initialGenerator: GeneratorState = {
  open: false, source: 'topic', topic: '', materialFile: null, materialText: '', difficulty: 'easy', numQuestions: 5,
  status: 'idle', error: '', draft: null,
};

// Anything the host changes after a failure starts a fresh attempt, so the old message and the "Try again" label go.
const fresh = (state: GeneratorState): GeneratorState =>
  state.status === 'failed' || state.error ? { ...state, status: 'idle', error: '' } : state;

export function generatorReducer(state: GeneratorState, action: GeneratorAction): GeneratorState {
  switch (action.type) {
    // A draft survives closing the panel: it took an AI call to make. It is only gone by Discard or Save.
    case 'open': return { ...fresh(state), open: true };
    case 'close': return { ...fresh(state), open: false };
    case 'discard': return { ...state, draft: null, status: 'idle', error: '' };
    case 'edit': return state.draft ? { ...state, draft: action.draft } : state;
    case 'dismiss': return state.status === 'queued' || state.status === 'running' ? state : { ...state, status: 'idle', error: '' };
    case 'cancel': return { ...state, status: 'idle', error: '' };
    case 'saved': return { ...initialGenerator, difficulty: state.difficulty, numQuestions: state.numQuestions };
    case 'started': return { ...state, status: 'queued', error: '' };
    case 'status': return state.status === 'idle' ? state : { ...state, status: action.status };
    case 'generated':
      if (action.run !== undefined && action.run !== action.currentRun) return state;
      return { ...state, draft: action.draft, status: 'idle', error: '' };
    case 'failed': return { ...state, status: 'failed', error: action.message };
    case 'restore': return state.draft ? state : { ...state, draft: action.draft, topic: state.topic || action.topic };
    case 'source': return { ...fresh(state), source: action.source };
    case 'topic': return { ...fresh(state), topic: action.topic };
    case 'file': return { ...fresh(state), materialFile: action.file };
    case 'text': return { ...fresh(state), materialText: action.text };
    case 'difficulty': return { ...state, difficulty: action.difficulty };
    case 'count': return { ...state, numQuestions: action.count };
  }
}

// ── The unsaved draft survives a refresh. sessionStorage is per tab and is cleared when the tab closes. ──
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type SavedDraft = { draft: QuizDraft; topic: string };
// "ai" is the draft on the dashboard; "new" is the quiz being written by hand.
export type DraftSlot = 'ai' | 'new';
const keyFor = (userId: number, slot: DraftSlot) => `quizarena:draft:${slot === 'ai' ? '' : `${slot}:`}${userId}`;

const isDraft = (value: unknown): value is QuizDraft => {
  const d = value as QuizDraft | null;
  return !!d && typeof d === 'object' && typeof d.quiz_title === 'string' && Array.isArray(d.questions) && d.questions.length > 0
    && d.questions.every(q => q && typeof q.question_text === 'string' && Array.isArray(q.options) && (q.correct_option_index === null || typeof q.correct_option_index === 'number'));
};

export function saveDraft(store: Store, userId: number, saved: SavedDraft, slot: DraftSlot = 'ai'): void {
  try { store.setItem(keyFor(userId, slot), JSON.stringify(saved)); } catch { /* storage full or blocked: the draft just will not survive a refresh */ }
}
export function clearDraft(store: Store, userId: number, slot: DraftSlot = 'ai'): void {
  try { store.removeItem(keyFor(userId, slot)); } catch { /* nothing to clear */ }
}
export function loadDraft(store: Store, userId: number, slot: DraftSlot = 'ai'): SavedDraft | null {
  try {
    const raw = store.getItem(keyFor(userId, slot));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { draft?: unknown; topic?: unknown };
    return isDraft(parsed.draft) && typeof parsed.topic === 'string' ? { draft: parsed.draft, topic: parsed.topic } : null;
  } catch { return null; }
}
