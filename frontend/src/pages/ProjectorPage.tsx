import { useEffect } from 'react';
import { useHostGame } from './useHostGame';
import HostPhaseView from '../components/host/HostPhaseView';

// /host/:pin/screen — a read-only, large-text view of the game for a classroom screen. It joins the room as the
// host (so the host must be signed in) but offers no controls. Text is scaled by raising the root font size.
const ProjectorPage = () => {
  const game = useHostGame();
  useEffect(() => {
    const root = document.documentElement;
    const previous = root.style.fontSize;
    root.style.fontSize = '125%';
    return () => { root.style.fontSize = previous; };
  }, []);
  return <HostPhaseView game={game} readOnly />;
};

export default ProjectorPage;
