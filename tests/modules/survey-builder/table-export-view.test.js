/**
 * Survey builder: the table export of the recipients and results tabs —
 * every result table sits in an `x-table-export` host, and the descriptors
 * carry raw values (shares as fractions, unrounded means, ISO dates, five
 * distribution columns), with the real module and the real template.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { mount, stored, de } from './view-harness.js';
import tables, { selections } from '../../../js/modules/survey-builder/domain/tables.js';
import { stableText } from '../../../js/core/table-pin/pins.js';

/** @param {string} path relative to this file @returns {Promise<any>} */
async function loadJson(path) {
  return (await fetch(new URL(path, import.meta.url), { cache: 'no-cache' })).json();
}

const EXAMPLE = await loadJson('../../../js/modules/survey-builder/resources/examples/projects/survey-builder-software.json');

/** @param {object} [ui] @param {string} [tab] @returns {any} a fresh copy of the example project */
function example(ui = {}, tab = 'results') {
  const json = JSON.parse(JSON.stringify(EXAMPLE));
  json.ui = { ...json.ui, ...ui, tab };
  return json;
}

/** @param {any} v @returns {any} plain JSON copy (no Alpine proxies) */
const plain = (v) => JSON.parse(JSON.stringify(v));

/** @param {Element} el @returns {string|null} the x-table-export attribute of its closest host */
function hostAttr(el) {
  for (let n = el.parentElement; n; n = n.parentElement) {
    const name = n.getAttributeNames().find((a) => a === 'x-table-export' || a.startsWith('x-table-export:'));
    if (name) return `${name}=${n.getAttribute(name)}`;
  }
  return null;
}

suite('survey-builder table export', () => {
  test('every result table of both tabs sits in an x-table-export host', async () => {
    const h = await mount(example({ groupBy: 'q-group' }));
    const hosts = h.$$('table.dmike-table').map(hostAttr);
    assertTrue(hosts.length >= 9, `tables rendered: ${hosts.length}`);
    assertDeepEqual(hosts.filter((x) => x === null), [], 'table without export host');
    for (const want of [
      'x-table-export=recipientsTableExport', 'x-table-export=responsesTableExport', 'x-table-export=rateGroupsTableExport',
      'x-table-export=rankingTableExport', 'x-table-export=qualityTableExport', 'x-table-export=kanoOverviewTableExport', 'x-table-export:part=comparisonTableExport',
      'x-table-export:b=choiceTableExport', 'x-table-export:b=ratingTableExport', 'x-table-export:b=kanoTableExport',
    ]) assertTrue(hosts.includes(want), `missing host ${want}`);
  });

  test('summary tables: raw rate, all ranking rows, raw Better/Worse', async () => {
    const h = await mount(example());
    const vm = h.vm();
    const r = plain(vm.results);
    const rate = plain(vm.rateGroupsTableExport());
    assertEqual(rate.title, de('report.rateTitle'));
    assertDeepEqual(rate.rows, r.responseRate.groups.map((g) => [g.group || de('report.groupNone'), g.sent, g.answered, g.rate]));
    const ranking = plain(vm.rankingTableExport());
    assertEqual(ranking.rows.length, r.ratingRanking.length);
    assertDeepEqual(ranking.rows.map((x) => x[2]), r.ratingRanking.map((x) => x.mean), 'unrounded means');
    const kano = plain(vm.kanoOverviewTableExport());
    assertDeepEqual(kano.columns.map((c) => c.type), ['text', 'text', 'numeric', 'numeric']);
    assertDeepEqual(kano.rows.map((x) => [x[2], x[3]]), r.kanoOverview.map((k) => [k.cs, k.ds]));
  });

  test('question blocks: shares as fractions with „Sonstiges“, five distribution columns, Kano without importance', async () => {
    const h = await mount(example());
    const vm = h.vm();
    const block = (id) => vm.blocks.find((b) => b.key === id);
    const erp = block('q-erp');
    const choice = plain(vm.choiceTableExport(erp));
    assertEqual(choice.title, erp.title);
    assertDeepEqual(choice.columns.map((c) => c.label), [de('colOption'), de('colCount'), de('colShare'), de('report.colCiLower'), de('report.colCiUpper')]);
    const opts = plain(erp.stats.options);
    assertDeepEqual(choice.rows.slice(0, opts.length), opts.map((o) => [o.text, o.count, o.share, ...o.ci]));
    assertDeepEqual(choice.rows.at(-1), [de('answerOther'), erp.stats.otherCount, erp.stats.otherCount / erp.stats.n, ...plain(erp.stats.otherCi)]);

    const ratingBlock = block('q-rating');
    const rating = plain(vm.ratingTableExport(ratingBlock));
    assertDeepEqual(rating.columns.map((c) => c.label), [
      de('report.colItem'), de('report.colN'), de('report.colMean'), de('report.colMedian'),
      ...[1, 2, 3, 4, 5].map((value) => de('colDistValue', { value })), de('report.colNa'), de('report.colCiLower'), de('report.colCiUpper'),
    ]);
    assertDeepEqual(rating.rows, plain(ratingBlock.stats.rows).map((x) => [x.text, x.n, x.mean, x.median, ...x.dist, x.na, ...(x.ci ?? [null, null])]));

    const kano = plain(vm.kanoTableExport(block('q-kano')));
    assertEqual(kano.columns.length, 5, 'no importance column');
    assertDeepEqual(kano.rows.map((x) => x[4]), plain(block('q-kano').stats.rows).map((x) => x.n));
  });

  test('group comparison: one column per group, raw shares and means', async () => {
    const h = await mount(example({ groupBy: 'q-group' }));
    const vm = h.vm();
    const cmp = plain(vm.results.groupComparison);
    const groups = cmp.groups.map((g) => g.text);
    const tested = [de('report.colP'), de('report.colTestedN')];
    for (const part of vm.comparisonParts) {
      const d = plain(vm.comparisonTableExport(part));
      const raw = cmp.questions.find((q) => q.questionId === part.questionId);
      assertEqual(d.title, part.title);
      if (raw.type === 'rating') {
        assertDeepEqual(d.columns.map((c) => c.label), [de('report.colItem'), ...groups, de('report.colMean'), ...tested]);
        assertDeepEqual(d.rows, raw.rows.map((row) => [row.text, ...row.cells.map((c) => c.mean), row.overall, null, null]), 'three answers per group: not tested');
      } else if (raw.type === 'kano') {
        assertDeepEqual(d.columns.map((c) => c.label), [de('report.colItem'), ...groups, ...tested]);
      } else {
        assertDeepEqual(d.columns.map((c) => c.label), [de('colOption'), ...groups, ...tested]);
        assertDeepEqual(d.rows, raw.options.map((o) => [o.text, ...o.shares, null, null]));
      }
    }
  });

  test('a link reproduces the table shown, with the filter and grouping of the view', async () => {
    const h = await mount(example({ filter: { questionId: 'q-group', optionId: 'o-handel' }, groupBy: 'q-group' }));
    const vm = h.vm();
    const block = (id) => vm.blocks.find((b) => b.key === id);
    const shown = [
      vm.rateGroupsTableExport(), vm.rankingTableExport(), vm.kanoOverviewTableExport(), vm.answersTableExport(),
      ...vm.comparisonParts.map((part) => vm.comparisonTableExport(part)),
      vm.choiceTableExport(block('q-group')), vm.ratingTableExport(block('q-rating')), vm.kanoTableExport(block('q-kano')),
    ].map(plain);
    for (const { link, ...d } of shown) {
      assertDeepEqual(plain(tables[link.table]({ model: vm.model, t: vm.t, params: link.params })), d, link.table);
      const offered = selections[link.table]?.({ model: vm.model, t: vm.t });
      if (!offered) assertDeepEqual(link.params, {}, link.table);
      else assertEqual(offered.find((o) => stableText(o.params) === stableText(link.params))?.suffix, link.suffix, `${link.table}: the selection shown is offered`);
    }
    assertEqual(shown[1].link.suffix, 'Handel', 'the filter names the sheet');
    assertEqual(shown[0].link.suffix, undefined, 'the response rate is not filtered');
    assertEqual(vm.recipientsTableExport().link, undefined);
  });

  test('recipients and responses: raw dates and version, null without data', async () => {
    const h = await mount(example({}, 'recipients'));
    const vm = h.vm();
    const recipients = plain(vm.recipientsTableExport());
    const list = plain(vm.model.recipients);
    assertEqual(recipients.rows.length, list.length);
    assertDeepEqual(recipients.rows.map((x) => [x[0], x[6], x[7]]), list.map((r) => [r.name, r.sentAt || null, r.sentVersion ?? null]));
    const responses = plain(vm.responsesTableExport());
    assertDeepEqual(responses.rows.map((x) => x[0]), plain(vm.model.responses).map((r) => r.submittedAt));

    const empty = await mount(stored({ tab: 'recipients' }));
    assertEqual(empty.vm().recipientsTableExport(), null);
    assertEqual(empty.vm().responsesTableExport(), null);
    assertEqual(empty.vm().rateGroupsTableExport(), null);
    assertEqual(empty.vm().rankingTableExport(), null);
  });
});
