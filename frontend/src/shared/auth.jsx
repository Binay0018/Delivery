import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  clearAccessToken,
  loginAccount,
  registerAccount,
  logoutAccount,
  refreshAccessToken,
  setAccessToken,
  setAuthFailureHandler,
} from './api.js';
import { createRealtimeSocket } from './socket.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [socket, setSocket] = useState(null);
  const [initializing, setInitializing] = useState(true);
  const [notice, setNotice] = useState('');
  const socketRef = useRef(null);
  const restorePromiseRef = useRef(null);

  const disconnectSocket = useCallback(() => {
    const current = socketRef.current;
    socketRef.current = null;
    setSocket(null);
    if (current) current.disconnect();
  }, []);

  const connectSocket = useCallback((token) => {
    disconnectSocket();

    const nextSocket = createRealtimeSocket(token);
    let triedRefresh = false;

    nextSocket.on('connect', () => {
      triedRefresh = false;
    });

    // Access tokens are short-lived. If a reconnect races with expiry, refresh
    // the session once and retry with the new token instead of logging out.
    nextSocket.on('auth:expired', async () => {
      try {
        const session = await refreshAccessToken();
        if (socketRef.current !== nextSocket) return;
        nextSocket.auth = { token: session.accessToken };
        nextSocket.connect();
      } catch {
        if (socketRef.current !== nextSocket) return;
        disconnectSocket();
        clearAccessToken();
        setUser(null);
      }
    });

    nextSocket.on('connect_error', async (error) => {
      const code = error?.data?.code;
      if (code !== 'ACCESS_TOKEN_EXPIRED' && code !== 'INVALID_ACCESS_TOKEN') {
        return;
      }

      if (triedRefresh) {
        if (socketRef.current === nextSocket) {
          disconnectSocket();
          clearAccessToken();
          setUser(null);
          setNotice('Your session expired. Please sign in again.');
        }
        return;
      }
      triedRefresh = true;

      try {
        const session = await refreshAccessToken();
        if (socketRef.current !== nextSocket) return;
        nextSocket.auth = { token: session.accessToken };
        setUser(session.user);
        nextSocket.connect();
      } catch {
        if (socketRef.current !== nextSocket) return;
        disconnectSocket();
        clearAccessToken();
        setUser(null);
        setNotice('Your session expired. Please sign in again.');
      }
    });

    socketRef.current = nextSocket;
    setSocket(nextSocket);
    return nextSocket;
  }, [disconnectSocket]);

  useEffect(() => {
    setAuthFailureHandler(() => {
      disconnectSocket();
      setUser(null);
      setNotice('Your session expired. Please sign in again.');
    });

    return () => setAuthFailureHandler(null);
  }, [disconnectSocket]);

  useEffect(() => {
    let cancelled = false;
    // Share a single session-restore promise across React StrictMode remounts
    // so dev mode does not fire two /auth/refresh calls on every page load.
    if (!restorePromiseRef.current) {
      restorePromiseRef.current = refreshAccessToken();
    }

    (async () => {
      try {
        const session = await restorePromiseRef.current;
        if (cancelled) return;
        setUser(session.user);
        connectSocket(session.accessToken);
      } catch {
        if (!cancelled) clearAccessToken();
      } finally {
        if (!cancelled) setInitializing(false);
      }
    })();

    return () => {
      cancelled = true;
      disconnectSocket();
    };
  }, [connectSocket, disconnectSocket]);

  const login = useCallback(async (credentials) => {
    const session = await loginAccount(credentials);
    setAccessToken(session.accessToken);
    setUser(session.user);
    setNotice('');
    connectSocket(session.accessToken);
    return session.user;
  }, [connectSocket]);

  const register = useCallback(async (details) => {
    const session = await registerAccount(details);
    setAccessToken(session.accessToken);
    setUser(session.user);
    setNotice('');
    connectSocket(session.accessToken);
    return session.user;
  }, [connectSocket]);

  const logout = useCallback(async () => {
    try {
      await logoutAccount();
    } catch {
      // Local cleanup still happens even if the API is unreachable.
    } finally {
      disconnectSocket();
      clearAccessToken();
      setUser(null);
      setNotice('');
    }
  }, [disconnectSocket]);

  const value = {
    user,
    socket,
    initializing,
    notice,
    login,
    register,
    logout,
    clearNotice: () => setNotice(''),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside an AuthProvider');
  }
  return context;
}
