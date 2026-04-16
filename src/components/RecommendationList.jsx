import { useState } from 'react';
import TrackCard from './TrackCard';

export default function RecommendationList({ tracks, loading, error }) {
  const [likes, setLikes] = useState({});
  const [sortByLikes, setSortByLikes] = useState(false);

  function toggleLike(id) {
    setLikes((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  if (loading) {
    return (
      <div className="recs-loading">
        <div className="spinner" />
        <p>Matching the vibe to your taste...</p>
      </div>
    );
  }

  if (error) return <div className="recs-error">⚠️ {error}</div>;
  if (!tracks || tracks.length === 0) return null;

  const likedCount = Object.values(likes).filter(Boolean).length;

  const sorted = sortByLikes
    ? [...tracks].sort((a, b) => (likes[b.track.id] ? 1 : 0) - (likes[a.track.id] ? 1 : 0))
    : tracks;

  return (
    <div className="recs-section">
      <div className="recs-header">
        <h3>Songs for this vibe</h3>
        <div className="recs-controls">
          {likedCount > 0 && (
            <span className="liked-count">♥ {likedCount} liked</span>
          )}
          <button
            className={`sort-btn ${sortByLikes ? 'active' : ''}`}
            onClick={() => setSortByLikes((v) => !v)}
          >
            {sortByLikes ? 'Original order' : 'Sort by liked'}
          </button>
        </div>
      </div>

      <div className="track-list">
        {sorted.map((item, i) => (
          <TrackCard
            key={item.track.id}
            track={item.track}
            reason={item.reason}
            timestamp={item.timestamp}
            rank={i + 1}
            liked={!!likes[item.track.id]}
            onLike={toggleLike}
            vibeScore={item.vibeScore}
          />
        ))}
      </div>
    </div>
  );
}
