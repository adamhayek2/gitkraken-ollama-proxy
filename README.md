# GitKraken-Ollama Proxy

## Why?

If you've used GitKraken's AI commit feature, you've probably noticed that your AI credit limit disappears _fast_. Every commit suggestion eats into your quota, and before you know it you're staring at a "limit reached" message halfway through your workday.

This proxy lets you **use your own local LLM** (via [Ollama](https://ollama.com)) instead of GitKraken's hosted AI — so you get unlimited AI-generated commit messages at zero cost, running entirely on your machine.

## What does it do?

This project sits between GitKraken and Ollama as a lightweight HTTP proxy. It:

1. **Forwards** GitKraken's AI requests to your local Ollama instance
2. **Post-processes** the LLM responses to fix common issues with generated commit structures:
   - Injects any hunks the model forgot to include
   - Merges hunks from the same file that got split across separate commits
   - Deduplicates hunks
   - Cleans up empty commits

The result: cleaner, more reliable commit suggestions — powered by whatever model your hardware can handle.

## Requirements

- [Node.js](https://nodejs.org) (v18+)
- [Ollama](https://ollama.com) installed and running
- A model pulled in Ollama (see below)

## How to run

### 1. Install Ollama

Download and install from [ollama.com](https://ollama.com).

### 2. Pull a model

Pick a model your machine can handle. I settled on `qwen2.5:14b` which takes roughly 10 GB of RAM:

```bash
ollama pull qwen2.5:14b
```

> **Note:** GitKraken has a **1-minute timeout** on AI requests. Make sure the model you choose can generate responses well within that window on your hardware — if the model is too large or slow, GitKraken will time out before getting a response.

### 3. Start Ollama

```bash
ollama serve
```

This starts Ollama on its default port (`11434`).

### 4. Build and run the proxy

```bash
npm install
npm run build
npm start
```

Or for development:

```bash
npm run dev
```

The proxy runs on port `11435` by default. Both ports are configurable via a `.env` file:

```bash
cp .env.example .env
```

Then edit `.env` to your liking:

```env
OLLAMA_PORT=11434
PROXY_PORT=11435
REQUEST_TIMEOUT=55000
```

`REQUEST_TIMEOUT` is the maximum time (in milliseconds) the proxy will wait for Ollama to respond before aborting the request. Defaults to `55000` (55 seconds), which sits safely under GitKraken's 1-minute timeout. If a request exceeds this limit, the proxy kills the connection to Ollama so it stops generating and frees up resources.

### 5. Configure GitKraken

1. Open **GitKraken** → **Settings** → **GitKraken AI**
2. Select **"Use your own API key to make AI"**
3. Choose **Ollama** as the provider
4. Set the Ollama URL to `http://localhost:11435/v1`
5. Select the model you pulled (if you have multiple models available, pick whichever you like)

That's it!

## Please contribute

This is not a perfect project — it was built by me and Claude because I needed a fast solution to a real problem. If you find bugs, have ideas, or want to improve things, PRs and issues are very welcome.

Happy committing! :)
