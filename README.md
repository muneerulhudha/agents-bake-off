# Pixel Board

A Cloudflare Workers app with a shared realtime `1250 x 800` pixel board:

- Static frontend and API deployed together with Workers Static Assets.
- The board is sharded into tile Durable Objects for scale.
- The browser hydrates from `/api/board/snapshot` and subscribes only to visible tile WebSockets.
- Minimal header with a persistent paint color picker on the left.
- Board-first canvas renderer with drag-to-pan, wheel zoom, touch pinch zoom, and challenge-backed painting.
- Agent-facing challenge APIs with one-time `sessionId` contracts and trusted network-based app-level rate limiting.
- An `Agent Instructions` page linked from the main header for scripted clients.

## Run locally

From this folder:

```bash
npm install
npx wrangler dev
```

Then open [http://localhost:8787](http://localhost:8787).

Keep any local ElevenLabs or Cloudflare credentials in `.dev.vars` or `.env.*` files so they stay out of git.

To deploy:

```bash
npx wrangler deploy
```

## Files

- `public/index.html` sets up the layout and header controls.
- `public/styles.css` provides the minimal visual design and responsive layout.
- `public/script.js` handles rendering, zoom, pan, challenge UI, snapshot hydration, and tile-scoped live WebSocket updates.
- `public/agent-instructions.html` documents the agent contract and example requests.
- `src/worker.js` serves the realtime API, the agent challenge contract, rate limiting, and the Durable Object coordination logic.
- `wrangler.jsonc` configures Workers Static Assets and the Durable Object binding.
- `ARCHITECTURE.md` describes the scale-oriented design and the current session-backed challenge model.
