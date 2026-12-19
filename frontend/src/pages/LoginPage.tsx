import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import Logo from '../components/shared/Logo';
import PinTiles from '../components/shared/PinTiles';
import { useLogin } from './useLogin';

const LoginPage = () => {
  const { isRegister, setIsRegister, email, setEmail, password, setPassword, displayName, setDisplayName, error, setError, loading, handleSubmit, navigate, signedIn, next } = useLogin();
  const [showPassword, setShowPassword] = useState(false);
  const clear = <T,>(set: (value: T) => void) => (value: T) => { set(value); if (error) setError(''); };

  if (signedIn) return <Navigate to={next} replace />;

  return (
    <div className="flex min-h-screen flex-col lg:grid lg:grid-cols-[1.05fr_1fr]">
      {/* The arena: what players will see on the big screen. On a small window only its bar is left, so the form comes first. */}
      <section className="on-ink flex items-center justify-between gap-3 bg-ink px-4 py-4 text-white sm:px-8 lg:min-h-screen lg:flex-col lg:items-start lg:gap-12 lg:px-12 lg:py-12">
        <Link to="/" aria-label="Quizmat home" className="flex-none"><Logo onInk /></Link>
        <div className="live hidden !min-h-0 lg:block">
          <p className="font-display text-xl font-semibold text-white/80">Players type this on their phones</p>
          <div className="mt-4"><PinTiles value="482917" className="text-[clamp(3.2rem,6.6vw,6.5rem)]" /></div>
          <h2 className="mt-10 max-w-[18ch] text-5xl font-extrabold leading-[1.05]">Run a quiz your class wants to play.</h2>
          <p className="hint mt-4 max-w-[46ch] !text-lg">Write it with AI from a topic or your own notes, host it live in the room, or send it home as an assignment.</p>
        </div>
        <button type="button" onClick={() => navigate('/play')} aria-label="I have a game PIN" className="btn btn-sun whitespace-nowrap lg:px-[1.6rem] lg:py-4 lg:text-lg">
          <span className="max-[390px]:hidden">I have a game PIN</span><span className="min-[390px]:hidden">Game PIN</span>
        </button>
      </section>

      <main className="flex flex-1 items-start justify-center px-5 py-12 sm:px-12 sm:py-16 lg:items-center">
        <div className="w-full max-w-[420px]">
          <h1 className="text-4xl font-extrabold">{isRegister ? 'Create your teacher account' : 'Welcome back'}</h1>
          <p className="hint mt-2 text-lg">{isRegister ? 'It takes under a minute.' : next === '/dashboard' ? 'Sign in to your quizzes.' : 'Sign in, and you can copy the quiz.'}</p>

          <form className="mt-8 space-y-5" onSubmit={handleSubmit} noValidate={false}>
            {error && <div role="alert" className="rounded-2xl border-2 border-bad bg-[#ffe9ec] p-3.5 font-semibold text-bad">{error}</div>}
            {isRegister && (
              <div>
                <label htmlFor="displayName" className="label">Display name</label>
                <input id="displayName" type="text" autoComplete="name" required value={displayName} onChange={(e) => clear(setDisplayName)(e.target.value)} placeholder="Ms. Douglas" className="field" />
              </div>
            )}
            <div>
              <label htmlFor="email" className="label">Email</label>
              <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => clear(setEmail)(e.target.value)} placeholder="you@school.edu" className="field" />
            </div>
            <div>
              <label htmlFor="password" className="label">Password</label>
              <div className="relative">
                <input id="password" type={showPassword ? 'text' : 'password'} autoComplete={isRegister ? 'new-password' : 'current-password'} required minLength={isRegister ? 8 : undefined}
                  value={password} onChange={(e) => clear(setPassword)(e.target.value)} className="field pr-12" />
                <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? 'Hide password' : 'Show password'} aria-pressed={showPassword} aria-controls="password"
                  className="absolute right-2 top-1/2 grid h-9 w-9 -translate-y-1/2 place-items-center rounded-lg hover:bg-brand-50">
                  {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
              {isRegister && <p className="hint mt-1">At least 8 characters, not counting spaces at the start or end.</p>}
            </div>
            <button type="submit" disabled={loading} className="btn btn-primary btn-big w-full">
              {loading ? (isRegister ? 'Creating account…' : 'Signing in…') : isRegister ? 'Create account' : 'Sign in'}
            </button>
          </form>

          <p className="mt-8 text-center font-medium">
            {isRegister ? 'Already have an account?' : 'New here?'}{' '}
            <button type="button" onClick={() => { setIsRegister(!isRegister); setError(''); }} className="font-extrabold text-brand-600 underline underline-offset-4 hover:text-brand-700">
              {isRegister ? 'Sign in' : 'Register'}
            </button>
          </p>
        </div>
      </main>
    </div>
  );
};

export default LoginPage;
