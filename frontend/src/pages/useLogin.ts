import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { errorMessage, loginUser, registerUser } from '../services/api';
import { safeNext } from '../services/library';
import { useAuthStore } from '../store/useAuthStore';

export const useLogin = () => {
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const [isRegister, setIsRegister] = useState(params.has('new'));
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const login = useAuthStore((s) => s.login);
  const signedIn = useAuthStore((s) => s.isAuthenticated);
  const navigate = useNavigate();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      const data = isRegister
        ? await registerUser(email, password, displayName)
        : await loginUser(email, password);
      login(data.token, data.user);
    } catch (err) {
      setError(errorMessage(err, 'Something went wrong.'));
    } finally {
      setLoading(false);
    }
  };

  return {
    isRegister,
    setIsRegister,
    email,
    setEmail,
    password,
    setPassword,
    displayName,
    setDisplayName,
    error,
    setError,
    loading,
    handleSubmit,
    navigate,
    signedIn, // the page moves on to `next` as soon as this is true
    next
  };
};
