import schema from './summary-schema.js';

export default {
  schema,
  template: 'js/modules/sipoc/resources/widget.summary.html',
  mount() {},
  /** @param {{ props: { summary: { empty: boolean, columns: {count: number}[] } }, services: { i18n: { t: Function } } }} bindings */
  view({ props, services: { i18n } }) {
    return {
      t: (key, params) => i18n.t(`modules.sipoc.${key}`, params),
      get filledText() {
        const { empty, columns } = props.summary;
        const filled = columns.filter((col) => col.count > 0).length;
        if (empty || filled === columns.length) return '';
        return this.t('tileFilled', { filled, total: columns.length });
      },
      /** @param {{ count: number }} col */
      colClass(col) {
        return col.count === 0 ? 'dashboard-sipoc__col--gap' : '';
      },
      /** @param {{ more: number }} col */
      moreText(col) {
        return col.more > 0 ? this.t('tileMore', { n: col.more }) : '';
      },
    };
  },
};
