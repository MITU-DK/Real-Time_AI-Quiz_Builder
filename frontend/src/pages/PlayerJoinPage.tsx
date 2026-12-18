import Logo from '../components/shared/Logo';
import { loadPracticeToken } from '../services/practice';
import { usePlayerJoin } from './usePlayerJoin';

const PlayerJoinPage = () => {
  const { pin, setPin, nickname, setNickname, error, loading, handleJoin, navigate } = usePlayerJoin();

  return (
    <main className="live on-ink flex flex-col items-center justify-center px-5 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-8 flex justify-center"><Logo onInk size="lg" /></div>

        <form onSubmit={handleJoin} className="space-y-4 rounded-3xl border-[2.5px] border-white bg-white p-5 text-ink sm:p-6">
          {error && <div role="alert" className="rounded-2xl border-2 border-bad bg-[#ffe9ec] p-3 font-semibold text-bad">{error}</div>}
          <div>
            <label htmlFor="game-pin" className="label">Game PIN</label>
            <input id="game-pin" type="text" inputMode="numeric" autoComplete="off" value={pin} placeholder="000000" maxLength={6} required
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="field text-center font-display text-4xl font-extrabold tracking-[.2em] placeholder:text-ink/20" />
          </div>
          <div>
            <label htmlFor="nickname" className="label">Nickname</label>
            <input id="nickname" type="text" autoComplete="nickname" value={nickname} placeholder="What should we call you?" maxLength={20} required
              onChange={(e) => setNickname(e.target.value.slice(0, 20))} className="field text-lg" />
          </div>
          <button type="submit" disabled={loading || pin.length < 6 || !nickname.trim()} className="btn btn-sun btn-big w-full">
            {loading ? 'Joining…' : 'Join game'}
          </button>
        </form>

        <p className="hint mt-5 text-center text-sm">Your nickname is only used for this game.</p>
        {loadPracticeToken() && <button onClick={() => navigate('/practice')} className="mx-auto mt-3 block font-bold text-white underline underline-offset-4 hover:text-sun">Practise my mistakes</button>}
        <button onClick={() => navigate('/login')} className="mx-auto mt-3 block font-bold text-white underline underline-offset-4 hover:text-sun">Host a game instead</button>
      </div>
    </main>
  );
};

export default PlayerJoinPage;
