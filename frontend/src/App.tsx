import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './store/useAuthStore';
import { useGameStore } from './store/useGameStore';
import { Link } from 'react-router-dom';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import HostGamePage from './pages/HostGamePage';
import PlayerJoinPage from './pages/PlayerJoinPage';
import PlayerGamePage from './pages/PlayerGamePage';
import PastResultsPage from './pages/PastResultsPage';
import QuizDetailPage from './pages/QuizDetailPage';

// Protected Route Wrapper 
const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const isAuth = useAuthStore((s) => s.isAuthenticated);
  return isAuth ? <>{children}</> : <Navigate to="/" replace />;
};

function GameScreen({ children, back }: { children: React.ReactNode; back: string }) {
  const error = useGameStore(state => state.error);
  return <>{error && <div role="alert" className="fixed top-2 inset-x-2 z-50 mx-auto max-w-lg rounded bg-white p-3 shadow">
    {error} <Link className="underline" to={back}>Leave game</Link>
  </div>}{children}</>;
}

const App = () => {
  const hydrate = useAuthStore((s) => s.hydrate);

  // Restore auth session on app start.
  useEffect(() => {
    hydrate();
  }, []);

  return (
    <BrowserRouter>
      <Routes>
        {/* --------Public routes-------- */}
        <Route path="/" element={<LoginPage />} />
        <Route path="/play" element={<PlayerJoinPage />} />
        <Route path="/play/:pin" element={<GameScreen back="/play"><PlayerGamePage /></GameScreen>} />

        {/*---------- Protected host route-----------s */}
        <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
        <Route path="/host/:pin" element={<ProtectedRoute><GameScreen back="/dashboard"><HostGamePage /></GameScreen></ProtectedRoute>} />
        <Route path="/results/:pin" element={<ProtectedRoute><PastResultsPage /></ProtectedRoute>} />
        <Route path="/quiz/:id" element={<ProtectedRoute><QuizDetailPage /></ProtectedRoute>} />
      </Routes>
    </BrowserRouter>
  );


};

export default App;
