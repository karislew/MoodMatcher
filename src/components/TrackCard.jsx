import { useState, useRef } from 'react';

export default function TrackCard({ track, reason, timestamp, rank, liked, onLike, vibeScore }) {
  const [playing, setPlaying] = useState(false);
  const [embedReady, setEmbedReady] = useState(false);
  const iframeRef = useRef(null);

  const image = track.album?.images?.[1]?.url || track.album?.images?.[0]?.url;
  const artists = track.artists?.map((a) => a.name).join(', ');
  const spotifyUrl = track.external_urls?.spotify;
  const trackId = track.id;

  // Spotify embed — ad blockers may block this, so we show a fallback
  const embedUrl = `https://open.spotify.com/embed/track/${trackId}?utm_source=generator&theme=0${timestamp ? `&t=${timestamp}` : ''}`;

  function handlePlay() {
    if (!embedReady) {
      setEmbedReady(true);
      setPlaying(true);
      return;
    }
    setPlaying((v) => !v);
  }

  return (
    <div className={`track-card ${playing ? 'expanded' : ''}`}>
      <div className="track-card-main">
        <span className="track-rank">#{rank}</span>

        {/* Album art */}
        <div className="track-art-wrap" onClick={handlePlay}>
          {image && <img src={image} alt={track.name} className="track-art" />}
          <div className="play-overlay">
            {playing ? <PauseIcon /> : <PlayIcon />}
          </div>
        </div>

        <div className="track-info">
          <a href={spotifyUrl} target="_blank" rel="noopener noreferrer" className="track-name">
            {track.name}
          </a>
          <span className="track-artist">{artists}</span>
          {reason && <span className="track-reason">{reason}</span>}
          <div className="track-meta">
            {vibeScore != null && (
              <span className="vibe-score" title="How well this song's audio features match the image vibe">
                {Math.round(vibeScore * 100)}% vibe match
              </span>
            )}
            {timestamp != null && (
              <span className="track-timestamp">▶ {formatTime(timestamp)}</span>
            )}
          </div>
        </div>

        <div className="track-actions">
          {/* Open in Spotify — always works */}
          <a
            href={spotifyUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="open-spotify-btn"
            title="Open in Spotify"
            onClick={(e) => e.stopPropagation()}
          >
            <SpotifyIcon />
          </a>
          <button
            className={`like-btn ${liked ? 'liked' : ''}`}
            onClick={() => onLike(track.id)}
            aria-label={liked ? 'Unlike' : 'Like'}
          >
            <HeartIcon filled={liked} />
          </button>
        </div>
      </div>

      {/* Spotify embed player — kept mounted once opened, hidden via CSS */}
      {embedReady && (
        <div className="track-embed" style={{ display: playing ? 'block' : 'none' }}>
          <iframe
            ref={iframeRef}
            src={embedUrl}
            width="100%"
            height="80"
            frameBorder="0"
            allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
            title={track.name}
            onError={() => setPlaying(false)}
          />
          <p className="embed-blocked-hint">
            Preview not loading? <a href={spotifyUrl} target="_blank" rel="noopener noreferrer">Open in Spotify ↗</a>
            {' '}or disable your ad blocker for this page.
          </p>
        </div>
      )}
    </div>
  );
}

function formatTime(secs) {
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function PlayIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="white">
      <path d="M8 5v14l11-7z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="white">
      <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
    </svg>
  );
}

function SpotifyIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.66 0 12 0zm5.521 17.34c-.24.359-.66.48-1.021.24-2.82-1.74-6.36-2.101-10.561-1.141-.418.122-.779-.179-.899-.539-.12-.421.18-.78.54-.9 4.56-1.021 8.52-.6 11.64 1.32.42.18.479.659.301 1.02zm1.44-3.3c-.301.42-.841.6-1.262.3-3.239-1.98-8.159-2.58-11.939-1.38-.479.12-1.02-.12-1.14-.6-.12-.48.12-1.021.6-1.141C9.6 9.9 15 10.561 18.72 12.84c.361.181.54.78.241 1.2zm.12-3.36C15.24 8.4 8.82 8.16 5.16 9.301c-.6.179-1.2-.181-1.38-.721-.18-.601.18-1.2.72-1.381 4.26-1.26 11.28-1.02 15.721 1.621.539.3.719 1.02.419 1.56-.299.421-1.02.599-1.559.3z" />
    </svg>
  );
}

function HeartIcon({ filled }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24"
      fill={filled ? '#1DB954' : 'none'}
      stroke={filled ? '#1DB954' : '#888'}
      strokeWidth="2"
    >
      <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
    </svg>
  );
}
