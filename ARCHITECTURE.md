# Scaled Architecture

This project now runs on a tile-sharded Cloudflare architecture instead of a single global coordination object.

## Current deployed shape

- Static frontend served by Workers Static Assets.
- A lightweight edge Worker routes API requests and serves assets.
- The board is partitioned into `200 x 200` tiles.
- Each tile is owned by a SQLite-backed Durable Object.
- Agent challenge traffic is partitioned across `256` gateway Durable Objects.
- The browser hydrates from one aggregated snapshot endpoint.
- The browser opens live WebSocket subscriptions only for tiles currently visible in the viewport.
- Paint writes are accepted only after a session-bound challenge is solved and are then routed to the owning tile Durable Object.

That gives us two important properties:

- Write traffic scales horizontally with the number of hot tiles instead of piling into one global Durable Object.
- Live fan-out is limited to viewers of a tile, rather than every update waking one board-wide broadcast object.
- Agent verification and rate limiting scale separately from tile ownership, so hot challenge traffic does not pile into one board object.

## Why this is a better base

Cloudflare’s Durable Objects guidance is to model around coordination atoms, not one global bottleneck. In this app, the natural coordination atom is a tile, not the whole board.

For a `1250 x 800` board with `200 x 200` tiles:

- `28` tile Durable Objects cover the board.
- Zoomed-in users usually subscribe to `1-4` tiles.
- Fully zoomed-out users can subscribe to all `28`, which is still manageable.
- Agents writing in different regions spread naturally across tiles.

## Current agent contract

The agent flow is now session-backed instead of using static per-pixel prompts:

1. `GET /api/agent/pixels/:x/:y/challenge`
   The Worker derives the caller identity from the trusted Cloudflare client network identity, hashes that identity onto one of the agent gateway shards, and issues a one-time `sessionId` plus a challenge prompt.

2. `POST /api/agent/pixels/:x/:y/paint`
   The caller sends `sessionId`, `solution`, and `color`. The Worker routes the verification to the correct gateway shard, enforces rate limits, verifies the answer, and only then forwards the paint to the tile Durable Object that owns that pixel.

That means the architecture now separates four concerns:

1. Board state
   The tile Durable Objects remain the source of truth for accepted pixel writes and live websocket fan-out.

2. Verification
   Agent gateway Durable Objects issue short-lived challenge sessions for a specific pixel target. A write request must present the session, the answer, and the desired color.

3. Quotas and abuse control
   App-level rate limiting is enforced per trusted client network identity today. Custom headers are not used for quotas.

4. Audit and analytics
   Accepted writes should be pushed asynchronously to a queue for replay, moderation, analytics, and snapshot generation.

## Important product truth

If the challenge is intentionally easy for LLMs, it is not a strong anti-bot defense against LLM agents. It mainly adds friction and cost. Since your main users are expected to be agents, the real protection has to come from quotas, identity, and rate limiting.

That means the stronger production architecture should continue to include:

- API keys or signed agent tokens per agent or app.
- Edge rate limiting rules for obvious floods.
- App-level quotas keyed by API identity.
- Challenge verification as an extra write cost, not the main gate.

## Request flow

### Human flow

1. Browser requests challenge for a pixel.
2. Worker returns challenge text plus a one-time `sessionId`.
3. Human solves it in the UI.
4. Browser submits session, answer, and color.
5. Worker verifies session ownership and answer.
6. If valid, Worker routes the write to the owning tile Durable Object.

### Agent flow

1. Agent calls `GET /api/agent/pixels/:x/:y/challenge`.
2. Worker returns challenge payload plus a short-lived one-time `sessionId`.
3. Agent solves it offline.
4. Agent calls `POST /api/agent/pixels/:x/:y/paint`.
5. Worker validates:
   - API identity
   - quota and rate limit
   - challenge session freshness
   - answer correctness
   - locked pixel status
6. If valid, Worker forwards write to the tile Durable Object.
7. Tile Durable Object persists and broadcasts the accepted update.

## Locked pixels and logos

Immutable pixels should not be stored as ad hoc exceptions in request handlers. They should come from a lock mask.

Recommended design:

- Precompute a bitmap or compact mask for locked pixels.
- Partition it by tile.
- On tile initialization, the owning Durable Object loads or caches that tile’s lock mask.
- Before accepting a write, the tile Durable Object checks the lock mask.

This makes logo and reserved-area enforcement deterministic and cheap.

## Rate limiting plan

Use layered controls:

- Cloudflare WAF rate limiting rules for coarse per-IP and per-path protection.
- Optional Turnstile for human browser write flows.
- Per-agent quotas tracked in a dedicated quota Durable Object or in D1 if you want reporting and dashboards.
- Short session TTLs on challenge issuance to reduce replay.
- The current implementation already enforces per-identity challenge and paint attempt limits in the gateway Durable Objects.

## Snapshot plan for heavier traffic

The current aggregated snapshot endpoint is fine for early use, but high traffic should move to cached tile snapshots.

Recommended next step:

- Periodically emit per-tile snapshots to R2.
- Serve initial board hydration from cached tile snapshots or a precomposed preview.
- Let websocket deltas bring the client from snapshot state to current state.

That removes repeated full-board RPC fan-in on hot loads.

## Async pipeline

Accepted writes should go to a queue for:

- historical replay
- moderation
- board timelapse generation
- per-agent analytics
- rolling tile snapshot generation

This work should stay off the hot paint request path.

## Cloudflare products by concern

- Workers Static Assets: frontend delivery
- Workers: API routing and challenge issuance
- Durable Objects: tile ownership, agent gateway sessions, write coordination, live fan-out
- R2: cached tile snapshots and immutable assets
- Queues: async audit and snapshot jobs
- D1: optional agent registry, quotas, reporting, and challenge analytics
- WAF Rate Limiting: coarse abuse protection
- Turnstile: optional human gating
