const API_KEY = import.meta.env.VITE_LASTFM_API_KEY;
const BASE = 'https://ws.audioscrobbler.com/2.0/';

async function lfmFetch(params) {
  const url = new URL(BASE);
  Object.entries({ ...params, api_key: API_KEY, format: 'json' }).forEach(([k, v]) =>
    url.searchParams.set(k, v)
  );
  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Last.fm error: ${res.status}`);
  return res.json();
}

/**
 * Get top tags for an artist — these are human-described mood/genre labels
 * e.g. ["melancholic", "indie pop", "rainy day", "feel good", "chill"]
 */
export async function getArtistTags(artistName) {
  try {
    const data = await lfmFetch({ method: 'artist.getTopTags', artist: artistName });
    return (data.toptags?.tag || [])
      .slice(0, 10)
      .map((t) => t.name.toLowerCase());
  } catch {
    return [];
  }
}

/**
 * Get top tags for a specific track
 */
export async function getTrackTags(artistName, trackName) {
  try {
    const data = await lfmFetch({
      method: 'track.getTopTags',
      artist: artistName,
      track: trackName,
    });
    return (data.toptags?.tag || [])
      .slice(0, 8)
      .map((t) => t.name.toLowerCase());
  } catch {
    return [];
  }
}

/**
 * Get tags for multiple artists in parallel, returns map of artistName -> tags[]
 * Batches to avoid hammering the API
 */
export async function getTagsForArtists(artistNames) {
  const unique = [...new Set(artistNames)].slice(0, 15);
  const results = await Promise.allSettled(
    unique.map(async (name) => ({ name, tags: await getArtistTags(name) }))
  );
  const map = {};
  for (const r of results) {
    if (r.status === 'fulfilled') map[r.value.name] = r.value.tags;
  }
  return map;
}

// Mood tag buckets — Last.fm tags that signal mood
export const MOOD_BUCKETS = {
  happy: [
    'happy', 'feel good', 'feel-good', 'upbeat', 'cheerful', 'fun', 'joyful',
    'positive', 'uplifting', 'sunshine', 'summer', 'party', 'energetic', 'carefree',
    'playful', 'lighthearted', 'bright', 'breezy', 'feel-good',
    // Genres that are inherently upbeat/bright (NOT lo-fi — that's chill/somber)
    'indie pop', 'pop', 'power pop', 'bedroom pop', 'surf', 'funk', 'soul',
    'alternative pop', 'electropop', 'synth pop', 'dance pop', 'pop rock',
    'alternative rnb', 'rnb', 'hip-hop', 'rap', 'hip hop',
  ],
  sad: [
    'sad', 'melancholic', 'melancholy', 'depressing', 'heartbreak', 'emotional',
    'tearjerker', 'lonely', 'dark', 'gloomy', 'somber', 'grief', 'emo',
    'slowcore', 'dreamo', 'post-punk', 'gothic', 'darkwave', 'dark pop',
  ],
  chill: [
    'chill', 'relaxing', 'calm', 'peaceful', 'mellow', 'lo-fi', 'lofi', 'lo fi',
    'ambient', 'dreamy', 'soft', 'gentle', 'cozy', 'rainy day', 'late night',
    'indie folk', 'folk', 'acoustic', 'singer-songwriter', 'lo-fi indie',
  ],
  energetic: [
    'energetic', 'hype', 'pump up', 'workout', 'intense', 'aggressive',
    'powerful', 'driving', 'adrenaline', 'punk', 'punk rock', 'garage rock',
    'noise rock', 'metal', 'hardcore',
  ],
  romantic: ['romantic', 'love', 'sensual', 'passionate', 'intimate', 'sexy'],
};

/**
 * Score a set of Last.fm tags against a target mood bucket + raw image mood tags.
 * imageMoodTags = the actual words Groq extracted from the image e.g. ["playful", "carefree", "joyful"]
 * Returns 0.0–1.0
 */
export function scoreTagsAgainstMood(tags, targetMood, imageMoodTags = []) {
  if (!tags.length) return 0;
  const bucket = MOOD_BUCKETS[targetMood] || [];

  // Score against the broad mood bucket
  const bucketHits = tags.filter((t) => bucket.some((kw) => t.includes(kw))).length;
  const bucketScore = Math.min(1, bucketHits / 1.5);

  // Bonus: directly match artist tags against the specific image mood words
  // e.g. if image says "playful" and artist has "playful" tag → strong signal
  const imageHits = imageMoodTags.length
    ? tags.filter((t) => imageMoodTags.some((kw) => t.includes(kw) || kw.includes(t))).length
    : 0;
  const imageBonus = Math.min(0.4, imageHits * 0.2);

  return Math.min(1, bucketScore + imageBonus);
}

/**
 * Also penalise lo-fi/chill tags when target mood is happy/energetic
 */
export function getGenrePenalty(tags, targetMood) {
  if (targetMood !== 'happy' && targetMood !== 'energetic') return 0;
  const chillTags = MOOD_BUCKETS.chill;
  const chillHits = tags.filter((t) => chillTags.some((kw) => t.includes(kw))).length;
  return Math.min(0.3, chillHits * 0.15); // lo-fi artist for happy image = small penalty
}

/**
 * Detect mood conflicts — returns true if tags strongly contradict the target mood
 */
export function hasMoodConflict(tags, targetMood) {
  const hardConflicts = {
    happy: ['sad', 'melancholic', 'melancholy', 'depressing', 'slowcore', 'dreamo',
            'darkwave', 'gothic', 'dark pop', 'post-punk', 'doom', 'grief', 'tearjerker'],
    sad:   ['happy', 'feel good', 'upbeat', 'party', 'fun', 'cheerful'],
    chill: ['aggressive', 'intense', 'hype', 'metal', 'hardcore', 'punk rock'],
    energetic: ['ambient', 'slowcore', 'calm', 'peaceful', 'sleep'],
  };
  const conflictList = hardConflicts[targetMood] || [];
  // Need 2+ hard conflict tags to filter — 1 tag like "emo" on an otherwise pop artist shouldn't exclude
  const hits = tags.filter((t) => conflictList.some((kw) => t.includes(kw))).length;
  return hits >= 2;
}
