const http = require('http');

function getHunkFile(hunkMap, diffText) {
  const hunkFileMap = {};
  const lines = diffText.split('\n');
  let currentFile = null;
  let charPos = 0;
  const hunkHeaders = hunkMap.map(h => ({ ...h, assigned: false }));

  for (const line of lines) {
    if (line.startsWith('diff --git')) {
      currentFile = line.match(/b\/(.+)$/)?.[1] || currentFile;
    }
    if (line.startsWith('@@') && currentFile) {
      const trimmed = line.trim();
      const match = hunkHeaders.find(h => !h.assigned && trimmed.startsWith(h.hunkHeader.trim()));
      if (match) {
        hunkFileMap[match.index] = currentFile;
        match.assigned = true;
      }
    }
    charPos += line.length + 1;
  }
  return hunkFileMap;
}

function fixCommits(commits, hunkMap, hunkFileMap) {
  // 1. Find missing hunks and inject into last commit
  const expectedHunks = new Set(hunkMap.map(h => h.index));
  const coveredHunks = new Set(commits.flatMap(c => c.hunks.map(h => h.hunk)));
  const missingHunks = [...expectedHunks].filter(h => !coveredHunks.has(h));

  if (missingHunks.length > 0) {
    console.log(`\n⚠️  Missing hunks: ${missingHunks.join(', ')} — injecting into last commit`);
    missingHunks.forEach(h => commits[commits.length - 1].hunks.push({ hunk: h }));
  }

  // 2. Ensure hunks from the same file are never split across commits
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < commits.length; i++) {
      const filesInCommit = new Set(commits[i].hunks.map(h => hunkFileMap[h.hunk]).filter(Boolean));
      for (const file of filesInCommit) {
        for (let j = 0; j < commits.length; j++) {
          if (i === j) continue;
          const strayHunks = commits[j].hunks.filter(h => hunkFileMap[h.hunk] === file);
          if (strayHunks.length > 0) {
            console.log(`\n⚠️  File "${file}" split across commits ${i} and ${j} — merging`);
            commits[i].hunks.push(...strayHunks);
            commits[j].hunks = commits[j].hunks.filter(h => hunkFileMap[h.hunk] !== file);
            if (commits[j].hunks.length === 0) commits.splice(j, 1);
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
    const seen = new Set();
    commit.hunks = commit.hunks.filter(h => {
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
  const result = commits.filter(c => c.hunks.length > 0);
  if (result.length < before) {
    console.log(`\n⚠️  Removed ${before - result.length} empty commit(s)`);
  }

  return result;
}

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', chunk => body += chunk);
  req.on('end', () => {
    try {
      const parsed = JSON.parse(body);
      console.log('\n>>> REQUEST to', req.url, '— model:', parsed.model);
    } catch {
      console.log('\n>>> REQUEST (raw):', req.url);
    }

    const options = {
      hostname: 'localhost',
      port: 11434,
      path: req.url,
      method: req.method,
      headers: { ...req.headers, host: 'localhost:11434' },
    };

    const proxy = http.request(options, (ollamaRes) => {
      let responseBody = '';
      ollamaRes.on('data', chunk => responseBody += chunk);

      ollamaRes.on('end', () => {
        let cleaned = responseBody;
        try {
          const parsed = JSON.parse(responseBody);
          if (parsed.choices?.[0]?.message?.content) {
            let content = parsed.choices[0].message.content;

            // Strip markdown fences
            content = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();

            try {
              const requestBody = JSON.parse(body);
              const userContent = requestBody.messages[0].content;
              const hunkMapMatch = userContent.match(/<hunk_map>\s*(\[.*?\])\s*<\/hunk_map>/s);
              const diffMatch = userContent.match(/<unified_diff>([\s\S]*?)<\/unified_diff>/);

              if (hunkMapMatch && diffMatch) {
                const hunkMap = JSON.parse(hunkMapMatch[1]);
                const diffText = diffMatch[1];
                const hunkFileMap = getHunkFile(hunkMap, diffText);
                console.log('\nHunk→File map:', JSON.stringify(hunkFileMap, null, 2));

                let commits = JSON.parse(content);
                commits = fixCommits(commits, hunkMap, hunkFileMap);

                const allHunks = commits.flatMap(c => c.hunks.map(h => h.hunk));
                console.log('\n✅ Final hunks covered:', allHunks.sort((a,b)=>a-b).join(', '));
                console.log('✅ Commits:', commits.length);

                content = JSON.stringify(commits);
              }
            } catch (e) {
              console.log('⚠️  Could not fix commits:', e.message);
            }

            parsed.choices[0].message.content = content;
            cleaned = JSON.stringify(parsed);
          }
        } catch (e) {
          console.log('Could not process response:', e.message);
        }

        res.writeHead(ollamaRes.statusCode, {
          ...ollamaRes.headers,
          'content-length': Buffer.byteLength(cleaned),
        });
        res.end(cleaned);
      });
    });

    proxy.on('error', err => console.error('Proxy error:', err));
    proxy.write(body);
    proxy.end();
  });
});

server.listen(11435, () => {
  console.log('Proxy running on http://localhost:11435');
  console.log('Point GitKraken to: http://localhost:11435/v1\n');
});
