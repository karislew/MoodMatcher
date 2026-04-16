import { useState, useEffect } from 'react';
import {
  getStoredToken,
  exchangeCodeForToken,
  refreshAccessToken,
  logout as spotifyLogout,
} from '../services/spotify';

export function useSpotifyAuth() {
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function init() {
      // Handle callback with auth code
      const params = new URLSearchParams(window.location.search);
      const code = params.get('code');

      if (code) {
        try {
          const t = await exchangeCodeForToken(code);
          setToken(t);
          // Clean up URL
          window.history.replaceState({}, '', '/');
        } catch (e) {
          console.error('Auth error:', e);
        }
        setLoading(false);
        return;
      }

      // Try stored token
      const stored = getStoredToken();
      if (stored) {
        setToken(stored);
        setLoading(false);
        return;
      }

      // Try refresh
      try {
        const refreshed = await refreshAccessToken();
        setToken(refreshed);
      } catch {
        // Not logged in
      }
      setLoading(false);
    }

    init();
  }, []);

  function logout() {
    spotifyLogout();
    setToken(null);
  }

  return { token, loading, logout };
}
