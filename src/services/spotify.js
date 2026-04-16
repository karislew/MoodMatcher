const CLIENT_ID = import.meta.env.VITE_SPOTIFY_CLIENT_ID;
const REDIRECT_URI = import.meta.env.VITE_REDIRECT_URI || 'http://127.0.0.1:5173/callback';
const SCOPES = [
  'user-top-read',
  'user-library-read',
  'playlist-read-private',
  'user-read-recently-played',
].join(' ');

// --- PKCE helpers ---
function generateCodeVerifier(length = 128) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const array = new Uint8Array(length);
  crypto.getRandomValues(array);
  return Array.from(array, (b) => chars[b % chars.length]).join('');
}

async function generateCodeChallenge(verifier) {
  const data = new TextEncoder().encode(verifier);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export async function initiateSpotifyLogin() {
  const verifier = generateCodeVerifier();
  const challenge = await generateCodeChallenge(verifier);
  sessionStorage.setItem('pkce_verifier', verifier);

  const params = new URLSearchParams({
    client_id: CLIENT_ID,
    response_type: 'code',
    redirect_uri: REDIRECT_URI,
    scope: SCOPES,
    code_challenge_method: 'S256',
    code_challenge: challenge,
  });

  window.location.href = `https://accounts.spotify.com/authorize?${params}`;
}

export async function exchangeCodeForToken(code) {
  const verifier = sessionStorage.getItem('pkce_verifier');
  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    grant_type: 'authorization_code',
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: verifier,
  });

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!res.ok) throw new Error('Token exchange failed');
  const data = await res.json();
  const expiresAt = Date.now() + data.expires_in * 1000;
  localStorage.setItem('spotify_token', data.access_token);
  localStorage.setItem('spotify_refresh_token', data.refresh_token);
  localStorage.setItem('spotify_expires_at', expiresAt);
  sessionStorage.removeItem('pkce_verifier');
  return data.access_token;
}

export async function refreshAccessToken() {
  const refreshToken = localStorage.getItem('spotify_refresh_token');
  if (!refreshToken) throw new Error('No refresh token');

  const body = new URLSearchParams({
    client_id: CLIENT_ID,
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
  });

  const res = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });

  if (!res.ok) throw new Error('Token refresh failed');
  const data = await res.json();
  const expiresAt = Date.now() + data.expires_in * 1000;
  localStorage.setItem('spotify_token', data.access_token);
  localStorage.setItem('spotify_expires_at', expiresAt);
  return data.access_token;
}

export function getStoredToken() {
  const token = localStorage.getItem('spotify_token');
  const expiresAt = parseInt(localStorage.getItem('spotify_expires_at') || '0');
  if (!token || Date.now() > expiresAt) return null;
  return token;
}

export function logout() {
  localStorage.removeItem('spotify_token');
  localStorage.removeItem('spotify_refresh_token');
  localStorage.removeItem('spotify_expires_at');
}

async function spotifyFetch(endpoint, token) {
  // Always use the freshest token available
  const freshToken = localStorage.getItem('spotify_token') || token;

  async function doFetch(t) {
    return fetch(`https://api.spotify.com/v1${endpoint}`, {
      headers: { Authorization: `Bearer ${t}` },
    });
  }

  let res = await doFetch(freshToken);

  // Refresh and retry on any auth error
  if (res.status === 401 || res.status === 400) {
    const body = await res.json().catch(() => ({}));
    const msg = (body?.error?.message || '').toLowerCase();
    if (res.status === 401 || msg.includes('token') || msg.includes('expired') || msg.includes('invalid')) {
      try {
        const newToken = await refreshAccessToken();
        localStorage.setItem('spotify_token', newToken);
        res = await doFetch(newToken);
        if (res.ok) return res.json();
      } catch {
        logout();
        throw new Error('Session expired. Please reconnect Spotify.');
      }
    }
    const errBody = await res.json().catch(() => ({}));
    throw new Error(`Spotify ${res.status}: ${errBody?.error?.message || endpoint}`);
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(`Spotify ${res.status}: ${body?.error?.message || endpoint}`);
  }
  return res.json();
}

export async function getTopTracks(token, limit = 20) {
  const data = await spotifyFetch(`/me/top/tracks?limit=${limit}&time_range=medium_term`, token);
  return data.items;
}

export async function getTopArtists(token, limit = 10) {
  const data = await spotifyFetch(`/me/top/artists?limit=${limit}&time_range=medium_term`, token);
  return data.items;
}

export async function getSavedTracks(token, limit = 20) {
  const data = await spotifyFetch(`/me/tracks?limit=${limit}`, token);
  return data.items.map((i) => i.track);
}

export async function getArtistsByIds(token, artistIds) {
  if (!artistIds.length) return [];
  // Spotify allows up to 50 per request
  const ids = [...new Set(artistIds)].slice(0, 50).join(',');
  const data = await spotifyFetch(`/artists?ids=${ids}`, token);
  return data.artists || [];
}

export async function getRecentlyPlayed(token, limit = 20) {
  const data = await spotifyFetch(`/me/player/recently-played?limit=${limit}`, token);
  return data.items.map((i) => i.track);
}

export async function searchTracks(token, query, limit = 8) {
  const params = new URLSearchParams({ q: query, type: 'track', limit: Math.min(limit * 2, 50) });
  const data = await spotifyFetch(`/search?${params}`, token);

  const blacklist = [
    // Covers/karaoke
    'karaoke', 'tribute', 'cover', 'made famous', 'originally performed',
    'instrumental version', 'backing track', 'in the style of',
    // Compilations/mixes/playlists masquerading as tracks
    'music', 'songs', 'hits', 'playlist', 'collection', 'greatest hits',
    'best of', 'top hits', 'mix', 'medley', 'mashup', 'workout', 'study',
    'sleep', 'relaxing', 'background', 'ambient sounds', 'white noise',
    // Fake/spam artist patterns
    'various artists', 'unknown artist', 'all stars', 'music factory',
  ];

  // Also filter out tracks where the artist name looks like a fake/compilation act
  const suspiciousArtistPatterns = [
    /music$/i, /songs$/i, /hits$/i, /sounds$/i, /records$/i,
    /^the \w+ band$/i, /allstars/i, /all stars/i,
  ];

  return data.tracks.items
    .filter((track) => {
      const albumName = track.album?.name?.toLowerCase() || '';
      const artistName = track.artists?.[0]?.name?.toLowerCase() || '';
      const trackName = track.name?.toLowerCase() || '';

      if (blacklist.some((kw) => albumName.includes(kw) || artistName.includes(kw) || trackName.includes(kw))) return false;
      if (suspiciousArtistPatterns.some((p) => p.test(track.artists?.[0]?.name || ''))) return false;

      // Must have album art (real releases always do)
      if (!track.album?.images?.length) return false;

      // Filter out tracks with very low popularity (likely obscure covers/spam)
      if (track.popularity < 15) return false;

      return true;
    })
    .slice(0, limit);
}

/**
 * Fetch audio features for up to 100 track IDs at once.
 * Returns a map of { trackId -> features }
 * Features include: energy, valence, danceability, acousticness, tempo, instrumentalness, loudness
 */
export async function getAudioFeatures(token, trackIds) {
  if (!trackIds.length) return {};
  const ids = trackIds.slice(0, 100).join(',');
  const data = await spotifyFetch(`/audio-features?ids=${ids}`, token);
  const map = {};
  for (const f of data.audio_features || []) {
    if (f) map[f.id] = f;
  }
  return map;
}

/**
 * Search for tracks using Spotify's recommendation engine seeded by
 * the user's top artists/tracks + target audio feature values derived
 * from the image vibe. This surfaces songs the user would like but
 * may not have heard yet.
 */
export async function getRecommendations(token, { seedArtists = [], seedTracks = [], targetFeatures = {} }) {
  const params = new URLSearchParams({
    limit: 20,
    seed_artists: seedArtists.slice(0, 2).join(','),
    seed_tracks: seedTracks.slice(0, 3).join(','),
    ...Object.fromEntries(
      Object.entries(targetFeatures).map(([k, v]) => [`target_${k}`, v])
    ),
  });
  const data = await spotifyFetch(`/recommendations?${params}`, token);
  return (data.tracks || []).filter((track) => {
    const albumName = track.album?.name?.toLowerCase() || '';
    const artistName = track.artists?.[0]?.name?.toLowerCase() || '';
    const blacklist = ['karaoke', 'tribute', 'cover', 'made famous', 'originally', 'instrumental version', 'backing track'];
    return !blacklist.some((kw) => albumName.includes(kw) || artistName.includes(kw));
  });
}
