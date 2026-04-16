const GROQ_API_KEY = import.meta.env.VITE_GROQ_API_KEY;

/** Attempt to parse JSON, and if truncated, try to salvage complete objects */
function safeParseArray(str) {
  try {
    return JSON.parse(str);
  } catch {
    // Find the last complete object ending with }
    const lastClose = str.lastIndexOf('}');
    if (lastClose === -1) throw new Error('Could not parse Groq response');
    const salvaged = str.slice(0, lastClose + 1) + ']';
    try {
      return JSON.parse(salvaged);
    } catch {
      throw new Error('Unterminated JSON from Groq — try again');
    }
  }
}

/**
 * Analyze a single image — returns mood data + search queries + any visible text/artists
 */
export async function analyzeImageVibe(imageBase64) {
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: 'meta-llama/llama-4-scout-17b-16e-instruct',
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `Analyze this image carefully.
1. Describe its mood, atmosphere, colors, energy, and emotional tone in 2-3 sentences.
2. Read ANY visible TEXT in the image — signs, billboards, clothing, logos, posters, merchandise, etc. Copy the text EXACTLY as it appears letter by letter. If any visible text looks like a music artist name, band, or song title, include it. DO NOT try to identify people by their face or appearance — only include names you can literally read as text in the image.
3. Suggest 5 Spotify search queries (specific genre + mood combos) that match this image's energy.

Respond ONLY in this exact JSON format with no extra text:
{
  "vibe": "...",
  "energy": "high|medium|low",
  "mood_tags": ["tag1", "tag2", "tag3"],
  "visible_artists": ["artist or band name if seen in image, else empty array"],
  "search_queries": ["query1", "query2", "query3", "query4", "query5"]
}`,
            },
            {
              type: 'image_url',
              image_url: { url: `data:image/jpeg;base64,${imageBase64}` },
            },
          ],
        },
      ],
      max_tokens: 350,
    }),
  });

  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error?.message || 'Groq API error');
  }

  const data = await res.json();
  const content = data.choices[0].message.content;
  const cleaned = content.replace(/```json\n?|\n?```/g, '').trim();
  return JSON.parse(cleaned);
}

/**
 * Analyze multiple images at once and return a single blended vibe.
 * Used for carousel/multi-photo posts — finds the song that fits all photos.
 */
export async function analyzeMultipleImages(imagesBase64) {
  // Build content array: text prompt + all images
  const imageContent = imagesBase64.map((b64) => ({
    type: 'image_url',
    image_url: { url: `data:image/jpeg;base64,${b64}` },
  }));

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: 'meta-llama/llama-4-scout-17b-16e-instruct',
      messages: [
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: `These ${imagesBase64.length} photos are from the same social media post. Analyze them together as a set.
1. Describe the overall mood, atmosphere, colors, energy, and emotional tone across all photos in 2-3 sentences.
2. Read ANY visible TEXT across all images — signs, billboards, clothing, logos, posters, merchandise. Copy text EXACTLY as it appears letter by letter. If any looks like a music artist, band, or song title, include it spelled exactly as shown. DO NOT identify people by face — only include names you can literally read as text.
3. Suggest 5 Spotify search queries (genre + mood combos) that work as a soundtrack for this post.

Respond ONLY in this exact JSON format with no extra text:
{
  "vibe": "...",
  "energy": "high|medium|low",
  "mood_tags": ["tag1", "tag2", "tag3"],
  "visible_artists": ["artist or band name if seen, else empty array"],
  "search_queries": ["query1", "query2", "query3", "query4", "query5"]
}`,
            },
            ...imageContent,
          ],
        },
      ],
      max_tokens: 300,
    }),
  });

  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error?.message || 'Groq API error');
  }

  const data = await res.json();
  const content = data.choices[0].message.content;
  const cleaned = content.replace(/```json\n?|\n?```/g, '').trim();
  return JSON.parse(cleaned);
}

/**
 * Step 3: Rank candidate tracks by vibe match + user taste.
 * tasteProfile = { topArtists: string[], topGenres: string[] }
 */
export async function rankTracksForVibe(vibe, tracks, tasteProfile = {}) {
  // Hard cap at 10 — keeps output well within token limits
  const capped = tracks.slice(0, 10);
  const trackList = capped
    .map((t, i) => `${i}."${t.track.name.slice(0, 40)}" - ${t.track.artists[0]?.name} [${t.source}]`)
    .join('\n');

  const artistContext = tasteProfile.topArtists?.slice(0, 6).join(', ') || '';
  const genreContext = tasteProfile.topGenres?.slice(0, 5).join(', ') || '';

  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${GROQ_API_KEY}`,
    },
    body: JSON.stringify({
      model: 'llama-3.3-70b-versatile',
      messages: [
        {
          role: 'user',
          content: `Rank these ${capped.length} songs for a user. Score equally on:
1. IMAGE VIBE: "${vibe.vibe}" | Energy: ${vibe.energy} | Tags: ${vibe.mood_tags.join(', ')}
2. USER TASTE: Artists: ${artistContext} | Genres: ${genreContext}
[top]/[recent] = user's real history, weight heavily if vibe fits. [vibe] = search result, only rank high if fits taste too.

${trackList}

JSON array, ALL ${capped.length} items, reason max 8 words, no extra text:
[{"rank":1,"index":0,"reason":"...","timestamp_seconds":45}]`,
        },
      ],
      max_tokens: 500,
    }),
  });

  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error?.message || 'Groq ranking error');
  }

  const data = await res.json();
  const content = data.choices[0].message.content;
  const cleaned = content.replace(/```json\n?|\n?```/g, '').trim();
  return safeParseArray(cleaned);
}
