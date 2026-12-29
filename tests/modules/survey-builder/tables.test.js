/**
 * Survey builder: the linkable tables (domain/tables.js) — keyed columns,
 * fixed filter and grouping, no result once what they refer to is gone.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import tables, { selections } from '../../../js/modules/survey-builder/domain/tables.js';
import { checkLinkable } from '../../helpers/row-names.js';
import { EXAMPLE, copy, load } from './cases.js';

const t = (key, params) => (params ? `${key}${JSON.stringify(params)}` : key);

/** @param {(json: any) => void} [change] @returns {any} a model of the example project */
function model(change = () => {}) {
  const json = copy(EXAMPLE);
  change(json);
  return load(json);
}

const build = (m, name, params) => {
  const d = tables[name]({ model: m, t, params, d: () => { throw new Error('reads no derived value'); }, src: null });
  return d && checkLinkable('survey-builder', name, d);
};

const TRADE = { questionId: 'q-group', optionId: 'o-handel' };
const RATING = { filter: null, questionId: 'q-rating' };
const question = (json, id) => json.survey.sections.flatMap((s) => s.questions).find((q) => q.id === id);
const without = (list, id) => list.filter((x) => x.id !== id);
const dropQuestion = (id) => (json) => { for (const s of json.survey.sections) s.questions = without(s.questions, id); };

suite('survey-builder linkable tables', () => {
  test('every table has a unique key per column', () => {
    const m = model();
    for (const [name, params] of /** @type {[string, object][]} */ ([
      ['rateGroups', {}], ['ranking', { filter: null }], ['kanoOverview', { filter: null }], ['quality', { filter: null }],
      ['comparison', { filter: null, groupBy: 'q-group', questionId: 'q-rating' }],
      ['comparison', { filter: null, groupBy: 'q-group', questionId: 'q-kano' }],
      ['comparison', { filter: null, groupBy: 'q-group', questionId: 'q-erp' }],
      ['choice', { filter: null, questionId: 'q-erp' }], ['rating', RATING], ['kano', { filter: null, questionId: 'q-kano' }], ['answers', {}],
    ])) {
      const d = build(m, name, params);
      assertTrue(d.rows.length > 0, `${name} has rows`);
      assertTrue(d.columns.every((c) => c.key), `${name} has keys`);
    }
  });

  test('the fixed filter counts, not the one in the view', () => {
    const all = build(model(), 'rating', RATING);
    const trade = build(model(), 'rating', { ...RATING, filter: TRADE });
    assertTrue(all.rows[0][1] > trade.rows[0][1], 'the filter reduces n');
    const viewed = model((json) => { json.ui = { ...json.ui, filter: TRADE, groupBy: 'q-group' }; });
    assertDeepEqual(build(viewed, 'rating', RATING), all);
  });

  test('a deleted filter option gives no result, never unfiltered rows', () => {
    const m = model((json) => { const q = question(json, 'q-group'); q.options = without(q.options, 'o-handel'); });
    for (const [name, params] of /** @type {[string, object][]} */ ([
      ['rating', { ...RATING, filter: TRADE }], ['ranking', { filter: TRADE }], ['kanoOverview', { filter: TRADE }], ['quality', { filter: TRADE }],
    ])) assertEqual(build(m, name, params), null, name);
  });

  test('a deleted grouping or linked question gives no result', () => {
    const params = { filter: null, groupBy: 'q-group', questionId: 'q-rating' };
    assertEqual(build(model(dropQuestion('q-group')), 'comparison', params), null);
    assertEqual(build(model(dropQuestion('q-rating')), 'comparison', params), null);
    assertEqual(build(model(dropQuestion('q-rating')), 'rating', RATING), null);
  });

  test('a question that changed its type gives no result', () => {
    const m = model();
    assertEqual(build(m, 'choice', RATING), null);
    assertEqual(build(m, 'rating', { filter: null, questionId: 'q-kano' }), null);
  });

  test('answers: one row per response, unfiltered; anonymous drops the recipient', () => {
    const viewed = model((json) => { json.ui = { ...json.ui, filter: TRADE }; });
    const named = build(viewed, 'answers', {});
    assertEqual(named.rows.length, EXAMPLE.responses.length);
    assertTrue(named.columns.some((c) => c.key === 'recipient'));
    const anonymous = build(model((json) => { json.survey.anonymous = true; }), 'answers', {});
    assertDeepEqual(anonymous.columns.map((c) => c.key), named.columns.map((c) => c.key).filter((k) => k !== 'recipient'));
  });

  test('a choice refers to those who answered; a multiple choice says so in its heading', () => {
    const choice = (type) => build(model((json) => {
      question(json, 'q-erp').type = type;
      const answers = json.responses.filter((r) => r.answers['q-erp']);
      answers.forEach((r, i) => {
        if (i === 0) delete r.answers['q-erp'];
        else if (type === 'multi') r.answers['q-erp'] = typeof r.answers['q-erp'] === 'string' ? { ids: [r.answers['q-erp']], other: null } : { ids: [], ...r.answers['q-erp'] };
      });
    }), 'choice', { filter: null, questionId: 'q-erp' });
    for (const [type, label] of [['single', 'colShare'], ['multi', 'colShareMulti']]) {
      const d = choice(type);
      assertEqual(d.columns.find((c) => c.key === 'share').label, label);
      assertEqual(d.rows.reduce((sum, r) => sum + r[2], 0), 1, `${type}: the shares of those who answered add up`);
    }
  });

  test('renaming a group or a row keeps the column keys', () => {
    const renamed = model((json) => {
      question(json, 'q-group').options[0].text = 'Neu';
      question(json, 'q-rating').rows[0].text = 'Neu';
    });
    const params = { filter: null, groupBy: 'q-group', questionId: 'q-rating' };
    const keys = (d) => d.columns.map((c) => c.key);
    assertDeepEqual(keys(build(renamed, 'comparison', params)), keys(build(model(), 'comparison', params)));
    assertDeepEqual(keys(build(renamed, 'answers', {})), keys(build(model(), 'answers', {})));
  });

  test('selections: every filter, question and grouping once, each one a valid table', () => {
    const m = model();
    const of = (name) => selections[name]({ model: m, t, d: () => null, src: null });
    const options = m.survey.sections.flatMap((s) => s.questions).filter((q) => ['single', 'multi'].includes(q.type)).flatMap((q) => q.options);
    assertDeepEqual(of('ranking')[0], { params: { filter: null } });
    assertEqual(of('ranking').length, 1 + options.length);
    const trade = of('rating').find((s) => s.params.filter?.optionId === 'o-handel');
    assertDeepEqual(trade.params, { filter: TRADE, questionId: 'q-rating' });
    assertEqual(trade.suffix, options.find((o) => o.id === 'o-handel').text);
    assertTrue(of('comparison').every((s) => s.params.groupBy !== s.params.questionId));
    for (const name of Object.keys(selections)) {
      const all = of(name);
      assertEqual(new Set(all.map((s) => JSON.stringify(s.params))).size, all.length, `${name}: no selection twice`);
      for (const { params } of all.filter((s) => s.params.filter === null)) assertTrue(build(m, name, params) !== null, `${name} ${JSON.stringify(params)}`);
    }
  });
});
