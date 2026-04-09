# Contributing to GitKraken-Ollama Proxy

Thanks for your interest in contributing! This project is small and beginner-friendly, so don't hesitate to jump in.

## Getting Started

1. **Fork** this repo and clone your fork
2. Install dependencies: `npm install`
3. Copy the env file: `cp .env.example .env`
4. Make sure [Ollama](https://ollama.com) is installed and running (`ollama serve`)
5. Run in dev mode: `npm run dev`

## Making Changes

### Branch Naming

Create a branch from `main` with a descriptive name:

```bash
git checkout -b fix/duplicate-hunk-merging
git checkout -b feat/add-model-selection
git checkout -b docs/improve-setup-guide
```

Use prefixes: `fix/`, `feat/`, `docs/`, `refactor/`, `chore/`

### Code Guidelines

- **TypeScript only** - all source code lives in `proxy.ts`
- **Build before committing** - run `npm run build` to catch type errors
- **Keep it simple** - this is a small proxy, avoid over-engineering
- **No new dependencies** without discussion in an issue first

### Commit Messages

Write clear, concise commit messages:

```
Add hunk deduplication for same-file commits
Fix empty commit cleanup when all hunks are merged
Update README with troubleshooting section
```

- Start with a verb (Add, Fix, Update, Remove, Refactor)
- Keep the first line under 72 characters
- Add a body if the "why" isn't obvious

### Testing Your Changes

1. Run `npm run build` to verify TypeScript compiles
2. Start the proxy with `npm start` or `npm run dev`
3. Test with GitKraken by generating a commit suggestion
4. Verify the proxy logs show correct request/response handling

## Submitting a Pull Request

1. Push your branch to your fork
2. Open a PR against `main`
3. Fill out the PR template
4. Describe **what** you changed and **why**
5. Include any testing you did

### PR Checklist

- [ ] Code compiles (`npm run build`)
- [ ] Changes are in TypeScript (not compiled JS)
- [ ] No new dependencies added without prior discussion
- [ ] Commit messages are clear and descriptive
- [ ] PR description explains the change

## Reporting Issues

When opening an issue, include:

- What you expected to happen
- What actually happened
- Your environment (OS, Node version, Ollama model)
- Relevant proxy logs if applicable

## Questions?

Open an issue with the `question` label. There are no dumb questions.
