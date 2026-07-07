# NodeForge

A node-based image/video generation canvas that runs in the browser — an open canvas where you wire nodes (text → LLM → image → output) into workflows and execute the graph. Static frontend, with API keys held **server-side** in Cloudflare Pages Functions so no key ever touches the browser.

## Architecture

```
nodeforge/
  public/
    index.html            # the canvas + execution engine (all client code)
  functions/
    api/
      llm.js              # POST /api/llm   -> routes to OpenAI / Anthropic / Google text
      image.js            # POST /api/image -> routes to Google (Nano Banana) / OpenAI images
      _providers.js       # per-provider request/response mapping (the fan-out)
  wrangler.toml           # Cloudflare Pages config (build output = public/)
  .dev.vars.example       # copy to .dev.vars for local keys
  package.json
```

Cloudflare Pages uses **file-based routing**: a file at `functions/api/llm.js` automatically serves `/api/llm`. The browser calls those same-origin routes; the functions read keys from `env` and call the providers.

## Setup

**1. Install wrangler and add your keys.**
```bash
npm install
cp .dev.vars.example .dev.vars
# edit .dev.vars with your real OPENAI_API_KEY, ANTHROPIC_API_KEY, GOOGLE_API_KEY
```

**2. Run locally.**
```bash
npm run dev          # = wrangler pages dev public
```
Open the printed localhost URL. `wrangler pages dev` serves `public/` **and** the `/api/*` functions together, loading `.dev.vars` automatically. Opening `public/index.html` as a bare file will NOT work — the `/api` routes won't exist, and calls will report "is the function deployed?".

**3. Deploy.**
```bash
npm run deploy       # = wrangler pages deploy public
```
Then set the production secrets (they are not read from `.dev.vars` in production):
```bash
npx wrangler pages secret put OPENAI_API_KEY
npx wrangler pages secret put ANTHROPIC_API_KEY
npx wrangler pages secret put GOOGLE_API_KEY
```
Or set them in the Cloudflare dashboard under **Pages → your project → Settings → Environment variables**. You can also connect the GitHub repo to Cloudflare Pages for automatic deploys on push (set build output directory to `public`).

## GitHub

```bash
git init && git add . && git commit -m "NodeForge initial"
git branch -M main
git remote add origin https://github.com/<you>/nodeforge.git
git push -u origin main
```
`.gitignore` already excludes `.dev.vars`, `.env`, and `node_modules`. **Confirm `.dev.vars` is untracked before your first push** — it holds your keys.

## Models

**Text (LLM node):** any `gpt-*`, `claude-*`, or `gemini-*` string routes automatically by prefix.

**Image (Image Gen node)** — Google's naming is confusing; these are the verified API IDs:

| Menu label | API model ID | Notes |
|---|---|---|
| Nano Banana 2 (flash) | `gemini-3.1-flash-image` | **Default.** Generalist, free/cheap tier, 4K, good text rendering |
| Nano Banana 2 Lite | `gemini-3.1-flash-lite-image` | Fastest / cheapest |
| Nano Banana Pro (paid) | `gemini-3-pro-image` | Best text rendering. **No free tier** — needs billing enabled, will error on quota otherwise. If it 404s, try `gemini-3-pro-image-preview` (see below) |
| OpenAI gpt-image-1 | `gpt-image-1` | OpenAI's image model |

> **Unverified detail worth testing:** the Nano Banana Pro API ID is in flux between `gemini-3-pro-image` and `gemini-3-pro-image-preview` across Google's own docs. This build uses the non-preview form. If Pro calls 404, edit the value in the image node's `<option>` in `index.html` and in the routing in `_providers.js` — no logic changes, just the string.

Nano Banana models generate images through the **same `generateContent` endpoint as text**, returning base64 image bytes inside `candidates[0].content.parts[].inlineData` — not a URL. `_providers.js` handles that extraction.

## Adding a provider

1. In `functions/api/_providers.js`, add a `yourProviderChat`/`yourProviderImage` function with its own auth header, request body, and **explicit response-path extraction** (the three existing ones differ — don't assume a shared shape).
2. Add a prefix branch in `callLLM` / `callImage`.
3. Add an `<option>` to the relevant node in `public/index.html`.
4. Add the key name to `.dev.vars.example` and set it as a secret.

## Current limitations (honest list)

- **Video is not implemented.** The canvas and engine support it (add a `video` node type + provider function), but no video provider is wired yet. The name says "image/video"; today it's image.
- **Image generation is synchronous.** Works for Gemini/OpenAI which return inline. Providers that return a job ID to poll (some Fal/Replicate models) would need a polling loop in their provider function.
- **No image-to-image / multi-input ports yet.** Each input port takes one wire; image nodes take a text prompt only.
- **Graph state** persists to `localStorage` (Save/Load) and exports to JSON. There's no multi-user or cloud sync.
- The **Nano Banana Pro model ID** is the one string not fully verified — see the note above.
