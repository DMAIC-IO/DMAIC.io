/**
 * DoE Planner: view part "design" (viewmodel/design.js) in the browser —
 * type picker and recommendation, resolution table, Plackett-Burman,
 * Box-Behnken, Taguchi, the general options with "new seed", and the help
 * badges of these sections.
 */
import { suite, test, assert, assertEqual, assertDeepEqual } from '../../test-utils.js';
import { State } from '../../../js/modules/doe-planner/domain/model.js';
import { designView } from '../../../js/modules/doe-planner/viewmodel/design.js';
import { faultyPB } from '../doe-planner-designs/faulty-pb.js';
import { mount, ready, plan, threeFactors, worksheet, typeIn, pick, settle, inputBadges, de, designed, partContext, partOf } from './view-harness.js';

const typeBtn = (h, key) => h.$(`.doe__design-opt[data-type="${key}"]`);

suite('doe-planner design: type picker', () => {
  test('a click selects the type; the radio state follows; the recommendation applies', async () => {
    const h = await mount(plan({ designType: 'ccd' }));
    assertEqual(typeBtn(h, 'ccd').getAttribute('aria-checked'), 'true');
    assertEqual(h.$('.doe__design-options').getAttribute('role'), 'radiogroup');
    assertEqual(h.$('.doe__recommendation-btn').dataset.recType, 'full');
    assertEqual(h.$('.doe__recommendation-btn').textContent, de('design_full'));
    assertEqual(h.$('.doe__recommendation-text').textContent, de('recFull', { k: 2 }));
    typeBtn(h, 'bb').click();
    await settle();
    assertEqual(h.vm().model.designType, 'bb');
    assertEqual(typeBtn(h, 'bb').getAttribute('aria-checked'), 'true');
    assertEqual(typeBtn(h, 'ccd').getAttribute('aria-checked'), 'false');
    h.$('.doe__recommendation-btn').click();
    await settle();
    assertEqual(h.vm().model.designType, 'full');
    assertEqual(h.calls('selectDesignType').at(-1).sourceRowCount, undefined, 'no source, no row count');
  });

  test('two-level types are disabled with a three-level factor; full shows the product', async () => {
    const f = plan().factors;
    const h = await mount(plan({ factors: [f[0], { ...f[1], levels: ['1', '3', '5'] }] }));
    assert(typeBtn(h, 'frac').disabled, 'frac disabled');
    assert(typeBtn(h, 'pb').disabled, 'pb disabled');
    assertEqual(typeBtn(h, 'frac').title, de('tipTwoLevelOnly'));
    assertEqual(typeBtn(h, 'full').querySelector('.doe__design-opt-desc').textContent, '2×3');
    assertEqual(typeBtn(h, 'ccd').querySelector('.doe__design-opt-desc').textContent, 'CCD');
  });

  test('with a source sheet the type command gets its row count', async () => {
    const ws = worksheet('Messung', { A: [1, 2, 3], B: [1, 2, 3], C: [1, 2, 3] });
    const h = await mount(plan({
      designType: 'dopt', factors: threeFactors(), sourceWorksheet: { instanceId: 'ws-1', sheetId: 'sheet_1' },
      options: { ...plan().options, optimalRuns: 6 },
    }), { 'ws-1': ws });
    typeBtn(h, 'aopt').click();
    await settle();
    assertEqual(h.vm().model.designType, 'aopt');
    assertEqual(h.calls('selectDesignType').at(-1).sourceRowCount, 3);
  });
});

suite('doe-planner design: own choice of the type', () => {
  test('resolution table: a cell of the factor count selects, others do nothing', async () => {
    const h = await mount(plan({ designType: 'frac', factors: threeFactors() }));
    assertEqual(h.$('.doe__res-info').textContent, de('resSelectPrompt'));
    const cell = h.$('.doe__res-cell[data-k="3"][data-runs="4"]');
    assert(cell, 'selectable cell');
    assertEqual(cell.dataset.res, 'III');
    cell.click();
    await settle();
    assertDeepEqual({ ...h.vm().model.selectedRes }, { k: 3, runs: 4, res: 'III', p: 1 });
    assert(h.$('.doe__res-cell[data-k="3"][data-runs="4"]').classList.contains('doe__res-cell--selected'), 'selected');
    assertEqual(h.$('.doe__res-info').textContent, `3 ${de('factors')} · 4 ${de('runs')} · ${de('resolution')} III`);
    assert(h.$('.doe__res-alias-detail'), 'alias detail');
    assert(h.$$('.doe__res-alias-table tbody tr').length > 0, 'alias rows');
    assertEqual(h.$$('.doe__res-cell[data-k="4"]').length, 0, 'other factor counts carry no data');
    assert(h.$$('.doe__res-col--active').length === 1 && h.$('.doe__res-col--active').textContent === '3', 'active column');
    // Help badges as before: title, recommendation, table title, term/aliased-with headers.
    assertEqual(inputBadges(h.container)['fields.designType'], 5);
    assert(h.$$('.doe__res-cell[data-k]').every((el) => el.getAttribute('data-help-key') === ''), 'no badge on the cells');
  });

  test('a stored Plackett-Burman design with correlated factors carries a note until it is made anew', async () => {
    const factors = Array.from({ length: 5 }, (_, i) => ({ id: i + 1, name: `F${i + 1}`, unit: '', kind: 'continuous', levels: ['0', '1'] }));
    const stored = designed(plan({ factors, designType: 'pb', selectedPBIdx: 0 }));
    assertEqual((await mount(stored)).$('.doe__pb-flaw'), null, 'correct design');

    const codedMatrix = faultyPB(5);
    const h = await mount({ ...stored, design: { ...stored.design, codedMatrix } });
    assertEqual(h.$('.doe__pb-flaw').textContent, de('pbCorrelatedNote', { button: de('reshuffle') }));
    assertDeepEqual(h.vm().model.design.codedMatrix, codedMatrix, 'the stored design stays');
    h.vm().model.reshuffle();
    await settle();
    assertEqual(h.$('.doe__pb-flaw'), null, 'gone while the new design is due');
  });

  test('a stored G-optimal design of an older version carries a note until it is made anew', async () => {
    const stored = designed(plan({ designType: 'gopt', options: { ...plan().options, optimalRuns: 6 } }));
    assertEqual((await mount(stored)).$('.doe__pb-flaw'), null, 'a design of this version');

    const { designSpaceSearch: _mark, ...older } = stored.design;
    const h = await mount({ ...stored, design: older });
    assertEqual(h.$('.doe__pb-flaw').textContent, de('gRunsOnlyNote', { button: de('reshuffle') }));
    assertDeepEqual(h.vm().model.design.codedMatrix, older.codedMatrix, 'the stored design stays');
    h.vm().model.reshuffle();
    await h.done();
    assertEqual(h.$('.doe__pb-flaw'), null, 'gone with the new design');
  });

  test('Plackett-Burman row and Taguchi array by click', async () => {
    const h = await mount(plan({ designType: 'pb' }));
    assertEqual(h.$('.doe__pb-info').textContent, de('pbSelectPrompt'));
    h.$('.doe__pb-row[data-idx="1"]').click();
    await settle();
    assertEqual(h.vm().model.selectedPBIdx, 1);
    assert(h.$('.doe__pb-row[data-idx="1"]').classList.contains('doe__pb-row--selected'), 'selected row');
    assertEqual(h.$('.doe__pb-info').textContent, `8–11 ${de('factors')}`);
    assertEqual(h.$('.doe__pb-hint').textContent, de('pbMainEffectsHint'));
    // Help badges as before: title, recommendation, panel title; none on the rows.
    assertEqual(inputBadges(h.container)['fields.designType'], 3);
    assert(h.$$('.doe__pb-row').every((el) => el.getAttribute('data-help-key') === ''), 'no badge on the rows');

    const t = await mount(plan({ designType: 'taguchi', factors: threeFactors() }));
    const rows = t.$$('.doe__taguchi-row');
    assert(rows.length > 0, 'arrays');
    assert(rows[0].classList.contains('doe__taguchi-row--selected'), 'first array preselected as before');
    const last = rows.at(-1).dataset.oa;
    rows.at(-1).click();
    await settle();
    assertEqual(t.vm().model.options.taguchiArray, last);
    assertEqual(t.$('.doe__taguchi-info').textContent, de('taguchiLevels2'));
    assertEqual(inputBadges(t.container)['fields.designType'], 3);
  });

  test('Box-Behnken: details for 3 factors, a warning for 2', async () => {
    const h = await mount(plan({ designType: 'bb', factors: threeFactors() }));
    assert(h.$('.doe__bb-detail').textContent.startsWith('3 '), h.$('.doe__bb-detail').textContent);
    // Help badges as before: no panel title badge; parameters title, randomise, replicates,
    // bb center points and the "new seed" button.
    assertEqual(inputBadges(h.container)['fields.designType'], 2);
    assertEqual(inputBadges(h.container)['fields.options'], 1 + 1 + 1 + 1 + 1);
    const w = await mount(plan({ designType: 'bb' }));
    assertEqual(w.$('.doe__bb-warning').textContent, de('bbNotAvailable', { k: 2, min: 3, max: 7 }));
  });
});

suite('doe-planner design: general options', () => {
  test('randomise and center points bind; replicates and CCD settings through the field', async () => {
    const h = await mount(plan({ designType: 'ccd' }));
    assertEqual(h.$$('.doe__center-check').length, 0, 'no general center points for ccd');
    // Help badges: title, randomise, replicates, blocks, alpha, ccd center points, new seed.
    assertEqual(inputBadges(h.container)['fields.options'], 1 + 1 + 1 + 1 + 2 + 1);
    assert(['.doe__replicates-input', '.doe__alpha-type-select', '.doe__ccd-cp-input'].every((q) => h.$(q).getAttribute('data-help-key') === ''), 'no badge on the inputs');
    h.$('.doe__randomize-check').click();
    await settle();
    assertEqual(h.vm().model.options.randomize, false);
    typeIn(h.$('.doe__replicates-input'), '3');
    await settle();
    assertEqual(h.vm().model.options.replicates, 3);
    typeIn(h.$('.doe__replicates-input'), '11');
    await settle();
    assertEqual(h.vm().model.options.replicates, 3, 'out of range rejected');
    pick(h.$('.doe__alpha-type-select'), 'face-centered');
    await settle();
    assertEqual(h.vm().model.options.alphaType, 'face-centered');
    typeIn(h.$('.doe__ccd-cp-input'), '5');
    await settle();
    assertEqual(h.vm().model.options.ccdCenterPoints, 5);
    const full = await mount(plan());
    full.$('.doe__center-check').click();
    await settle();
    assertEqual(full.vm().model.options.centerPoints, true);
  });

  test('"new seed" draws another seed and a new design', async () => {
    const h = await ready(plan());
    const before = h.vm().model.seed;
    // Help badges as before (full): design type 2; parameters 5 with the blocks plus "new seed"; the summary above the tabs 3.
    assertEqual(inputBadges(h.container)['fields.designType'], 2);
    assertEqual(inputBadges(h.container)['fields.options'], 6);
    assertEqual(h.$$('.doe__summary-card [data-help-key]').length, 3);
    assert(h.$$('.doe__design-opt').every((el) => el.getAttribute('data-help-key') === ''), 'no badge on the options');
    const btn = h.$('.doe__reshuffle-btn');
    assertEqual(btn.textContent, de('reshuffle'));
    btn.click();
    await h.done();
    assert(h.vm().model.seed !== before, 'new seed');
    assertEqual(h.vm().pending, false, 'the design was made for the new seed');
  });
});

suite('doe-planner design: reads the worksheets through ctx.source', () => {
  test('sourceRowCount without ctx.data: null without a source, the rows of the sheet with one', () => {
    const ws = worksheet('Quelle', { A: [0, 5, 10, 5] });
    const ctx = partContext({ 'ws-src': ws });
    assertEqual(partOf(designView(ctx), { model: State.fromJSON(plan()) }).sourceRowCount, null);
    const model = State.fromJSON(plan({ designType: 'dopt', sourceWorksheet: { instanceId: 'ws-src', sheetId: ws.sheets[0].id } }));
    assertEqual(partOf(designView(ctx), { model }).sourceRowCount, 4);
    const gone = State.fromJSON(plan({ designType: 'dopt', sourceWorksheet: { instanceId: 'ws-src', sheetId: 'nope' } }));
    assertEqual(partOf(designView(ctx), { model: gone }).sourceRowCount, 0);
  });
});

suite('doe-planner design: fractions stored with a resolution stated too high', () => {
  const stored = async () => (await (await fetch(new URL('./fixtures/stored-fractions-2.14.0.json', import.meta.url))).json()).projects;
  test('a notice per case, none for a correct plan', async () => {
    const button = de('reshuffle');
    const [v, iv, right] = await stored();
    const text = async (p) => (await mount(p.state)).$('.doe__pb-flaw')?.textContent;
    assertEqual(await text(v), de('fracInteractionsAliasedNote', { stated: 'V', actual: 'IV', groups: 'F1 · F2 · F3 · F7; F1 · F2 · F4 · F8; F3 · F4 · F7 · F8', button }));
    const groups = [[1, 2, 5], [1, 3, 6], [1, 7, 8], [2, 3, 7], [2, 6, 8], [3, 5, 8], [5, 6, 7]].map((g) => g.map((f) => `F${f}`).join(' · ')).join('; ');
    assertEqual(await text(iv), de('fracMainAliasedNote', { stated: 'IV', actual: 'III', groups, button }));
    assertEqual(await text(right), undefined);
  });
  test('the alias list is that of the stored runs, made anew that of the new ones', async () => {
    const h = await mount((await stored())[1].state);
    assertEqual(h.vm().aliasDetail.generators[0], 'F5 = F1 · F2');
    h.$('.doe__reshuffle-btn').click();
    await h.done();
    assertEqual(h.$('.doe__pb-flaw'), null);
    assertEqual(h.vm().aliasDetail.generators[0], 'F5 = F1 · F2 · F3');
  });
});

suite('doe-planner design: blocks', () => {
  const select = (h) => h.$('.doe__blocks-select');
  const values = (h) => [...select(h).options].map((o) => o.value);
  const notes = (h) => h.$$('.doe__split-plot-note').map((el) => el.textContent);
  const choose = async (h, value) => {
    select(h).value = value;
    select(h).dispatchEvent(new Event('change', { bubbles: true }));
    await h.done();
  };

  test('whole replicates as blocks: offered with replicates, explained, and gone again', async () => {
    const h = await ready(plan());
    assert(!values(h).includes('replicate'));
    typeIn(h.$('.doe__replicates-input'), '2');
    await h.done();
    assertEqual(select(h).value, 'none');
    assertEqual(h.vm().model.design.blockIds, undefined);
    await choose(h, 'replicate');
    const { model } = h.vm();
    assertEqual(model.options.blockReplicates, true);
    assertDeepEqual([...new Set(model.design.blockIds)].sort(), [1, 2]);
    assert(notes(h).includes(de('blocksInfo', { blocks: 2, runs: 4 })), notes(h).join('|'));
    assert(notes(h).includes(de('blocksNoDispersion')));
    await choose(h, 'none');
    assertEqual('blockReplicates' in h.vm().model.toJSON().options, false);
    assertEqual(notes(h).length, 0);
  });

  test('a replicate in two blocks: the lost interaction is named by its factors', async () => {
    const h = await ready(plan());
    assertDeepEqual(values(h), ['none', '2']);
    await choose(h, '2');
    const { model } = h.vm();
    assertEqual(model.options.blocksPerReplicate, 2);
    assertEqual(select(h).value, '2');
    const names = model.factors.map((f) => f.name).join(' · ');
    assert(notes(h).includes(de('blocksLostTwoFactor', { terms: names })), notes(h).join('|'));
    assert(!notes(h).includes(de('blocksNoDispersion')));
    await choose(h, 'none');
    assertEqual('blocksPerReplicate' in h.vm().model.toJSON().options, false);
  });

  test('different interactions per replicate are advised only where they help', async () => {
    const shown = async (/** @type {number} */ blocks, /** @type {object} */ more = {}, factors = threeFactors()) => notes(await ready(plan({
      factors, options: { ...plan().options, replicates: 2, blocksPerReplicate: blocks, ...more },
    }))).join('|');
    const advice = 'je Replikation andere Wechselwirkungen';
    const four = [...threeFactors(), { ...threeFactors()[0], id: 4, name: 'Vierter' }];
    assert((await shown(4, {}, four)).includes(advice), 'it keeps an interaction');
    assert(!(await shown(4, { partialConfounding: true })).includes(advice), 'not when chosen already');
    assert(!(await shown(4)).includes(advice), 'not when the replicates are too few for it to help');
    assert(!(await shown(2)).includes(advice), 'not when no two-factor interaction is lost');
  });

  test('a replicate of an optimal design in blocks: the choice says per replicate', async () => {
    const o = { ...plan().options, replicates: 2, optimalRuns: 12, optimalActiveTerms: ['M0', 'M1', 'M2'] };
    const h = await ready(plan({ factors: threeFactors(), designType: 'dopt', options: o }));
    const two = h.vm().blockChoices.find((/** @type {any} */ c) => c.value === '2');
    assertEqual(two.label, de('blocksOptimalEvenReplicates', { blocks: 2, runs: 6 }));
  });

  test('different interactions per replicate: offered with several blocks, named with their share', async () => {
    const h = await ready(plan({ factors: threeFactors(), options: { ...plan().options, replicates: 2 } }));
    const box = () => h.$('.doe__partial-check');
    assertEqual(box(), null);
    await choose(h, '2');
    assertEqual(box().checked, false);
    box().checked = true;
    box().dispatchEvent(new Event('change', { bubbles: true }));
    await h.done();
    assertEqual(h.vm().model.options.partialConfounding, true);
    assert(notes(h).some((n) => n.startsWith('Nur in einem Teil der Replikationen') && n.includes('(in 1 von 2)')), notes(h).join('|'));
    assert(!notes(h).includes(de('blocksKeepTwoFactor')));
    assertEqual(h.vm().assessment.powerNote, de('powerKindsBlocks'), 'the reason is the blocks, not runs in the middle');
    box().checked = false;
    box().dispatchEvent(new Event('change', { bubbles: true }));
    await h.done();
    assertEqual('partialConfounding' in h.vm().model.toJSON().options, false);
    assert(notes(h).includes(de('blocksKeepTwoFactor')));
  });

  test('one replicate with blocks: the reason, and the choice stays visible', async () => {
    const h = await ready(plan({ options: { ...plan().options, replicates: 1, blockReplicates: true } }));
    assertEqual(select(h).value, 'replicate');
    assertEqual(h.$('.doe__split-plot-problem').textContent, de('blockReason_blocksNeedReplicates'));
  });

  test('a split the plan cannot have stays selected beside its reason', async () => {
    const h = await ready(plan({ options: { ...plan().options, blocksPerReplicate: 8 } }));
    assertEqual(select(h).value, '8');
    assertEqual(h.$('.doe__split-plot-problem').textContent, de('blockReason_blocksNotPossible'));
  });

  test('central composite: the needed axial distance and center points are named before a design exists', async () => {
    const options = { ...plan().options, alphaType: 'rotatable', ccdCenterPoints: 2 };
    const h = await ready(plan({ designType: 'ccd', factors: threeFactors(), options }));
    const alpha = '1,63';
    assertDeepEqual(values(h), ['none', '2', '3']);
    const split = de('blocksSplitCcd', { blocks: 3, cube: 2, runs: 6, starRuns: 8, alpha });
    assertEqual(select(h).options[2].textContent, de('blocksSplitCenter', { split, center: 2 }));
    await choose(h, '3');
    assertEqual(h.$('.doe__split-plot-problem').textContent, de('blockReason_blocksNeedAlpha', { alpha, chosen: '1,68', center: 2, total: 6 }));
    assertEqual(h.vm().model.options.alphaType, 'rotatable', 'nothing is changed silently');
    assertEqual(h.vm().invalidReason, 'blocksNeedAlpha');
    const alphaSelect = h.$$('select').find((el) => [...el.options].some((o) => o.value === 'orthogonal'));
    alphaSelect.value = 'orthogonal';
    alphaSelect.dispatchEvent(new Event('change', { bubbles: true }));
    await h.done();
    const { model } = h.vm();
    assertEqual(model.options.alphaType, 'orthogonal');
    assertEqual(model.design.codedMatrix.length, 20);
    for (const text of [de('blocksInfo', { blocks: 3, runs: '6–8' }), de('blocksInfoCcd', { alpha }), de('blocksOrthogonal')]) {
      assert(notes(h).includes(text), notes(h).join('|'));
    }
    assert(h.$$('.doe__input-label').some((el) => el.textContent === de('centerPointsPerBlock')));
  });

  test('Box-Behnken: runs and center points per block stand in the choice', async () => {
    const factors = [...threeFactors(), { ...threeFactors()[2], id: 99, name: 'Vierter' }];
    const h = await ready(plan({ designType: 'bb', factors, options: { ...plan().options, bbCenterPoints: 3 } }));
    assertDeepEqual(values(h), ['none', '3']);
    assertEqual(select(h).options[1].textContent, de('blocksSplitCenter', { split: de('blocksSplit', { blocks: 3, runs: 11 }), center: 3 }));
    await choose(h, '3');
    assertEqual(h.vm().model.design.codedMatrix.length, 33);
    assert(notes(h).includes(de('blocksOrthogonal')), notes(h).join('|'));
    assert(!notes(h).includes(de('blocksKeepTwoFactor')));
  });
});
