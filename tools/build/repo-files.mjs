/**
 * The files of a repository, for build gates that should only look at tracked
 * files.
 *
 * Prefers `git ls-files`. Where git is unusable — no `.git`, or a worktree
 * whose `.git` file points to a git dir that does not exist here (the DDEV
 * container sees the worktree, not the host path it was created from) — it
 * walks the file system instead and drops what the `.gitignore` files exclude,
 * plus `node_modules/` and `.git`. The walk approximates the tracked files:
 * generated, gitignored output (bundles, the static handbook) stays out, so a
 * gate does not report findings in it.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ALWAYS_SKIPPED = new Set(['node_modules', '.git']);

/**
 * Regular expression source for a gitignore glob.
 * @param {string} glob
 * @returns {string}
 */
function globSource(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      if (glob[i + 2] === '/') { out += '(?:.*/)?'; i += 2; } else { out += '.*'; i += 1; }
    } else if (c === '*') out += '[^/]*';
    else if (c === '?') out += '[^/]';
    else if (c === '[') {
      const end = glob.indexOf(']', i + 1);
      if (end === -1) out += '\\[';
      else { out += `[${glob.slice(i + 1, end).replace(/^!/, '^').replace(/\\/g, '\\\\')}]`; i = end; }
    } else out += c.replace(/[.+^${}()|\\]/g, '\\$&');
  }
  return out;
}

/**
 * Rules of one `.gitignore` file.
 * @param {string} text  content of the file
 * @param {string} [base]  directory of the file relative to the root, with `/`, or `''`
 * @returns {{re: RegExp, negate: boolean, dirOnly: boolean}[]}
 */
function parseGitignore(text, base = '') {
  const rules = [];
  const prefix = base ? `${base.replace(/[.+^${}()|[\]\\*?]/g, '\\$&')}/` : '';
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.replace(/(?<!\\)\s+$/, '');
    if (!line || line.startsWith('#')) continue;
    const negate = line.startsWith('!');
    if (negate) line = line.slice(1);
    line = line.replace(/^\\/, '');
    const dirOnly = line.endsWith('/');
    if (dirOnly) line = line.slice(0, -1);
    if (!line) continue;
    const anchored = line.includes('/');
    if (line.startsWith('/')) line = line.slice(1);
    const body = globSource(line);
    rules.push({ re: new RegExp(`^${prefix}${anchored ? '' : '(?:.*/)?'}${body}$`), negate, dirOnly });
  }
  return rules;
}

/**
 * Whether a path is ignored by the rules; the last matching rule wins.
 * @param {{re: RegExp, negate: boolean, dirOnly: boolean}[]} rules
 * @param {string} rel
 * @param {boolean} isDir
 * @returns {boolean}
 */
function isIgnored(rules, rel, isDir) {
  let ignored = false;
  for (const rule of rules) {
    if (rule.dirOnly && !isDir) continue;
    if (rule.re.test(rel)) ignored = !rule.negate;
  }
  return ignored;
}

/**
 * Matcher for the content of a root `.gitignore`. Supports comments,
 * negation, anchoring (`/x`, `a/b`), directory patterns (`x/`) and the globs
 * `*`, `**`, `?` and `[…]`.
 * @param {string} text  content of the `.gitignore`
 * @returns {(rel: string, isDir: boolean) => boolean}  whether a path (relative, with `/`) is ignored
 */
export function gitignoreMatcher(text) {
  const rules = parseGitignore(text);
  return (rel, isDir) => isIgnored(rules, rel, isDir);
}

/**
 * Files of the repository below `root`, relative to it, with `/`. With git:
 * the tracked files that still exist. Without a usable git: a file-system walk
 * minus gitignored files, `node_modules/` and `.git`.
 * @param {string} root
 * @returns {string[]}
 */
export function listRepoFiles(root) {
  let files;
  try {
    if (!existsSync(join(root, '.git'))) throw new Error('no git');
    files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\0').filter(Boolean);
  } catch {
    files = [];
    const walk = (dir, inherited) => {
      const base = relative(root, dir).split(sep).join('/');
      const ignoreFile = join(dir, '.gitignore');
      const rules = existsSync(ignoreFile)
        ? [...inherited, ...parseGitignore(readFileSync(ignoreFile, 'utf8'), base)]
        : inherited;
      for (const name of readdirSync(dir)) {
        if (ALWAYS_SKIPPED.has(name)) continue;
        const full = join(dir, name);
        const rel = base ? `${base}/${name}` : name;
        const isDir = statSync(full, { throwIfNoEntry: false })?.isDirectory() ?? false;
        if (isIgnored(rules, rel, isDir)) continue;
        if (isDir) walk(full, rules);
        else files.push(rel);
      }
    };
    walk(root, []);
  }
  return files.filter((f) => existsSync(join(root, f)));
}
