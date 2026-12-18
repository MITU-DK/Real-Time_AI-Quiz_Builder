const COLORS = ['#ef4444', '#3b82f6', '#f59e0b', '#22c55e', '#8b5cf6'];

// Decorative only: hidden from assistive technology, plays a few passes instead of looping
// forever, and is removed entirely by the prefers-reduced-motion rule in index.css.
const Confetti = () => (
  <div aria-hidden="true">
    {Array.from({ length: 20 }).map((_, i) => (
      <div
        key={i}
        className="confetti-piece absolute w-3 h-3 rounded-full pointer-events-none"
        style={{
          left: `${(i / 20) * 100}%`,
          backgroundColor: COLORS[i % COLORS.length],
          animation: `confetti-fall ${2 + (i % 3)}s linear ${(i % 4) * 0.5}s 3`,
        }}
      />
    ))}
  </div>
);

export default Confetti;
