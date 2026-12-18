// A game PIN or a score as scoreboard tiles, one digit per tile. The visible text stays one string for screen readers.
export default function PinTiles({ value, className = 'text-7xl' }: { value: string; className?: string }) {
  return (
    <span role="text" aria-label={value.split('').join(' ')} className={`inline-flex gap-[.12em] ${className}`}>
      {value.split('').map((digit, i) => <span key={i} aria-hidden="true" className="tile-digit">{digit}</span>)}
    </span>
  );
}
