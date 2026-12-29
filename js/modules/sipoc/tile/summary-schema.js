import { boolean, defineWidget, list, number, object, text } from '../../../core/model.js';

export default defineWidget({
  name: 'sipoc.summary',
  props: {
    summary: object({
      empty: boolean(),
      columns: list(object({
        key: text(),
        letter: text(),
        count: number(),
        top: list(text()),
        more: number(),
      })),
    }),
  },
});
