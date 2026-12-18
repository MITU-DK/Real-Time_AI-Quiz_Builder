//HostGamePage
// Orchestrates the host side of a live quiz game: connects to the socket, joins as host, and renders the screen for
// the current phase (see HostPhaseView, which the read-only projector view shares).

import { useHostGame } from './useHostGame';
import HostPhaseView from '../components/host/HostPhaseView';

const HostGamePage = () => <HostPhaseView game={useHostGame()} readOnly={false} />;

export default HostGamePage;
