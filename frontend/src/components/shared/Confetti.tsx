const COLORS = ['#f0475a', '#2f7bff', '#f5a300', '#1fb86b', '#ffc933'];

// Decorative only: hidden from assistive technology, plays a few passes instead of looping
// forever, and is removed entirely by the prefers-reduced-motion rule in index.css.
const Confetti = () => (
  <div aria-hidden="true">
    {Array.from({ length: 24 }).map((_, i) => (
      <div
        key={i}
        className="confetti-piece pointer-events-none absolute h-3 w-2 rounded-[2px]"
        style={{
          left: `${(i / 24) * 100}%`,
          backgroundColor: COLORS[i % COLORS.length],
          animation: `confetti-fall ${2 + (i % 3)}s linear ${(i % 4) * 0.5}s 3`,
        }}
      />
    ))}
  </div>
);

export default Confetti;
