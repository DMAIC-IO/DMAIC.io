/**
 * Test helper: a stand-in for the dialog service. `form` borrows the content
 * and gives it back when it closes; `confirm` answers with `answer`.
 * @returns {any} `{ open, confirms, answer, confirm, form }`; `open` is `{ opts, body, api }` or `null`
 */
export function fakeDialog() {
  /** @type {any} */
  const d = {
    open: null,
    confirms: [],
    answer: true,
    async confirm(/** @type {any} */ opts) { d.confirms.push(opts); return d.answer; },
    form(/** @type {any} */ opts) {
      return new Promise((resolve) => {
        const body = document.createElement('div');
        document.body.append(body);
        const home = opts.content.parentNode;
        const next = opts.content.nextSibling;
        body.append(opts.content);
        let settled = false;
        const finish = (/** @type {boolean} */ result) => {
          if (settled) return;
          settled = true;
          home.insertBefore(opts.content, next);
          body.remove();
          d.open = null;
          resolve(result);
        };
        const api = {
          confirm: () => { if (!settled && !(opts.onConfirm && opts.onConfirm(body) === false)) finish(true); },
          cancel: () => finish(false),
          del: () => { if (!settled && !(opts.onDelete && opts.onDelete() === false)) finish(true); },
        };
        d.open = { opts, body, api };
        opts.onMount?.(body, { confirm: api.confirm, cancel: api.cancel });
      });
    },
  };
  return d;
}
