import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { listRepoFiles, gitignoreMatcher } from './repo-files.mjs';

/**
 * Temporary tree with the given files.
 * @param {Record<string, string>} files
 * @returns {string}
 */
function tree(files) {
  const root = mkdtempSync(join(tmpdir(), 'repo-files-'));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true });
    writeFileSync(join(root, rel), content);
  }
  return root;
}

test('with git only tracked files count', () => {
  const root = tree({ 'a.json': '{}', 'b.json': '{}' });
  try {
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['add', 'a.json'], { cwd: root });
    assert.deepEqual(listRepoFiles(root), ['a.json']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a .git file pointing to a missing git dir falls back to the walk instead of throwing', () => {
  const root = tree({
    '.git': 'gitdir: /nonexistent/host/path/.git/worktrees/x\n',
    '.gitignore': '# generated\n/index.html\n/js/chunks/\nnode_modules/\n*.log\n!keep.log\n',
    'index.html': 'x',
    'src/index.html': 'x',
    'js/chunks/c.js': 'x',
    'js/a.js': 'x',
    'node_modules/p/i.js': 'x',
    'deep/node_modules/q.js': 'x',
    'err.log': 'x',
    'keep.log': 'x',
    'sub/.gitignore': 'local.json\n',
    'sub/local.json': '{}',
    'sub/kept.json': '{}',
  });
  try {
    assert.deepEqual(listRepoFiles(root).sort(), [
      '.gitignore', 'js/a.js', 'keep.log', 'src/index.html', 'sub/.gitignore', 'sub/kept.json',
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('gitignore patterns: anchoring, directories, globs', () => {
  const ignored = gitignoreMatcher('/docs/\n*.min.js\nbuild\na/**/z.txt\n');
  assert.equal(ignored('docs', true), true);
  assert.equal(ignored('x/docs', true), false);
  assert.equal(ignored('docs', false), false);
  assert.equal(ignored('js/app.min.js', false), true);
  assert.equal(ignored('x/build', false), true);
  assert.equal(ignored('a/b/c/z.txt', false), true);
  assert.equal(ignored('a/z.txt', false), true);
  assert.equal(ignored('b/z.txt', false), false);
});
