/** Project closure: table, tree and the record to print. */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { State } from '../../../js/modules/project-closure/domain/model.js';
import { checklistTable, topicTable, toRows, toTree } from '../../../js/modules/project-closure/io/export.js';
import { checkTableDescriptor } from '../../../js/core/table-export/descriptor.js';
import { toRecord } from '../../../js/modules/project-closure/io/record.js';
import { READY } from './fixtures.js';

const t = (/** @type {string} */ key, /** @type {any} */ params) => (params ? `${key}(${Object.values(params).join(',')})` : key);
/** @param {object} [over] @returns {any} */
const load = (over = {}) => State.fromJSON(structuredClone({ ...READY, ...over }));
/** @param {object} [over] */
const record = (over) => toRecord(load(over), { t, lang: 'en', day: (iso) => `day ${iso}` });

suite('Project closure — export', () => {
  test('one row per point, provided ones with their text from the language files', () => {
    assertDeepEqual(toRows(load(), t), [
      ['point', 'status', 'note'],
      ['points.goal', 'status_done', 'Report 7'],
      ['points.access', 'status_notApplicable', 'Nothing new'],
      ['Spare oven serviced', 'status_done', ''],
    ]);
    assertEqual(toRows(load({ points: [] }), t), null);
  });

  test('the table menu gets the checklist and the topics; empty details are null', () => {
    const points = /** @type {any} */ (checklistTable(load(), t));
    checkTableDescriptor(points);
    assertEqual(points.title, 'checklist');
    assertDeepEqual(points.columns.map((/** @type {any} */ c) => c.label), ['point', 'status', 'note']);
    assertDeepEqual(points.rows[0], ['points.goal', 'status_done', 'Report 7']);
    assertDeepEqual(points.rows[2], ['Spare oven serviced', 'status_done', null]);

    const topics = [{ id: 'a', text: 'Card payment', person: '', due: '' }, { id: 'b', text: 'Later', person: 'Purchasing', due: '2027-03-31' }];
    const open = /** @type {any} */ (topicTable(load({ topics }), t));
    checkTableDescriptor(open);
    assertEqual(open.title, 'topics');
    assertDeepEqual(open.columns.map((/** @type {any} */ c) => c.label), ['topic', 'person', 'due']);
    assertDeepEqual(open.rows, [['Card payment', null, null], ['Later', 'Purchasing', '2027-03-31']]);

    assertEqual(checklistTable(load({ points: [] }), t), null);
    assertEqual(topicTable(load({ topics: [] }), t), null);
  });

  test('the tree holds content and summary, not the markers', () => {
    const tree = /** @type {any} */ (toTree(load()));
    assertDeepEqual(Object.keys(tree), ['subject', 'handedOverBy', 'processOwner', 'points', 'acceptance', 'topics', 'summary']);
    assertEqual(tree.summary.state, 'ready');
  });

  test('the record names people, points, written topics and the signature', () => {
    const html = record();
    for (const s of ['<!DOCTYPE html>', '<html lang="en">', 'Branch manager', 'points.goal', 'Check the second branch', 'day 2027-03-31', 'notAccepted', 'signOwner']) assertTrue(html.includes(s), s);
    assertEqual(html.match(/<tr>/g)?.length, 3 + 1 + 3 + 1 + 2);
    assertTrue(!record({ topics: [] }).includes('<h2>topics</h2>'), 'no empty section');
  });

  test('the record says who accepted and what has changed since', () => {
    const acceptance = { date: '2026-12-25', processOwner: 'Branch manager' };
    const current = record({ acceptance });
    assertTrue(current.includes('acceptedBy(Branch manager,day 2026-12-25)') && !current.includes('outdated'), 'accepted');
    const outdated = record({ acceptance, points: [{ ...READY.points[0], status: 'open' }] });
    assertTrue(outdated.includes('outdated(acceptOpen(1))'), 'outdated');
  });

  test('every text of the user is escaped', () => {
    const evil = '<img src=x onerror=alert(1)>"&';
    const html = record({
      subject: evil, handedOverBy: evil, processOwner: evil,
      points: [{ id: 'a', key: '', text: evil, status: 'done', note: evil }],
      topics: [{ id: 'b', text: evil, person: evil, due: '' }],
      acceptance: { date: '2026-12-25', processOwner: evil },
    });
    assertTrue(!html.includes('<img'), 'no element');
    assertEqual(html.match(/&lt;img src=x onerror=alert\(1\)&gt;&quot;&amp;/g)?.length, 8);
  });
});
