// A shrinking bar along the top of a live screen. It turns coral for the last five seconds.
interface TimerBarProps {
  seconds: number;
  progress: number; // 0–100
}

const TimerBar = ({ seconds, progress }: TimerBarProps) => (
  <div className="h-3 shrink-0 bg-white/15">
    <div className={`h-full transition-all duration-100 ease-linear ${seconds <= 5 ? 'bg-answer-red' : 'bg-sun'}`} style={{ width: `${progress}%` }} />
  </div>
);

export default TimerBar;
