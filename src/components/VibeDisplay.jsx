export default function VibeDisplay({ vibe }) {
  if (!vibe) return null;

  return (
    <div className="vibe-display">
      <h3>Image Vibe</h3>
      <p className="vibe-text">{vibe.vibe}</p>
      <div className="mood-tags">
        {vibe.mood_tags.map((tag) => (
          <span key={tag} className="mood-tag">{tag}</span>
        ))}
      </div>
      {vibe.visible_artists?.length > 0 && (
        <div className="visible-artists">
          <span className="visible-label">👁 spotted in image:</span>
          {vibe.visible_artists.map((a) => (
            <span key={a} className="visible-artist-tag">{a}</span>
          ))}
        </div>
      )}
    </div>
  );
}
