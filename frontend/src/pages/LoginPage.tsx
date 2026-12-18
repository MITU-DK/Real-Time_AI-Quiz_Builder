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
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* The arena: what players will see on the big screen. */}
      <section className="on-ink live flex flex-col justify-between gap-12 px-6 py-8 sm:px-12 sm:py-12 lg:min-h-screen">
        <Link to="/" aria-label="QuizArena home" className="self-start"><Logo onInk /></Link>
        <div>
          <p className="font-display text-xl font-semibold text-white/80">Players type this on their phones</p>
          <div className="mt-4"><PinTiles value="482917" className="text-[clamp(3.2rem,9vw,6.5rem)]" /></div>
          <h2 className="mt-10 max-w-[18ch] text-4xl font-extrabold leading-[1.05] text-white sm:text-5xl">Run a quiz your class wants to play.</h2>
          <p className="hint mt-4 max-w-[46ch] text-lg">Write it with AI from a topic or your own notes, host it live in the room, or send it home as an assignment.</p>
        </div>
        <button type="button" onClick={() => navigate('/play')} className="btn btn-sun btn-big self-start">I have a game PIN</button>
      </section>

      <main className="flex items-center justify-center px-6 py-12 sm:px-12">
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
              {isRegister && <p className="hint mt-1">At least 8 characters.</p>}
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
