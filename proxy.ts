import 'dotenv/config';
import http from 'http';

// ── Types ───────────────────────────────────────────────────────────────────

interface HunkMapEntry {
  index: number;
  hunkHeader: string;
}

interface HunkMapEntryWithAssigned extends HunkMapEntry {
  assigned: boolean;
}

interface HunkRef {
  hunk: number;
}

interface Commit {
  message?: string;
  hunks: HunkRef[];
}

interface OllamaMessage {
  role: string;
  content: string;
}

interface OllamaChoice {
  message: OllamaMessage;
}

interface OllamaResponse {
  choices?: OllamaChoice[];
  [key: string]: unknown;
}

interface OllamaRequest {
  model?: string;
  messages?: Array<{ role: string; content: string }>;
  [key: string]: unknown;
}

type HunkFileMap = Record<number, string>;

// ── Config ──────────────────────────────────────────────────────────────────

const OLLAMA_PORT: number = parseInt(process.env['OLLAMA_PORT'] ?? '11434', 10);
const PROXY_PORT: number = parseInt(process.env['PROXY_PORT'] ?? '11435', 10);
const REQUEST_TIMEOUT: number = parseInt(process.env['REQUEST_TIMEOUT'] ?? '55000', 10);

// ── Helpers ─────────────────────────────────────────────────────────────────

function getHunkFile(hunkMap: HunkMapEntry[], diffText: string): HunkFileMap {
  const hunkFileMap: HunkFileMap = {};
  const lines = diffText.split('\n');
  let currentFile: string | null = null;
  const hunkHeaders: HunkMapEntryWithAssigned[] = hunkMap.map((h) => ({
    ...h,
    assigned: false,
  }));

  for (const line of lines) {
    if (line.startsWith('diff --git')) {
      currentFile = line.match(/b\/(.+)$/)?.[1] ?? currentFile;
    }
    if (line.startsWith('@@') && currentFile) {
      const trimmed = line.trim();
      const match = hunkHeaders.find(
        (h) => !h.assigned && trimmed.startsWith(h.hunkHeader.trim()),
      );
      if (match) {
        hunkFileMap[match.index] = currentFile;
        match.assigned = true;
      }
    }
  }
  return hunkFileMap;
}

function fixCommits(
  commits: Commit[],
  hunkMap: HunkMapEntry[],
  hunkFileMap: HunkFileMap,
): Commit[] {
  // 1. Find missing hunks and inject into last commit
  const expectedHunks = new Set(hunkMap.map((h) => h.index));
  const coveredHunks = new Set(commits.flatMap((c) => c.hunks.map((h) => h.hunk)));
  const missingHunks = [...expectedHunks].filter((h) => !coveredHunks.has(h));

  if (missingHunks.length > 0) {
    console.log(`\n⚠️  Missing hunks: ${missingHunks.join(', ')} — injecting into last commit`);
    const lastCommit = commits[commits.length - 1];
    if (lastCommit) {
      missingHunks.forEach((h) => lastCommit.hunks.push({ hunk: h }));
    }
  }

  // 2. Ensure hunks from the same file are never split across commits
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < commits.length; i++) {
      const commitI = commits[i];
      if (!commitI) continue;

      const filesInCommit = new Set(
        commitI.hunks.map((h) => hunkFileMap[h.hunk]).filter(Boolean),
      );

      for (const file of filesInCommit) {
        for (let j = 0; j < commits.length; j++) {
          if (i === j) continue;
          const commitJ = commits[j];
          if (!commitJ) continue;

          const strayHunks = commitJ.hunks.filter((h) => hunkFileMap[h.hunk] === file);
          if (strayHunks.length > 0) {
            console.log(`\n⚠️  File "${file}" split across commits ${i} and ${j} — merging`);
            commitI.hunks.push(...strayHunks);
            commitJ.hunks = commitJ.hunks.filter((h) => hunkFileMap[h.hunk] !== file);
            if (commitJ.hunks.length === 0) commits.splice(j, 1);
            changed = true;
            break;
          }
        }
        if (changed) break;
      }
      if (changed) break;
    }
  }

  // 3. Deduplicate hunks within each commit
  for (const commit of commits) {
    const seen = new Set<number>();
    commit.hunks = commit.hunks.filter((h) => {
      if (seen.has(h.hunk)) {
        console.log(`\n⚠️  Removing duplicate hunk ${h.hunk}`);
        return false;
      }
      seen.add(h.hunk);
      return true;
    });
  }

  // 4. Remove any empty commits left over
  const before = commits.length;
  const result = commits.filter((c) => c.hunks.length > 0);
  if (result.length < before) {
    console.log(`\n⚠️  Removed ${before - result.length} empty commit(s)`);
  }

  return result;
}

// ── Server ──────────────────────────────────────────────────────────────────

const server = http.createServer(
  (req: http.IncomingMessage, res: http.ServerResponse) => {
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      try {
        const parsed: OllamaRequest = JSON.parse(body);
        console.log('\n>>> REQUEST to', req.url, '— model:', parsed.model);
      } catch {
        console.log('\n>>> REQUEST (raw):', req.url);
      }

      const options: http.RequestOptions = {
        hostname: 'localhost',
        port: OLLAMA_PORT,
        path: req.url ?? '/',
        method: req.method ?? 'GET',
        headers: { ...req.headers, host: `localhost:${OLLAMA_PORT}` },
      };

      const proxy = http.request(options, (ollamaRes: http.IncomingMessage) => {
        let responseBody = '';
        ollamaRes.on('data', (chunk: Buffer) => (responseBody += chunk.toString()));

        ollamaRes.on('end', () => {
          let cleaned: string = responseBody;
          try {
            const parsed: OllamaResponse = JSON.parse(responseBody);
            const messageContent = parsed.choices?.[0]?.message?.content;

            if (messageContent !== undefined) {
              let content: string = messageContent;

              // Strip markdown fences
              content = content
                .replace(/^```(?:json)?\s*/i, '')
                .replace(/\s*```$/, '')
                .trim();

              try {
                const requestBody: OllamaRequest = JSON.parse(body);
                const userContent: string = requestBody.messages?.[0]?.content ?? '';
                const hunkMapMatch = userContent.match(
                  /<hunk_map>\s*(\[.*?\])\s*<\/hunk_map>/s,
                );
                const diffMatch = userContent.match(
                  /<unified_diff>([\s\S]*?)<\/unified_diff>/,
                );

                if (hunkMapMatch?.[1] && diffMatch?.[1]) {
                  const hunkMap: HunkMapEntry[] = JSON.parse(hunkMapMatch[1]);
                  const diffText: string = diffMatch[1];
                  const hunkFileMap = getHunkFile(hunkMap, diffText);
                  console.log('\nHunk→File map:', JSON.stringify(hunkFileMap, null, 2));

                  let commits: Commit[] = JSON.parse(content);
                  commits = fixCommits(commits, hunkMap, hunkFileMap);

                  const allHunks = commits.flatMap((c) => c.hunks.map((h) => h.hunk));
                  console.log(
                    '\n✅ Final hunks covered:',
                    allHunks.sort((a, b) => a - b).join(', '),
                  );
                  console.log('✅ Commits:', commits.length);

                  content = JSON.stringify(commits);
                }
              } catch (e: unknown) {
                const message = e instanceof Error ? e.message : String(e);
                console.log('⚠️  Could not fix commits:', message);
              }

              const firstChoice = parsed.choices?.[0];
              if (firstChoice) {
                firstChoice.message.content = content;
              }
              cleaned = JSON.stringify(parsed);
            }
          } catch (e: unknown) {
            const message = e instanceof Error ? e.message : String(e);
            console.log('Could not process response:', message);
          }

          res.writeHead(ollamaRes.statusCode ?? 200, {
            ...ollamaRes.headers,
            'content-length': Buffer.byteLength(cleaned),
          });
          res.end(cleaned);
        });
      });

      proxy.setTimeout(REQUEST_TIMEOUT, () => {
        console.log(`\n⚠️  Request to Ollama timed out after ${REQUEST_TIMEOUT}ms — aborting`);
        proxy.destroy();
        if (!res.headersSent) {
          res.writeHead(504, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'Ollama request timed out' }));
        }
      });

      proxy.on('error', (err: Error) => {
        console.error('Proxy error:', err);
        if (!res.headersSent) {
          res.writeHead(502, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'Proxy error communicating with Ollama' }));
        }
      });

      proxy.write(body);
      proxy.end();
    });
  },
);

server.listen(PROXY_PORT, () => {
  console.log(`Proxy running on http://localhost:${PROXY_PORT}`);
  console.log(`Forwarding to Ollama on http://localhost:${OLLAMA_PORT}`);
  console.log(`Point GitKraken to: http://localhost:${PROXY_PORT}/v1\n`);
});
