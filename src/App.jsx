import { useState } from 'react';
import { useSpotifyAuth } from './hooks/useSpotifyAuth';
import { initiateSpotifyLogin } from './services/spotify';
import { analyzeImageVibe, analyzeMultipleImages } from './services/groq';
import {
  getTopTracks,
  getTopArtists,
  getSavedTracks,
  getRecentlyPlayed,
  searchTracks,
  refreshAccessToken,
} from './services/spotify';
import { vibeToAudioTargets } from './services/vibeToFeatures';
import { getTagsForArtists, scoreTagsAgainstMood, hasMoodConflict, getGenrePenalty } from './services/lastfm';
import ImageUpload from './components/ImageUpload';
import VibeDisplay from './components/VibeDisplay';
import RecommendationList from './components/RecommendationList';
import './App.css';

export default function App() {
  const { token, loading: authLoading, logout } = useSpotifyAuth();

  const [images, setImages] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem('mm_images') || '[]');
    } catch { return []; }
  });
  const [vibe, setVibe] = useState(null);
  const [recommendations, setRecommendations] = useState([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [error, setError] = useState(null);

  function handleImagesChange(updated) {
    setImages(updated);
    sessionStorage.setItem('mm_images', JSON.stringify(updated));
    setVibe(null);
    setRecommendations([]);
    setError(null);
  }

  async function handleAnalyze() {
    if (!images.length || !token) return;
    setAnalyzing(true);
    setError(null);
    setVibe(null);
    setRecommendations([]);

    try {
      // Proactively refresh token if within 2 minutes of expiry
      const expiresAt = parseInt(localStorage.getItem('spotify_expires_at') || '0');
      if (Date.now() > expiresAt - 120000) {
        try { await refreshAccessToken(); } catch { /* use existing */ }
      }

      // 1. Analyze image(s) vibe with Groq vision
      setStatusMsg('Reading the vibe...');
      const vibeResult = images.length === 1
        ? await analyzeImageVibe(images[0].base64)
        : await analyzeMultipleImages(images.map((i) => i.base64));
      setVibe(vibeResult);

      // 2. Convert vibe → audio target descriptors (used for search queries + scoring)
      const audioTargets = vibeToAudioTargets(vibeResult);

      // 3. Fetch user's Spotify data (only endpoints available to new apps)
      setStatusMsg('Pulling your Spotify data...');
      const [topTracks, topArtists, savedTracks, recentTracks] = await Promise.all([
        getTopTracks(token, 30),
        getTopArtists(token, 10),
        getSavedTracks(token, 30),
        getRecentlyPlayed(token, 25),
      ]);

      // 4. Build personalized search queries using vibe-aligned artists from user's library
      setStatusMsg('Searching for matches...');
      const topGenres = [...new Set(topArtists.flatMap((a) => a.genres || []))].slice(0, 8);

      // Determine target mood from image vibe
      const targetMood = audioTargets.valence > 0.6 ? 'happy'
        : audioTargets.valence < 0.4 ? 'sad'
        : audioTargets.energy > 0.7 ? 'energetic'
        : 'chill';

      // Pick user genres that align with the vibe
      const vibeAlignedGenres = topGenres.filter((g) => {
        const gc = classifyGenres([g]);
        return scoreVibeGenreMatch(gc, audioTargets) >= 0;
      }).slice(0, 3);

      // Fetch Last.fm tags for top artists to find which ones match the vibe
      const topArtistTagMap = await getTagsForArtists(topArtists.map((a) => a.name));

      // Find top artists whose tags MATCH the vibe — use these as search seeds
      const vibeMatchingArtists = topArtists
        .filter((a) => {
          const tags = topArtistTagMap[a.name] || [];
          return !hasMoodConflict(tags, targetMood) && scoreTagsAgainstMood(tags, targetMood, vibeResult.mood_tags) > 0.3;
        })
        .slice(0, 3)
        .map((a) => a.name);

      console.log('[Vibe-matching artists from your library]', vibeMatchingArtists);

      // Visible artists detected in image text (billboards, posters, merch etc.)
      const visibleArtists = (vibeResult.visible_artists || [])
        .map((a) => a.replace(/[^a-zA-Z0-9\s]/g, '').trim())
        .filter(Boolean);
      console.log('[Visible artists in image]', visibleArtists);

      // Search for visible artists directly — bypass vibe filter, always include them
      let visibleArtistTracks = [];
      if (visibleArtists.length > 0) {
        setStatusMsg('Finding songs from artists in your photo...');
        const visibleResults = await Promise.allSettled(
          visibleArtists.slice(0, 2).map((a) => searchTracks(token, a, 5))
        );
        visibleArtistTracks = visibleResults
          .filter((r) => r.status === 'fulfilled')
          .flatMap((r) => r.value)
          .map((t) => ({ track: t, source: 'visual', score: 1.0, tags: [] }));
        console.log('[Visual artist tracks found]', visibleArtistTracks.map((t) => t.track.name));
      }

      // Build queries: genre + library seeds (visible artists handled separately above)
      const visibleArtistQueries = visibleArtists.slice(0, 2);
      const genreQueries = vibeAlignedGenres.slice(0, 2).map((g) => `genre:"${g}"`);
      const artistSeedQueries = vibeMatchingArtists
        .slice(0, 2)
        .map((a) => a.replace(/[^a-zA-Z0-9\s]/g, '').trim())
        .filter(Boolean);

      const allQueries = [...new Set([
        ...visibleArtistQueries,
        ...genreQueries,
        ...artistSeedQueries,
      ])].filter(Boolean).slice(0, 5);

      console.log('[Search queries]', allQueries);

      const searchResults = await Promise.allSettled(
        allQueries.map((q) => searchTracks(token, q, 6))
      );
      const searchPool = deduplicateTracks(
        searchResults
          .filter((r) => r.status === 'fulfilled')
          .flatMap((r) => r.value)
          .map((t) => ({ track: t, source: 'search' }))
      );

      // 5. Build full candidate pool
      const userPool = deduplicateTracks([
        ...topTracks.map((t) => ({ track: t, source: 'top' })),
        ...recentTracks.map((t) => ({ track: t, source: 'recent' })),
        ...savedTracks.map((t) => ({ track: t, source: 'saved' })),
      ]);

      // Remove search results already in user library
      const freshSearchPool = searchPool.filter(
        (s) => !userPool.find((u) => u.track.id === s.track.id)
      );

      // 6. Fetch Last.fm tags for all unique artists in user pool
      // (top artists already fetched above — merge to avoid duplicate calls)
      setStatusMsg('Reading artist vibes...');
      const userPoolArtistNames = [...new Set(
        userPool.map((item) => item.track.artists[0]?.name).filter(Boolean)
      )].filter((name) => !topArtistTagMap[name]);
      const extraTagMap = await getTagsForArtists(userPoolArtistNames);
      const artistTagMap = { ...topArtistTagMap, ...extraTagMap };

      const topArtistIds = new Set(topArtists.map((a) => a.id));
      const topTrackIds = new Set(topTracks.map((t) => t.id));
      const recentIds = new Set(recentTracks.map((t) => t.id));

      // 7. Score every user track using Last.fm tags as primary signal
      const scoredUserTracks = userPool.map((item) => {
        const artistName = item.track.artists[0]?.name || '';
        const tags = artistTagMap[artistName] || [];

        // Hard filter: ANY conflict tag = excluded
        if (hasMoodConflict(tags, targetMood)) {
          return { ...item, score: -1 };
        }

        // If we have no tags at all, give a neutral score — don't boost unfairly
        const tagScore = tags.length > 0 ? scoreTagsAgainstMood(tags, targetMood, vibeResult.mood_tags) : 0;
        const penalty = getGenrePenalty(tags, targetMood);

        // Vibe match is 80% of score, familiarity only 20%
        let score = (tagScore * 0.8) - penalty;

        if (topTrackIds.has(item.track.id)) score += 0.12;
        else if (recentIds.has(item.track.id)) score += 0.08;
        else score += 0.04;
        if (item.track.artists.some((a) => topArtistIds.has(a.id))) score += 0.05;

        return { ...item, score, tags, targetMood };
      });

      const validUserTracks = scoredUserTracks
        .filter((t) => t.score > -1)
        .sort((a, b) => b.score - a.score);

      // 1 track per artist for variety
      const seenArtists = new Set();
      const diverseUserTracks = validUserTracks.filter((item) => {
        const artistId = item.track.artists[0]?.id;
        if (!artistId || seenArtists.has(artistId)) return false;
        seenArtists.add(artistId);
        return true;
      });

      // Track recently shown IDs in sessionStorage to avoid repeats across runs
      const recentlyShownKey = 'mm_shown_tracks';
      const recentlyShown = new Set(
        JSON.parse(sessionStorage.getItem(recentlyShownKey) || '[]')
      );

      // Prefer tracks NOT recently shown, but fall back to all if pool is small
      const freshUserTracks = diverseUserTracks.filter((t) => !recentlyShown.has(t.track.id));
      const fallbackUserTracks = diverseUserTracks.filter((t) => recentlyShown.has(t.track.id));
      const rotatedUserTracks = [...freshUserTracks, ...fallbackUserTracks];

      const freshSearchTracks = freshSearchPool.filter((t) => !recentlyShown.has(t.track.id));
      const fallbackSearchTracks = freshSearchPool.filter((t) => recentlyShown.has(t.track.id));
      const rotatedSearchTracks = [...freshSearchTracks, ...fallbackSearchTracks];

      // Jitter within score tiers for variety
      const jitter = (items) => items.map((item) => ({
        ...item,
        sortKey: (item.score || 0) + (Math.random() * 0.2),
      })).sort((a, b) => b.sortKey - a.sortKey);

      const jitteredUser = jitter(rotatedUserTracks);
      const jitteredSearch = jitter(rotatedSearchTracks);

      // Visual artist tracks always go first (pinned), then user + search
      const dedupedVisual = deduplicateTracks(visibleArtistTracks);
      const merged = [
        ...dedupedVisual.slice(0, 3),          // pinned: from artist seen in image
        ...jitteredUser.slice(0, 3),
        ...jitteredSearch.slice(0, 4),
      ];

      // Shuffle the merged list slightly so order varies too
      const shuffled = merged
        .map((item) => ({ item, r: Math.random() }))
        .sort((a, b) => a.r - b.r)
        .map(({ item }) => item);

      // 9. Build final recommendations with reasons
      const final = shuffled.slice(0, 8).map((item) => ({
        track: item.track,
        reason: buildReason(item, vibeResult, targetMood, topArtistIds),
        timestamp: Math.round((item.track.duration_ms / 1000) * 0.35),
        source: item.source,
        vibeScore: item.score != null ? Math.min(1, Math.max(0, item.score)) : null,
      }));

      // Remember shown tracks — keep last 24 to rotate through
      const newShown = final.map((f) => f.track.id);
      const updatedShown = [...new Set([...newShown, ...recentlyShown])].slice(0, 24);
      sessionStorage.setItem(recentlyShownKey, JSON.stringify(updatedShown));

      setRecommendations(final);
    } catch (e) {
      setError(e.message || 'Something went wrong. Check your API keys.');
    } finally {
      setAnalyzing(false);
      setStatusMsg('');
    }
  }

  function buildReason(item, vibe, targetMood, topArtistIds) {
    const parts = [];
    const isTopArtist = item.track.artists.some((a) => topArtistIds.has(a.id));
    const tags = item.tags || [];

    if (item.source === 'top') parts.push('one of your top tracks');
    else if (item.source === 'recent') parts.push('recently played');
    else if (item.source === 'saved') parts.push('in your liked songs');
    else if (item.source === 'visual') parts.push('spotted in your photo');
    else parts.push('discovered for this vibe');

    if (isTopArtist && item.source !== 'top') parts.push('by a favourite artist');

    // Use actual Last.fm tags in the reason if available
    const moodTags = tags.filter((t) =>
      ['happy', 'chill', 'energetic', 'sad', 'melancholic', 'feel good', 'upbeat',
       'relaxing', 'romantic', 'rainy day', 'summer', 'party', 'dreamy', 'lo-fi'].some(
        (kw) => t.includes(kw)
      )
    ).slice(0, 2);

    if (moodTags.length) parts.push(moodTags.join(', '));
    else {
      const moodTag = vibe.mood_tags[0];
      if (moodTag) parts.push(`fits the ${moodTag} mood`);
    }

    return parts.slice(0, 3).join(' · ');
  }

  if (authLoading) {
    return <div className="app-loading"><div className="spinner" /></div>;
  }

  return (
    <div className="app">
      <header className="app-header">
        <h1>MoodMatcher</h1>
        <p className="tagline">Upload a photo. Get songs that match the vibe.</p>
        {token && (
          <button className="logout-btn" onClick={logout}>Disconnect Spotify</button>
        )}
      </header>

      <main className="app-main">
        {!token ? (
          <div className="login-section">
            <p>Connect your Spotify account to get personalized recommendations.</p>
            <button className="spotify-btn" onClick={initiateSpotifyLogin}>
              <SpotifyIcon /> Connect with Spotify
            </button>
          </div>
        ) : (
          <>
            <ImageUpload onImagesChange={handleImagesChange} savedImages={images} />

            {images.length > 0 && (
              <button className="analyze-btn" onClick={handleAnalyze} disabled={analyzing}>
                {analyzing ? statusMsg || 'Analyzing...' : `Find songs for this post`}
              </button>
            )}

            <VibeDisplay vibe={vibe} />

            <RecommendationList
              tracks={recommendations}
              loading={analyzing}
              statusMsg={statusMsg}
              error={error}
            />
          </>
        )}
      </main>
    </div>
  );
}

function SpotifyIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
    </svg>
  );
}

// Genre mood classification — maps Spotify genre tags to mood buckets
const DARK_GENRES = ['emo', 'sad', 'doom', 'gothic', 'dark', 'depressive', 'shoegaze', 'post-punk', 'black metal', 'death', 'grunge', 'slowcore', 'dreamo', 'midwest emo'];
const UPBEAT_GENRES = ['pop', 'dance', 'funk', 'disco', 'happy', 'sunshine', 'bubblegum', 'power pop', 'indie pop', 'bedroom pop', 'surf', 'ska', 'reggae', 'tropical'];
const CHILL_GENRES = ['lo-fi', 'chillwave', 'ambient', 'acoustic', 'folk', 'singer-songwriter', 'soft rock', 'dream pop', 'indie folk'];
const HYPE_GENRES = ['hip hop', 'trap', 'rap', 'drill', 'edm', 'house', 'techno', 'drum and bass', 'dubstep', 'hardstyle'];

function classifyGenres(genres = []) {
  const g = genres.join(' ').toLowerCase();
  return {
    isDark: DARK_GENRES.some((kw) => g.includes(kw)),
    isUpbeat: UPBEAT_GENRES.some((kw) => g.includes(kw)),
    isChill: CHILL_GENRES.some((kw) => g.includes(kw)),
    isHype: HYPE_GENRES.some((kw) => g.includes(kw)),
  };
}

function scoreVibeGenreMatch(genreClass, audioTargets) {
  let score = 0;
  const valence = audioTargets.valence ?? 0.5;
  const energy = audioTargets.energy ?? 0.5;

  if (valence > 0.6 && genreClass.isUpbeat) score += 0.4;
  if (valence > 0.6 && genreClass.isDark) score -= 0.5;  // strong penalty
  if (valence < 0.4 && genreClass.isDark) score += 0.4;
  if (valence < 0.4 && genreClass.isUpbeat) score -= 0.4;
  if (energy > 0.7 && genreClass.isHype) score += 0.3;
  if (energy < 0.4 && genreClass.isChill) score += 0.3;
  if (energy > 0.7 && genreClass.isChill) score -= 0.2;

  return score;
}

function deduplicateTracks(items) {
  const seen = new Set();
  return items.filter(({ track: t }) => {
    if (!t?.id || seen.has(t.id)) return false;
    seen.add(t.id);
    return true;
  });
}
