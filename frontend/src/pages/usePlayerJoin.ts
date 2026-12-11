import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { connectSocket } from '../services/socket';
import { useGameStore } from '../store/useGameStore';

export const usePlayerJoin = () => {
  const [pin, setPin] = useState('');
  const [nickname, setNickname] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const setStorePin = useGameStore((s) => s.setPin);
  const setMyPlayer = useGameStore((s) => s.setMyPlayer);
  const setPhase = useGameStore((s) => s.setPhase);

  const navigate = useNavigate();

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pin.trim() || !nickname.trim()) return;
    setError('');
    setLoading(true);

    const socket = connectSocket();

    socket.off('player_registered');
    socket.off('error');
    socket.once('player_registered', (data: { playerId: number; nickname: string; pin: string; resumeToken: string }) => {
      socket.off('error');
      setStorePin(data.pin);
      setMyPlayer(data.playerId, data.nickname);
      setPhase('lobby');
      sessionStorage.setItem(`player:${data.pin}`, JSON.stringify(data));
      navigate(`/play/${data.pin}`);
    });

    // Listen for errors
    socket.on('error', (msg: string) => {
      setError(msg);
      setLoading(false);
    });

    // Emit join
    socket.emit('join_room', { pin: pin.trim(), nickname: nickname.trim() });
  };

  return {
    pin,
    setPin,
    nickname,
    setNickname,
    error,
    loading,
    handleJoin,
    navigate
  };
};
