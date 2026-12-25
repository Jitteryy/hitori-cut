import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url)), python = process.platform === 'win32' ? 'python' : 'python3';
const git = (...words: string[]) => execFileSync('git', words, { cwd: root, encoding: 'utf8' });

test('the archive holds everything that a build from it needs: both pages, the scripts and every file the site shows', () => {
  // The real script and the real commit, only with an own folder for the built site and the archive.
  const room = mkdtempSync(path.join(tmpdir(), 'hitori-archive-'));
  try {
    mkdirSync(path.join(room, 'scripts')); mkdirSync(path.join(room, 'dist')); writeFileSync(path.join(room, 'dist', 'index.html'), 'page');
    copyFileSync(path.join(root, 'scripts', 'package-offline.py'), path.join(room, 'scripts', 'package-offline.py')); writeFileSync(path.join(room, '.git'), 'gitdir: ' + git('rev-parse', '--absolute-git-dir'));
    execFileSync(python, ['scripts/package-offline.py'], { cwd: room });
    const names = new Set(JSON.parse(execFileSync(python, ['-c', "import json, zipfile; print(json.dumps(zipfile.ZipFile('hitori-cut-offline.zip').namelist()))"], { cwd: room, encoding: 'utf8', maxBuffer: 1 << 26 })) as string[]);
    const pages = [.../input: \[(.+?)\]/.exec(readFileSync(path.join(root, 'vite.config.ts'), 'utf8'))![1].matchAll(/'(.+?)'/g)].map(page => page[1]), scripts = readFileSync(path.join(root, 'package.json'), 'utf8').match(/scripts\/[\w-]+\.mjs/g)!;
    assert.ok(pages.length > 1 && scripts.length > 3);
    // The editor loads the logo, the music and the narrator from public/ too.
    const needed = [...pages, ...scripts, 'package.json', 'package-lock.json', 'tsconfig.json', 'vite.config.ts', ...git('ls-tree', '-r', '--name-only', 'HEAD', 'src', 'public').trim().split('\n')];
    assert.deepEqual(needed.filter(name => !names.has('hitori-cut/' + name)), []); assert.ok(names.has('hitori-cut/dist/index.html'));
  } finally { rmSync(room, { recursive: true, force: true }); }
});
