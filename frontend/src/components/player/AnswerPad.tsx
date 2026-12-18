import { useState, type FormEvent } from 'react';
import { RotateCcw, SendHorizontal } from 'lucide-react';
import { OPTION_STYLES } from '../../constants/optionStyles';
import { HOW_TO_ANSWER, isOneChoice } from '../../services/answers';
import type { PlayerAnswer, QuestionType } from '../../types';

type Props = {
  type: QuestionType;
  options: string[];
  disabled: boolean;
  pending: boolean;
  fill?: boolean;                             // live games: the tiles fill the rest of the phone
  onAnswer: (answer: PlayerAnswer) => void;
};

// Where a player answers, in live games and in homework. One-choice questions are sent on the first tap, because speed
// counts; the others are built up and then sent. Give it a key per question so nothing carries over to the next one.
export default function AnswerPad({ type, options, disabled, pending, fill = false, onAnswer }: Props) {
  const [picked, setPicked] = useState<number[]>([]);
  const [typed, setTyped] = useState('');

  if (type === 'text') {
    const submit = (event: FormEvent) => { event.preventDefault(); if (typed.trim()) onAnswer(typed.trim()); };
    return (
      <form onSubmit={submit} className={fill ? 'mx-auto mt-8 w-full max-w-xl px-5' : 'mt-6'}>
        <input aria-label="Your answer" autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} enterKeyHint="send" maxLength={100}
          value={typed} disabled={disabled || pending} onChange={e => setTyped(e.target.value)} placeholder="Type your answer" className="field !text-ink text-2xl font-bold" />
        <SendButton disabled={disabled || pending || !typed.trim()} pending={pending} />
      </form>
    );
  }

  const oneChoice = isOneChoice(type);
  const tap = (option: number) => {
    if (oneChoice) onAnswer(option);
    else setPicked(now => (now.includes(option) ? now.filter(p => p !== option) : [...now, option]));
  };
  const ready = type === 'order' ? picked.length === options.length : picked.length > 0;

  return (
    <div className={fill ? 'mt-auto flex min-h-0 flex-1 flex-col px-4 pb-3 pt-5 sm:mx-auto sm:w-full sm:max-w-3xl' : 'mt-6'}>
      {!oneChoice && <p className="mb-3 text-lg font-bold">{type === 'order' ? 'Tap them in the right order' : HOW_TO_ANSWER[type]}</p>}
      <div className={fill ? `grid min-h-0 flex-1 gap-3 ${type === 'order' ? 'grid-cols-1' : 'grid-cols-2'}` : `grid gap-3 ${type === 'order' ? '' : 'sm:grid-cols-2'}`}
        style={fill ? { gridAutoRows: 'minmax(0,1fr)' } : undefined}>
        {options.map((option, i) => {
          const at = picked.indexOf(i);
          const on = at !== -1;
          return (
            <button key={i} type="button" disabled={disabled || pending} aria-pressed={oneChoice ? undefined : on} onClick={() => tap(i)}
              className={`answer ${OPTION_STYLES[i].cls} ${fill ? `animate-pop h-full leading-snug ${type === 'order' ? 'text-xl' : 'flex-col !items-start !justify-center gap-3 text-[1.35rem]'}` : ''} ${on ? 'ring-4 ring-white' : picked.length && !oneChoice ? 'opacity-70' : ''}`}
              style={fill ? { animationDelay: `${i * 60}ms` } : undefined}>
              <span className={`answer-key ${on ? '!bg-ink !text-white' : ''}`}>{type === 'order' ? (on ? at + 1 : '') : on ? '✓' : OPTION_STYLES[i].label}</span>
              <span>{option}</span>
            </button>
          );
        })}
      </div>
      {!oneChoice && (
        <div className="mt-4 flex gap-3">
          {type === 'order' && <button type="button" onClick={() => setPicked([])} disabled={!picked.length || pending} className="btn btn-ghost btn-big !px-4 whitespace-nowrap disabled:!transform-none"><RotateCcw size={17} aria-hidden="true" />Start over</button>}
          <SendButton type="button" onClick={() => onAnswer(picked)} disabled={disabled || pending || !ready} pending={pending} inline />
        </div>
      )}
    </div>
  );
}

const SendButton = ({ pending, inline, ...props }: { pending: boolean; inline?: boolean; disabled: boolean; type?: 'button'; onClick?: () => void }) => (
  <button {...props} className={`btn btn-sun btn-big !px-4 flex-1 whitespace-nowrap disabled:!transform-none ${inline ? '' : 'mt-4 w-full'}`}><SendHorizontal size={20} aria-hidden="true" />{pending ? 'Sending…' : 'Send answer'}</button>
);
