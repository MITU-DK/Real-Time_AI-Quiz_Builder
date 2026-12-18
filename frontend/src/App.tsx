import AssignmentPlayPage from './pages/AssignmentPlayPage';
import AssignmentPage from './pages/AssignmentPage';
import ProjectorPage from './pages/ProjectorPage';
import PhaseAnnouncer from './components/shared/PhaseAnnouncer';
import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './store/useAuthStore';
import { useGameStore } from './store/useGameStore';
import { Link } from 'react-router-dom';
import LandingPage from './pages/LandingPage';
import LibraryPage from './pages/LibraryPage';
import LibraryQuizPage from './pages/LibraryQuizPage';
import PracticePage from './pages/PracticePage';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import HostGamePage from './pages/HostGamePage';
import PlayerJoinPage from './pages/PlayerJoinPage';
import PlayerGamePage from './pages/PlayerGamePage';
import PastResultsPage from './pages/PastResultsPage';
import QuizDetailPage from './pages/QuizDetailPage';
import NewQuizPage from './pages/NewQuizPage';

// Protected Route Wrapper 
const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const isAuth = useAuthStore((s) => s.isAuthenticated);
  return isAuth ? <>{children}</> : <Navigate to="/login" replace />;
};

function GameScreen({ children, back }: { children: React.ReactNode; back: string }) {
  const error = useGameStore(state => state.error);
  return <><PhaseAnnouncer />{error && <div role="alert" className="fixed inset-x-3 top-3 z-50 mx-auto max-w-lg rounded-2xl border-[2.5px] border-ink bg-white p-4 font-semibold shadow-hard">
    {error} <Link className="font-extrabold text-brand-600 underline" to={back}>Leave game</Link>
  </div>}{children}</>;
}

const App = () => {
  const hydrate = useAuthStore((s) => s.hydrate);

  // Restore auth session on app start.
  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  return (
    <BrowserRouter>
      <Routes>
        {/* --------Public routes-------- */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/library" element={<LibraryPage />} />
        <Route path="/library/:id" element={<LibraryQuizPage />} />
        <Route path="/play" element={<PlayerJoinPage />} />
        <Route path="/practice" element={<PracticePage />} />
        <Route path="/a/:code" element={<AssignmentPlayPage />} />
        <Route path="/play/:pin" element={<GameScreen back="/play"><PlayerGamePage /></GameScreen>} />

        {/*---------- Protected host route-----------s */}
        <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
        <Route path="/host/:pin" element={<ProtectedRoute><GameScreen back="/dashboard"><HostGamePage /></GameScreen></ProtectedRoute>} />
        <Route path="/host/:pin/screen" element={<ProtectedRoute><GameScreen back="/dashboard"><ProjectorPage /></GameScreen></ProtectedRoute>} />
        <Route path="/results/:pin" element={<ProtectedRoute><PastResultsPage /></ProtectedRoute>} />
        <Route path="/assignment/:id" element={<ProtectedRoute><AssignmentPage /></ProtectedRoute>} />
        <Route path="/quiz/new" element={<ProtectedRoute><NewQuizPage /></ProtectedRoute>} />
        <Route path="/quiz/:id" element={<ProtectedRoute><QuizDetailPage /></ProtectedRoute>} />
      </Routes>
    </BrowserRouter>
  );


};

export default App;
