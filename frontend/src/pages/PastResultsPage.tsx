import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { errorMessage, getGameReport, getGameResults } from '../services/api';
import { downloadCsv, questionsCsv, standingsCsv } from '../services/report';
import TeamStandings from '../components/shared/TeamStandings';
import type { GameReport, GameResultEntry, TeamStanding } from '../types';
import QuestionBars from '../components/host/QuestionBars';
import LeaderboardRow from '../components/shared/LeaderboardRow';
import Confetti from '../components/shared/Confetti';
import Podium from '../components/shared/Podium';


const PastResultsPage = () => {
  const { pin } = useParams<{ pin: string }>();
  const navigate = useNavigate();
  
  const [loaded, setLoaded] = useState<{ pin: string; players: GameResultEntry[]; teams: TeamStanding[]; error: string | null } | null>(null);
  const [tab, setTab] = useState<'standings' | 'questions'>('standings');
  const [report, setReport] = useState<{ pin: string; data: GameReport | null; error: string | null } | null>(null);

  useEffect(() => {
    if (!pin) return;
    // A new PIN aborts the old request; results are keyed by PIN so none can show under another.
    const controller = new AbortController();
    getGameResults(pin, controller.signal)
      .then((data) => setLoaded({ pin, players: data.players, teams: data.teams, error: null }))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setLoaded({ pin, players: [], teams: [], error: errorMessage(err, 'Failed to fetch game results') });
      });
    return () => controller.abort();
  }, [pin]);

  // The report is fetched the first time its tab is opened.
  useEffect(() => {
    if (!pin || tab !== 'questions' || report?.pin === pin) return;
    const controller = new AbortController();
    getGameReport(pin, controller.signal)
      .then(data => setReport({ pin, data, error: null }))
      .catch((err: unknown) => {
        if (!controller.signal.aborted) setReport({ pin, data: null, error: errorMessage(err, 'Could not load the report.') });
      });
    return () => controller.abort();
  }, [pin, tab, report?.pin]);

  const shownReport = report?.pin === pin ? report : null;
  const reportData = shownReport?.data ?? null;
  const current = loaded?.pin === pin ? loaded : null;
  const loading = !!pin && !current;
  const error = pin ? current?.error ?? null : 'Game PIN is missing.';
  const players = current?.players ?? [];
  const teams = current?.teams ?? [];

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <p className="text-slate-500 animate-pulse">Loading results for {pin}...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-8 text-center">
        <p className="text-red-500 font-bold mb-4">{error}</p>
        <button
          onClick={() => navigate('/dashboard')}
          className="px-6 py-2 bg-slate-200 text-slate-700 font-bold rounded-lg hover:bg-slate-300 transition-colors"
        >
          Go to Dashboard
        </button>
      </div>
    );
  }

  const ranked = players.filter(player => player.finalRank !== null);
  const unranked = players.filter(player => player.finalRank === null);

  return (
    <div className="min-h-screen bg-gradient-to-br from-amber-50 to-orange-50 flex flex-col items-center justify-center p-8 relative overflow-hidden">
      <Confetti />

      <h2 className="text-4xl font-bold text-slate-800 font-[Outfit] mb-2 animate-fade-in z-10">
        🏆 Results for PIN: {pin}
      </h2>
      <p className="text-slate-500 mb-6 animate-fade-in z-10">Historical Standings</p>

      <div role="tablist" aria-label="Results view" className="flex gap-2 mb-8 z-10">
        {(['standings', 'questions'] as const).map(name => (
          <button key={name} role="tab" id={`tab-${name}`} aria-selected={tab === name} aria-controls={`panel-${name}`}
            onClick={() => setTab(name)}
            className={`px-5 py-2 rounded-xl font-semibold cursor-pointer transition-colors ${tab === name ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-100'}`}>
            {name === 'standings' ? 'Standings' : 'Questions'}
          </button>
        ))}
      </div>

      {tab === 'questions' ? (
        <div role="tabpanel" id="panel-questions" aria-labelledby="tab-questions" className="w-full flex flex-col items-center mb-8">
          {!shownReport && <p className="text-slate-500 animate-pulse">Loading the report…</p>}
          {shownReport?.error && <p className="text-red-500 font-bold">{shownReport.error}</p>}
          {reportData && <>
            <div className="flex gap-3 mb-6 z-10">
              <button onClick={() => downloadCsv(`quizarena-${pin}-standings.csv`, standingsCsv(reportData.players))}
                className="px-4 py-2 bg-white text-blue-600 font-semibold rounded-xl shadow cursor-pointer">Download standings CSV</button>
              <button onClick={() => downloadCsv(`quizarena-${pin}-questions.csv`, questionsCsv(reportData.questions))}
                className="px-4 py-2 bg-white text-blue-600 font-semibold rounded-xl shadow cursor-pointer">Download questions CSV</button>
            </div>
            <QuestionBars questions={reportData.questions} />
          </>}
        </div>
      ) : (
      <div role="tabpanel" id="panel-standings" aria-labelledby="tab-standings" className="w-full flex flex-col items-center">
      <Podium entries={ranked.map(({ playerId, nickname, score, finalRank }) => ({ playerId, nickname, score, rank: finalRank! }))} />

      {/* Rest of the ranked players */}
      {ranked.some(entry => entry.finalRank! > 3) && (
        <div className="w-full max-w-lg space-y-2 z-10 mb-8">
          {ranked.filter(entry => entry.finalRank! > 3).map((entry, i) => (
            <LeaderboardRow key={entry.playerId} entry={entry} rank={entry.finalRank!} delay={i * 80} />
          ))}
        </div>
      )}

      <div className="mb-8"><TeamStandings teams={teams} /></div>

      {unranked.length > 0 && (
        <section className="w-full max-w-lg z-10 mb-8" aria-label="Unranked players">
          <h3 className="text-sm font-semibold text-slate-500 mb-2">Unranked (joined but never entered the game)</h3>
          <ul className="space-y-2">
            {unranked.map(player => (
              <li key={player.playerId} className="flex items-center justify-between rounded-xl border border-slate-200 bg-white/70 px-4 py-3 text-slate-600">
                <span>{player.nickname}</span><span>{player.score} pts</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      </div>
      )}

      {/* Back to dashboard */}
      <div className="mt-4 z-10">
        <button
          onClick={() => navigate('/dashboard')}
          className="px-8 py-3 bg-white text-blue-600 font-bold rounded-xl shadow-lg hover:shadow-xl transition-all cursor-pointer"
        >
          Back to Dashboard
        </button>
      </div>
    </div>
  );
};

export default PastResultsPage;
