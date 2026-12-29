/**
 * D.Mike — lasting loop items for charts drawn in an `x-for` (live-cards.js).
 *
 * `chartViews` is built anew with every result. As loop items its entries reach
 * the chart only after the loop has run again. Undo replaces the chart settings
 * in the model (`model.charts`) as well, so the chart draws before the loop, and
 * Alpine runs an effect only once per flush: the chart stays one step behind.
 * Lasting items that read `chartViews` live let the config follow the model directly.
 */

/**
 * One reader per view; it returns the items for `x-for`, one per entry of what
 * `read` gives and the same objects until the set of ids changes. They are kept
 * per model: a rebuilt component (open, language, theme) brings a new model, and
 * its items must not read the old one.
 * @returns {<View extends { title: string, badge: object, config: object, legacyEditKey: string }>(model: object, read: () => Record<string, View>) => Record<string, View>}
 */
export function liveCards() {
  /** @type {WeakMap<object, { ids: string, cards: any }>} */
  const known = new WeakMap();
  return (model, read) => {
    const views = read();
    const ids = Object.keys(views).join();
    const hit = known.get(model);
    if (hit?.ids === ids) return hit.cards;
    const cards = Object.fromEntries(Object.entries(views).map(([id, first]) => {
      let last = first;
      // A chart that just went away keeps its last view until its element is removed.
      const view = () => { last = read()[id] ?? last; return last; };
      return [id, {
        get title() { return view().title; },
        get badge() { return view().badge; },
        get config() { return view().config; },
        get legacyEditKey() { return view().legacyEditKey; },
      }];
    }));
    known.set(model, { ids, cards });
    return cards;
  };
}
