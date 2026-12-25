/**
 * D.Mike — Affinity diagram: hand-over of the groups to the VoC tree. Pure.
 *
 * The topic becomes one customer voice, every group with a name and a card a
 * need below it. `planNeeds` compares the groups with the needs that exist,
 * `needStack` builds the stack from it. A need belongs to a group by the marker
 * the diagram keeps (`handovers`), else by the same text; every need belongs to
 * one group only. So a repeated hand-over adds no duplicate, not even after
 * undo in the diagram took the markers back.
 *
 * | Need in the tree        | Group since then | Outcome     |
 * |-------------------------|------------------|-------------|
 * | none, or deleted there  | any              | `added`     |
 * | exists                  | same name        | `unchanged` |
 * | text as handed over     | renamed          | `updated`   |
 * | edited there            | renamed          | `kept`      |
 */
import { readyGroups } from './board.js';

export { readyGroups };

/**
 * @typedef {import('./board.js').Card} Card
 * @typedef {import('./board.js').Group} Group
 * @typedef {import('./model.types.js').StateFields['handovers'][number]} Handover
 * @typedef {string|{ $from: string, path: string }} Ref
 * @typedef {{ op: 'module.add', id: string, module: string }
 *   | { op: 'instance.call', id?: string, module: string, instance: Ref, method: string, args: object[] }} Op
 * @typedef {{ id: string, text: string }} Need
 * @typedef {{ id: string, text: string, needs: ReadonlyArray<Need> }} Voice
 * @typedef {{ instanceId: string, vocs: ReadonlyArray<Voice> }} Tree
 * @typedef {{ groupId: string, text: string, outcome: 'added'|'updated'|'unchanged'|'kept', needId: string|null, mark: boolean }} PlannedNeed
 *   `mark`: the marker is missing or outdated and has to be written
 * @typedef {{ instanceId: string|null, vocId: string|null, voice: string, needs: PlannedNeed[] }} NeedPlan
 *   `instanceId` null to add the tree, `vocId` null to add the voice; `voice` its text
 */

/**
 * The voice of an earlier hand-over: by marker, else the one with the topic as its text.
 * @param {ReadonlyArray<Tree>} trees @param {ReadonlyArray<Handover>} handovers @param {string} topic
 * @returns {{ instanceId: string, voc: Voice }|null}
 */
function voiceOf(trees, handovers, topic) {
  const all = trees.flatMap(({ instanceId, vocs }) => vocs.map((voc) => ({ instanceId, voc })));
  return all.find((x) => handovers.some((h) => h.instanceId === x.instanceId && h.vocId === x.voc.id))
    ?? all.find((x) => x.voc.text.trim() === topic)
    ?? null;
}

/**
 * What a hand-over does for every group that is ready.
 * @param {{ topic: string, cards: ReadonlyArray<Card>, groups: ReadonlyArray<Group>, handovers: ReadonlyArray<Handover>, trees: ReadonlyArray<Tree> }} opts
 * @returns {NeedPlan}
 */
export function planNeeds({ topic, cards, groups, handovers, trees }) {
  const found = voiceOf(trees, handovers, topic.trim());
  const existing = found?.voc.needs ?? [];
  // A marker of another voice or of a deleted group says nothing about these needs.
  const markers = handovers.filter((h) => found && h.instanceId === found.instanceId && h.vocId === found.voc.id && groups.some((g) => g.id === h.groupId));
  const claimed = new Set(markers.map((h) => h.needId));
  const needs = readyGroups(groups, cards).map((g) => {
    const text = g.name.trim();
    const base = { groupId: g.id, text };
    const marker = markers.find((h) => h.groupId === g.id);
    const need = existing.find((n) => n.id === marker?.needId)
      ?? existing.find((n) => !claimed.has(n.id) && n.text.trim() === text);
    if (!need) return { ...base, outcome: /** @type {const} */ ('added'), needId: null, mark: true };
    claimed.add(need.id);
    const handedOver = need.id === marker?.needId ? marker.text : null;
    if (handedOver === text) return { ...base, outcome: /** @type {const} */ ('unchanged'), needId: need.id, mark: false };
    if (need.text.trim() === text) return { ...base, outcome: /** @type {const} */ ('unchanged'), needId: need.id, mark: true };
    const untouched = need.text === handedOver;
    return { ...base, outcome: /** @type {'updated'|'kept'} */ (untouched ? 'updated' : 'kept'), needId: need.id, mark: untouched };
  });
  return { instanceId: found?.instanceId ?? trees[0]?.instanceId ?? null, vocId: found?.voc.id ?? null, voice: found?.voc.text.trim() ?? topic.trim(), needs };
}

/**
 * The stack that carries a plan out, the markers included; empty when nothing
 * is to be written.
 * @param {{ plan: NeedPlan, topic: string, source: string, selfId: string }} opts
 *   `source` of a new voice; `selfId` instance of the diagram
 * @returns {Op[]}
 */
export function needStack({ plan, topic, source, selfId }) {
  if (plan.needs.every((n) => !n.mark)) return [];
  /** @type {Op[]} */
  const stack = [];
  /** @type {Ref} */
  const instance = plan.instanceId ?? { $from: 'tree', path: 'instanceId' };
  /** @type {Ref} */
  const vocId = plan.vocId ?? { $from: 'voc', path: 'value' };
  /** @param {string} method @param {object} args @param {string} [id] */
  const tree = (method, args, id) => stack.push({ op: 'instance.call', ...(id ? { id } : {}), module: 'voc-ctx-tree', instance, method, args: [args] });
  if (plan.instanceId === null) stack.push({ op: 'module.add', id: 'tree', module: 'voc-ctx-tree' });
  if (plan.vocId === null) tree('addVoc', { text: topic.trim(), source }, 'voc');
  plan.needs.forEach(({ groupId, text, outcome, needId, mark }, i) => {
    if (outcome === 'added') tree('addNeed', { vocId, text }, `need${i}`);
    if (outcome === 'updated') tree('updateNeed', { vocId, needId, text });
    if (!mark) return;
    const marker = { groupId, instanceId: instance, vocId, needId: needId ?? { $from: `need${i}`, path: 'value' }, text };
    stack.push({ op: 'instance.call', module: 'affinity-diagram', instance: selfId, method: 'recordHandover', args: [marker] });
  });
  return stack;
}
