// A treasure chest in the app's flat ink-outline style. Decoration only: the button around it carries the name.
export default function Chest({ open = false, dim = false, className = '' }: { open?: boolean; dim?: boolean; className?: string }) {
  return (
    <svg viewBox="0 -14 120 114" aria-hidden="true" className={className} stroke="var(--color-ink)" strokeWidth="5" strokeLinejoin="round">
      {open && <path d="M14 46 18 26l84-10 4 30z" fill="#fff" stroke="none" opacity=".85" />}
      <g style={{ transformOrigin: '10px 44px', transform: open ? 'translateY(-14px) rotate(-7deg)' : undefined, transition: 'transform .25s ease-out' }}>
        <path d="M10 46V32a20 20 0 0 1 20-20h60a20 20 0 0 1 20 20v14z" fill={dim ? '#b9b4d6' : 'var(--color-sun)'} />
        <path d="M28 12v34M92 12v34" fill="none" />
      </g>
      <rect x="10" y="46" width="100" height="46" rx="6" fill={dim ? '#a29cc6' : '#f0a400'} />
      <path d="M28 46v46M92 46v46" fill="none" />
      <rect x="49" y="38" width="22" height="24" rx="5" fill="#fff" />
      <circle cx="60" cy="50" r="3" fill="var(--color-ink)" />
    </svg>
  );
}
