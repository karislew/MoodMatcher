# MoodMatcher

Upload a photo → get song recommendations that match the image vibe + your Spotify taste.

## How it works

1. You connect your Spotify account (OAuth PKCE — no backend needed)
2. Upload any photo
3. GPT-4o Vision reads the mood/atmosphere of the image
4. The app pulls your top tracks, saved songs, and recently played from Spotify
5. It scores your library against the image vibe and searches Spotify for matching tracks
6. You get a personalized playlist that fits both the picture and your taste

## Setup

### 1. Spotify App

1. Go to [Spotify Developer Dashboard](https://developer.spotify.com/dashboard)
2. Create an app
3. Add `http://127.0.0.1:5173/callback` to **Redirect URIs**
4. Copy your **Client ID**

### 2. OpenAI API Key

Get one at [platform.openai.com](https://platform.openai.com/api-keys). The app uses `gpt-4o` for image analysis.

### 3. Environment variables

```bash
cp .env.example .env
```

Fill in `.env`:

```
VITE_SPOTIFY_CLIENT_ID=your_spotify_client_id
VITE_OPENAI_API_KEY=your_openai_api_key
VITE_REDIRECT_URI=http://127.0.0.1:5173/callback
```

### 4. Run

```bash
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173).

## Tech

- React + Vite
- Spotify Web API (Authorization Code + PKCE)
- OpenAI GPT-4o Vision
- No backend required
