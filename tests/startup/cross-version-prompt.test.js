/**
 * Tests for js/startup/cross-version-guard.js — the source selection guard of
 * js/startup/cross-version-prompt.js.
 *
 * findOtherVersions() reads sibling-version localStorage keys; in the test
 * environment none exist by default, so it returns [] in the clean env.
 *
 * To exercise the dismissed-flag and fresh-install branches we seed a
 * "v0.8" sibling version by writing:
 *   localStorage.setItem('dmike_v0.8_projects', JSON.stringify([{id:'p-old'}]))
 * — the exact key that findOtherVersions() counts projects from.
 *
 * Full run() flow is covered by the cross-version E2E spec.
 */
import { suite, test, assertEqual, assertTrue, afterEach } from '../test-utils.js';
import { CROSS_VERSION_DISMISSED_KEY, findCrossVersionSource } from '../../js/startup/cross-version-guard.js';

// A sibling-version key that makes findOtherVersions() return a non-empty list.
const SIBLING_PROJECTS_KEY = 'dmike_v0.8_projects';
const SIBLING_PROJECTS_VAL = JSON.stringify([{ id: 'p-old' }]);
// Its project holds a module, so the version counts as having content.
const SIBLING_PHASES_KEY = 'dmike_v0.8_p_p-old_phases';
const SIBLING_PHASES_VAL = JSON.stringify({ define: [{ id: 'old-inst' }] });

/** Seed the sibling version; with `content` false it is only a placeholder. */
function seedSibling(content = true) {
  localStorage.setItem(SIBLING_PROJECTS_KEY, SIBLING_PROJECTS_VAL);
  if (content) localStorage.setItem(SIBLING_PHASES_KEY, SIBLING_PHASES_VAL);
}

function makeCtx(projects = [{ id: 'p1' }], phases = {}) {
  return {
    stateManager: {
      getProjects: () => projects,
      get: (path) => (path === 'phases' ? phases : undefined),
    },
    modal: {}, notify: () => {}, i18n: { t: (k) => k }, eventBus: { on() {}, off() {}, emit() {} },
  };
}

suite('startup/cross-version-prompt', () => {
  afterEach(() => {
    localStorage.removeItem(CROSS_VERSION_DISMISSED_KEY);
    localStorage.removeItem(SIBLING_PROJECTS_KEY);
    localStorage.removeItem(SIBLING_PHASES_KEY);
  });

  test('exported dismissed key is version-scoped', () => {
    assertTrue(/^dmike_revisioned_v\d+\.\d+_crossVersionPromptDismissed$/.test(CROSS_VERSION_DISMISSED_KEY));
  });

  // ── no sibling data ──────────────────────────────────────────────────────────

  test('source selection is false when no other versions exist', async () => {
    // Clean test env: findOtherVersions() finds no sibling-version storage.
    assertEqual(await findCrossVersionSource(makeCtx()), null);
  });

  test('source selection is false when the only older version is a placeholder', async () => {
    seedSibling(false);
    assertEqual(await findCrossVersionSource(makeCtx([{ id: 'p1' }], { define: [] })), null);
  });

  // ── sibling present → dismissed flag branch ──────────────────────────────────

  test('source selection is false when dismissed flag set (others present, short-circuits before fresh-install check)', async () => {
    // Seed a sibling version so the first guard passes.
    seedSibling();
    // Now set the dismissed flag — source selection must return false at the second guard.
    localStorage.setItem(CROSS_VERSION_DISMISSED_KEY, '1');
    assertEqual(await findCrossVersionSource(makeCtx()), null);
  });

  test('source selection is true when others present, not dismissed, and fresh install (1 project, all phases empty)', async () => {
    seedSibling();
    // No dismissed flag, 1 project, phases all empty → fresh install.
    const ctx = makeCtx([{ id: 'p1' }], { define: [], measure: [] });
    assertEqual((await findCrossVersionSource(ctx))?.versionMM, '0.8');
  });

  // ── sibling present → fresh-install branch ───────────────────────────────────

  test('source selection is false when others present, not dismissed, but non-fresh (more than 1 project)', async () => {
    seedSibling();
    // Two projects → _isFreshInstall returns false.
    const ctx = makeCtx([{ id: 'p1' }, { id: 'p2' }], {});
    assertEqual(await findCrossVersionSource(ctx), null);
  });

  test('source selection is false when others present, not dismissed, but non-fresh (phase has instances)', async () => {
    seedSibling();
    // 1 project but define phase has a module instance → not fresh.
    const ctx = makeCtx([{ id: 'p1' }], { define: [{ id: 'inst-1', moduleId: 'sipoc' }] });
    assertEqual(await findCrossVersionSource(ctx), null);
  });
});
