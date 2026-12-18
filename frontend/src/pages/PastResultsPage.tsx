import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { errorMessage, getGameReport, getGameResults } from '../services/api';
import { downloadCsv, questionsCsv, standingsCsv } from '../services/report';
import TeamStandings from '../components/shared/TeamStandings';
import type { GameReport, GameResultEntry, TeamStanding } from '../types';
import QuestionBars from '../components/host/QuestionBars';
import WeakSpots from '../components/host/WeakSpots';
import LeaderboardRow from '../components/shared/LeaderboardRow';
import Confetti from '../components/shared/Confetti';
import Podium from '../components/shared/Podium';
import TeacherHeader from '../components/shared/TeacherHeader';
import PinTiles from '../components/shared/PinTiles';
import { ArrowLeft, Download } from 'lucide-react';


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

  const shell = (content: React.ReactNode) => (
    <div className="min-h-screen">
      <TeacherHeader>
        <button onClick={() => navigate('/dashboard')} className="btn btn-quiet"><ArrowLeft size={17} aria-hidden="true" />Back to dashboard</button>
      </TeacherHeader>
      <main className="mx-auto max-w-[960px] px-5 py-10 sm:px-8">{content}</main>
    </div>
  );

  if (loading) return shell(<p role="status" className="hint animate-pulse-slow py-16 text-center text-lg">Loading results for {pin}…</p>);

  if (error) {
    return shell(
      <div role="alert" className="panel mx-auto max-w-lg p-8 text-center">
        <p className="mb-4 text-xl font-bold text-bad">{error}</p>
        <button onClick={() => navigate('/dashboard')} className="btn btn-primary">Go to dashboard</button>
      </div>);
  }

  const ranked = players.filter(player => player.finalRank !== null);
  const unranked = players.filter(player => player.finalRank === null);

  return shell(<>
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-4xl font-extrabold sm:text-5xl">Game results</h1>
        <p className="hint mt-2 flex items-center gap-3 text-lg">PIN <PinTiles value={pin ?? ''} className="text-2xl" /></p>
      </div>
      <div role="tablist" aria-label="Results view" className="inline-flex rounded-2xl border-2 border-ink bg-brand-50 p-1">
        {(['standings', 'questions'] as const).map(name => (
          <button key={name} role="tab" id={`tab-${name}`} aria-selected={tab === name} aria-controls={`panel-${name}`} onClick={() => setTab(name)}
            className={`rounded-xl px-5 py-2 font-bold transition ${tab === name ? 'bg-ink text-white' : 'hover:bg-white'}`}>
            {name === 'standings' ? 'Standings' : 'Questions'}
          </button>
        ))}
      </div>
    </div>

    {tab === 'questions' ? (
      <div role="tabpanel" id="panel-questions" aria-labelledby="tab-questions" className="flex flex-col gap-6">
        {!shownReport && <p role="status" className="hint animate-pulse-slow">Loading the report…</p>}
        {shownReport?.error && <p role="alert" className="font-bold text-bad">{shownReport.error}</p>}
        {reportData && <>
          <div className="flex flex-wrap gap-3">
            <button onClick={() => downloadCsv(`quizarena-${pin}-standings.csv`, standingsCsv(reportData.players))} className="btn"><Download size={17} aria-hidden="true" />Download standings CSV</button>
            <button onClick={() => downloadCsv(`quizarena-${pin}-questions.csv`, questionsCsv(reportData.questions))} className="btn"><Download size={17} aria-hidden="true" />Download questions CSV</button>
          </div>
          <WeakSpots pin={pin!} initial={reportData.summary ?? null} />
          <QuestionBars questions={reportData.questions} />
        </>}
      </div>
    ) : (
      <div role="tabpanel" id="panel-standings" aria-labelledby="tab-standings">
        <div className="live on-ink relative flex !min-h-0 flex-col items-center overflow-hidden rounded-[28px] border-[2.5px] border-ink px-5 py-10 shadow-hard">
          <Confetti />
          <p className="hint z-10 mb-8 text-lg">Final standings</p>
          <Podium entries={ranked.map(({ playerId, nickname, score, finalRank }) => ({ playerId, nickname, score, rank: finalRank! }))} />

          {ranked.some(entry => entry.finalRank! > 3) && (
            <ol className="z-10 mb-8 w-full max-w-xl space-y-2" aria-label="Other players">
              {ranked.filter(entry => entry.finalRank! > 3).map((entry, i) => (
                <LeaderboardRow key={entry.playerId} entry={entry} rank={entry.finalRank!} delay={i * 60} />
              ))}
            </ol>
          )}
          <TeamStandings teams={teams} />
        </div>

        {unranked.length > 0 && (
          <section className="mt-8" aria-label="Unranked players">
            <h2 className="mb-2 text-xl font-extrabold">Unranked</h2>
            <p className="hint mb-3 text-sm">These players joined but never entered the game.</p>
            <ul className="panel-flat divide-y-2 divide-ink/10">
              {unranked.map(player => (
                <li key={player.playerId} className="flex items-center justify-between px-4 py-3 font-semibold">
                  <span>{player.nickname}</span><span>{player.score} pts</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    )}
  </>);
};

export default PastResultsPage;
