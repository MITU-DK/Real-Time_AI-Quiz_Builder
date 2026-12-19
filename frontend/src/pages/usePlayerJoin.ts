import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { connectSocket, disconnectSocket } from '../services/socket';
import { useGameStore } from '../store/useGameStore';

interface Registration { playerId: number; nickname: string; pin: string; resumeToken: string }

// The credential of a player who already joined this game in this tab and came back to the join page.
const savedCredential = (pin: string): string | null => {
  try {
    const { resumeToken } = JSON.parse(sessionStorage.getItem(`player:${pin}`) ?? '{}') as { resumeToken?: unknown };
    return typeof resumeToken === 'string' && /^[a-f0-9]{64}$/.test(resumeToken) ? resumeToken : null;
  } catch { return null; }
};

export const usePlayerJoin = () => {
  const [params] = useSearchParams();
  const [pin, setPin] = useState(() => (params.get('pin') ?? '').replace(/\D/g, '').slice(0, 6));
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const cleanup = useRef<() => void>(() => {});
  const navigate = useNavigate();
  useEffect(() => () => cleanup.current(), []);

  const handleJoin = (event: React.FormEvent) => {
    event.preventDefault();
    if (loading || !pin.trim() || !nickname.trim()) return;
    cleanup.current();
    setError('');
    setLoading(true);
    const key = `join:${pin}:${nickname.trim()}`;
    const resumeToken = savedCredential(pin) ?? sessionStorage.getItem(key) ?? Array.from(crypto.getRandomValues(new Uint8Array(32)),
      byte => byte.toString(16).padStart(2, '0')).join('');
    sessionStorage.setItem(key, resumeToken);
    const socket = connectSocket();
    const fail = (message: string) => {
      cleanup.current();
      setError(message);
      setLoading(false);
    };
    const offline = () => fail('Could not connect. Check your connection and try again.');
    const registered = (data: Registration) => {
      if (data.pin !== pin || data.resumeToken !== resumeToken) return;
      cleanup.current();
      useGameStore.getState().resetGame();
      sessionStorage.setItem(`player:${pin}`, JSON.stringify(data));
      sessionStorage.removeItem(key);
      navigate(`/play/${pin}`);
    };
    const timer = window.setTimeout(() => fail('Joining timed out. Try again.'), 8000);
    cleanup.current = () => {
      clearTimeout(timer);
      socket.off('player_registered', registered);
      socket.off('error', fail);
      socket.off('connect_error', offline);
      disconnectSocket();
      cleanup.current = () => {};
    };
    socket.on('player_registered', registered);
    socket.once('error', fail);
    socket.once('connect_error', offline);
    socket.emit('join_room', { pin, nickname: nickname.trim(), resumeToken });
  };

  return { pin, setPin, nickname, setNickname, error, loading, handleJoin, navigate };
};
