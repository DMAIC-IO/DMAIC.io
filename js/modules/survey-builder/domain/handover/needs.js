/**
 * D.Mike — Survey builder: hand-over of rating rows to the VoC tree as needs. Pure.
 *
 * The question becomes one customer voice, every chosen row a need below it.
 * `planRatingNeeds` compares rows and needs (links.js), `ratingNeedStack`
 * builds the stack from it, the markers the survey keeps included.
 */
import { planLinks } from './links.js';

/**
 * @typedef {string|{ $from: string, path: string }} Ref
 * @typedef {{ op: string, id?: string, module: string, instance?: Ref, method?: string, args?: object[] }} Op
 * @typedef {{ questionId: string, rowId: string, instanceId: string, vocId: string, needId: string, text: string }} NeedMarker
 * @typedef {{ instanceId: string, vocs: ReadonlyArray<{ id: string, text: string, needs: ReadonlyArray<{ id: string, text: string }> }> }} Tree
 * @typedef {{ questionId: string, instanceId: string|null, vocId: string|null, voice: string, links: import('./links.js').Link[] }} RatingPlan
 *   `instanceId` null to add the tree, `vocId` null to add the voice; `voice` its text
 */

/**
 * What a hand-over does for the chosen rows.
 * @param {{ question: { id: string, text: string, rows: ReadonlyArray<{ id: string, text: string }> },
 *   rowIds: ReadonlyArray<string>, markers: ReadonlyArray<NeedMarker>, trees: ReadonlyArray<Tree> }} opts
 *   question and rows with a text
 * @returns {RatingPlan}
 */
export function planRatingNeeds({ question, rowIds, markers, trees }) {
  const topic = question.text.trim();
  const own = markers.filter((m) => m.questionId === question.id && question.rows.some((r) => r.id === m.rowId));
  const all = trees.flatMap(({ instanceId, vocs }) => vocs.map((voc) => ({ instanceId, voc })));
  const found = all.find((x) => own.some((m) => m.instanceId === x.instanceId && m.vocId === x.voc.id))
    ?? all.find((x) => x.voc.text.trim() === topic);
  const links = planLinks({
    sources: question.rows.filter((r) => rowIds.includes(r.id)).map((r) => ({ key: r.id, text: r.text.trim() })),
    targets: found?.voc.needs ?? [],
    // A marker of another voice says nothing about these needs.
    markers: own.filter((m) => found && m.instanceId === found.instanceId && m.vocId === found.voc.id)
      .map((m) => ({ key: m.rowId, id: m.needId, text: m.text })),
  });
  return {
    questionId: question.id,
    instanceId: found?.instanceId ?? trees[0]?.instanceId ?? null,
    vocId: found?.voc.id ?? null,
    voice: found?.voc.text.trim() ?? topic,
    links,
  };
}

/**
 * The stack that carries a plan out; empty when nothing is to be written.
 * @param {{ plan: RatingPlan, source: string, surveyInstanceId: string }} opts `source` of a new voice
 * @returns {Op[]}
 */
export function ratingNeedStack({ plan, source, surveyInstanceId }) {
  if (plan.links.every((l) => !l.mark)) return [];
  /** @type {Op[]} */
  const stack = [];
  /** @type {Ref} */
  const instance = plan.instanceId ?? { $from: 'tree', path: 'instanceId' };
  /** @type {Ref} */
  const vocId = plan.vocId ?? { $from: 'voc', path: 'value' };
  /** @param {string} method @param {object} args @param {string} [id] */
  const tree = (method, args, id) => stack.push({ op: 'instance.call', ...(id ? { id } : {}), module: 'voc-ctx-tree', instance, method, args: [args] });
  if (plan.instanceId === null) stack.push({ op: 'module.add', id: 'tree', module: 'voc-ctx-tree' });
  if (plan.vocId === null) tree('addVoc', { text: plan.voice, source }, 'voc');
  /** @type {object[]} */
  const needs = [];
  plan.links.forEach(({ key, text, outcome, id, mark }, i) => {
    if (outcome === 'added') tree('addNeed', { vocId, text }, `need${i}`);
    if (outcome === 'updated') tree('updateNeed', { vocId, needId: id, text });
    if (mark) needs.push({ rowId: key, instanceId: instance, vocId, needId: id ?? { $from: `need${i}`, path: 'value' }, text });
  });
  stack.push({ op: 'instance.call', module: 'survey-builder', instance: surveyInstanceId, method: 'recordNeeds', args: [{ questionId: plan.questionId, needs }] });
  return stack;
}
