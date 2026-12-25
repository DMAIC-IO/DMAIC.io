import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { checkEvidence, evidenceOf, evidenceProblem, readProject, withoutMinitab } from './reference-evidence.mjs';
import { FURTHER_FIXTURES, HELPER_ENGINES, LAB_ENGINES, LAB_FIXTURES, PROCEDURES } from '../../tests/reference/procedures.mjs';
import { EXEMPTION_COUNT, REFERENCE_EXEMPTIONS } from './reference-exemptions.mjs';

const NIST = { kind: 'nist', source: 'https://www.itl.nist.gov/x.dat', retrieved_at: '2026-12-23' };
const doc = (...evidence) => ({ test_cases: evidence.map((e, i) => ({ id: `c${i}`, ...(e && { evidence: e }) })) });

/** A project in which everything is in order; each test breaks one thing. */
const project = (over = {}) => ({
  procedures: [{ id: 'a', engine: 'a-engine', fixtures: ['cat/a.fixtures.json'] }],
  engines: ['a-engine', 'helper'],
  helpers: [{ engine: 'helper', reason: 'no result of its own' }],
  exemptions: [],
  exemptionCount: 0,
  fixtures: { 'cat/a.fixtures.json': doc(null, NIST) },
  unread: [],
  unlisted: [],
  furtherFixtures: [],
  ...over,
});
const EMPTY = { 'cat/a.fixtures.json': doc(null) };

test('a complete evidence is valid, anything missing or unknown is named', () => {
  assert.equal(evidenceProblem(NIST), null);
  assert.match(evidenceProblem({ ...NIST, kind: 'engine' }), /kind/);
  assert.match(evidenceProblem({ ...NIST, source: ' ' }), /source/);
  assert.match(evidenceProblem({ ...NIST, retrieved_at: '23.12.2026' }), /retrieved_at/);
  assert.match(evidenceProblem('NIST'), /object/);
});

test('evidence is found on the cases of every fixture format', () => {
  assert.deepEqual(evidenceOf(doc(null, NIST)).map((e) => e.id), ['c1']);
  assert.deepEqual(evidenceOf({ two: [{ id: 'x', evidence: NIST }], k: [{ id: 'y' }] }).map((e) => e.id), ['x']);
});

test('evidence inside the inputs or the expected values is not found', () => {
  assert.deepEqual(evidenceOf({ test_cases: [{ id: 'x', inputs: { rows: [{ id: 'y', evidence: NIST }] } }] }), []);
});

test('a project in order has no findings', () => {
  assert.deepEqual(checkEvidence(project()), []);
});

test('a procedure without evidence is a finding, unless it is exempt', () => {
  assert.match(checkEvidence(project({ fixtures: EMPTY })).join(), /^a: no case with evidence/);
  const exemptions = [{ id: 'a', reason: 'own engine' }];
  assert.deepEqual(checkEvidence(project({ fixtures: EMPTY, exemptions, exemptionCount: 1 })), []);
});

test('invalid evidence is a finding and does not count', () => {
  const found = checkEvidence(project({ fixtures: { 'cat/a.fixtures.json': doc({ ...NIST, kind: 'engine' }) } }));
  assert.equal(found.length, 2);
  assert.match(found.join('\n'), /cat\/a\.fixtures\.json c0: kind/);
});

test('an exemption must be needed, known and have a reason', () => {
  const run = (exemption) => checkEvidence(project({ exemptions: [exemption], exemptionCount: 1 })).join();
  assert.match(run({ id: 'a', reason: 'own engine' }), /a: has evidence now/);
  assert.match(run({ id: 'gone', reason: 'own engine' }), /gone: exempt, but not a procedure/);
  assert.match(checkEvidence(project({ fixtures: EMPTY, exemptions: [{ id: 'a' }], exemptionCount: 1 })).join(), /a: exempt without a reason/);
});

test('the number of exemptions is pinned in both directions', () => {
  const exemptions = [{ id: 'a', reason: 'own engine' }];
  assert.match(checkEvidence(project({ fixtures: EMPTY, exemptions, exemptionCount: 0 })).join(), /1 exemptions, EXEMPTION_COUNT is 0/);
  assert.match(checkEvidence(project({ exemptionCount: 1 })).join(), /0 exemptions, EXEMPTION_COUNT is 1/);
});

test('an engine that is neither a procedure nor a helper is a finding', () => {
  assert.match(checkEvidence(project({ engines: ['a-engine', 'helper', 'new-engine'] })).join(), /new-engine: neither/);
});

test('an engine listed twice, unknown or as a helper without a reason is a finding', () => {
  assert.match(checkEvidence(project({ helpers: [{ engine: 'helper', reason: 'x' }, { engine: 'a-engine', reason: 'x' }] })).join(), /a-engine: helper and procedure/);
  assert.match(checkEvidence(project({ engines: ['a-engine'] })).join(), /helper: no such engine/);
  assert.match(checkEvidence(project({ engines: ['helper'] })).join(), /a-engine: no such engine/);
  assert.match(checkEvidence(project({ helpers: [{ engine: 'helper' }] })).join(), /helper: helper without a reason/);
});

test('a missing fixture file and one that no test reads are findings', () => {
  assert.match(checkEvidence(project({ fixtures: {} })).join(), /cat\/a\.fixtures\.json: missing/);
  assert.match(checkEvidence(project({ unread: ['cat/a.fixtures.json'] })).join(), /cat\/a\.fixtures\.json: read by no test/);
});

test('a fixture file that no procedure names is a finding, unless it is listed with a reason', () => {
  const path = 'cat/b.fixtures.json';
  assert.match(checkEvidence(project({ unlisted: [path] })).join(), /cat\/b\.fixtures\.json: named by no procedure/);
  assert.deepEqual(checkEvidence(project({ unlisted: [path], furtherFixtures: [{ path, reason: 'tables only' }] })), []);
  assert.match(checkEvidence(project({ unlisted: [path], furtherFixtures: [{ path }] })).join(), /b\.fixtures\.json: further fixture without a reason/);
  assert.match(checkEvidence(project({ furtherFixtures: [{ path, reason: 'tables only' }] })).join(), /b\.fixtures\.json: further fixture, but missing or named by a procedure/);
});

test('procedures that depend on a convention are listed until they have a Minitab case', () => {
  const minitab = { ...NIST, kind: 'minitab', source: 'Minitab 22.5.1' };
  const p = [{ id: 'cpk', engine: 'e', fixtures: ['capability/cpk.fixtures.json'] }, { id: 'a', engine: 'a', fixtures: ['cat/a.fixtures.json'] }];
  const list = (e) => withoutMinitab(p, { 'capability/cpk.fixtures.json': doc(e), 'cat/a.fixtures.json': doc(null) });
  assert.deepEqual(list(NIST), ['cpk']);
  assert.deepEqual(list(minitab), []);
});

test('every procedure has an independent reference case or is exempt', async (t) => {
  const found = await readProject(fileURLToPath(new URL('../../', import.meta.url)), { procedures: PROCEDURES, labFixtures: LAB_FIXTURES, labEngines: LAB_ENGINES });
  const findings = checkEvidence({ ...found, helpers: HELPER_ENGINES, furtherFixtures: FURTHER_FIXTURES, exemptions: REFERENCE_EXEMPTIONS, exemptionCount: EXEMPTION_COUNT });
  assert.deepEqual(findings, [], 'what to do: header of tools/build/reference-evidence.mjs');
  const open = withoutMinitab(found.procedures, found.fixtures);
  t.diagnostic(`${found.procedures.length} procedures, ${REFERENCE_EXEMPTIONS.length} exempt; no Minitab case yet (${open.length}): ${open.join(', ')}`);
});
