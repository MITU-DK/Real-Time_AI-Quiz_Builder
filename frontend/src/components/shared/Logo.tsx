// The mark is the game's own vocabulary: the four answer blocks.
export default function Logo({ size = 'md', onInk = false }: { size?: 'md' | 'lg'; onInk?: boolean }) {
  const cell = size === 'lg' ? 'h-[18px] w-[18px]' : 'h-[11px] w-[11px]';
  return (
    <span className="inline-flex items-center gap-2.5">
      <span aria-hidden="true" className={`grid grid-cols-2 gap-[3px] rounded-[10px] border-2 p-[3px] ${onInk ? 'border-white bg-ink' : 'border-ink bg-white'}`}>
        <i className={`${cell} rounded-[3px] bg-answer-red`} /><i className={`${cell} rounded-[3px] bg-answer-blue`} />
        <i className={`${cell} rounded-[3px] bg-answer-yellow`} /><i className={`${cell} rounded-[3px] bg-answer-green`} />
      </span>
      <span className={`font-display font-extrabold tracking-tight ${size === 'lg' ? 'text-4xl' : 'text-2xl'} ${onInk ? 'text-white' : 'text-ink'}`}>QuizArena</span>
    </span>
  );
}
