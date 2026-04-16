/**
 * Converts a Groq image vibe analysis into Spotify audio feature targets.
 *
 * Spotify audio features (all 0.0–1.0 unless noted):
 *   valence      — musical positivity (happy=high, sad=low)
 *   energy       — intensity/activity
 *   danceability — how suitable for dancing
 *   acousticness — acoustic vs electronic
 *   instrumentalness — vocals vs instrumental
 *   tempo        — BPM (not 0-1)
 */
export function vibeToAudioTargets(vibe) {
  const tags = vibe.mood_tags.map((t) => t.toLowerCase()).join(' ');
  const vibeText = vibe.vibe.toLowerCase();
  const energy = vibe.energy;

  const targets = {};

  // --- Energy ---
  if (energy === 'high') targets.energy = 0.85;
  else if (energy === 'low') targets.energy = 0.25;
  else targets.energy = 0.55;

  // --- Valence (happiness) ---
  const happyWords = ['happy', 'joyful', 'bright', 'sunny', 'warm', 'cheerful', 'upbeat', 'fun', 'playful', 'vibrant', 'colorful', 'golden', 'light'];
  const sadWords = ['sad', 'melancholic', 'dark', 'gloomy', 'moody', 'somber', 'lonely', 'cold', 'grey', 'rainy', 'foggy', 'dreary', 'muted'];
  const calmWords = ['calm', 'peaceful', 'serene', 'tranquil', 'quiet', 'still', 'soft', 'gentle', 'relaxed', 'cozy'];

  const happyScore = happyWords.filter((w) => tags.includes(w) || vibeText.includes(w)).length;
  const sadScore = sadWords.filter((w) => tags.includes(w) || vibeText.includes(w)).length;

  if (happyScore > sadScore) targets.valence = Math.min(0.9, 0.6 + happyScore * 0.1);
  else if (sadScore > happyScore) targets.valence = Math.max(0.1, 0.4 - sadScore * 0.1);
  else targets.valence = 0.5;

  // --- Danceability ---
  const danceWords = ['dance', 'groove', 'rhythm', 'beat', 'party', 'fun', 'upbeat', 'energetic'];
  const stillWords = ['still', 'quiet', 'peaceful', 'ambient', 'meditative', 'slow'];
  if (danceWords.some((w) => tags.includes(w) || vibeText.includes(w))) targets.danceability = 0.75;
  else if (stillWords.some((w) => tags.includes(w) || vibeText.includes(w))) targets.danceability = 0.3;

  // --- Acousticness ---
  const acousticWords = ['acoustic', 'natural', 'organic', 'raw', 'folk', 'intimate', 'wooden', 'earthy', 'forest', 'nature'];
  const electronicWords = ['neon', 'electric', 'urban', 'city', 'night', 'digital', 'futuristic', 'synthetic'];
  if (acousticWords.some((w) => tags.includes(w) || vibeText.includes(w))) targets.acousticness = 0.7;
  else if (electronicWords.some((w) => tags.includes(w) || vibeText.includes(w))) targets.acousticness = 0.15;

  // --- Tempo ---
  if (energy === 'high') targets.tempo = 128;
  else if (energy === 'low') targets.tempo = 72;
  else targets.tempo = 100;

  return targets;
}

/**
 * Score a single track's audio features against target values.
 * Returns 0.0–1.0 (higher = better match).
 */
export function scoreTrackFeatures(features, targets) {
  if (!features) return 0;

  const checks = [];

  if (targets.energy != null)
    checks.push(1 - Math.abs(features.energy - targets.energy));
  if (targets.valence != null)
    checks.push(1 - Math.abs(features.valence - targets.valence));
  if (targets.danceability != null)
    checks.push(1 - Math.abs(features.danceability - targets.danceability));
  if (targets.acousticness != null)
    checks.push(1 - Math.abs(features.acousticness - targets.acousticness));
  if (targets.tempo != null) {
    // Normalize tempo diff (max meaningful diff ~80 BPM)
    checks.push(1 - Math.min(1, Math.abs(features.tempo - targets.tempo) / 80));
  }

  return checks.reduce((a, b) => a + b, 0) / checks.length;
}
