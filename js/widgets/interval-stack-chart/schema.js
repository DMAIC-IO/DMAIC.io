/** Interval-stack chart (type `interval-stack`): confidence intervals per row, reference line, optional band and point marks. */
import { text, number, boolean, list, object } from '../../core/model.js';
import { chartWidget } from '../chart-parts.js';

const opt = { optional: true };

/** One interval of a row; `mark` is an optional point estimate drawn on it. */
const SEGMENT = object({
  lo: number(), hi: number(), hit: boolean(opt), kind: text(opt), mark: number(opt),
});

export default chartWidget({
  name: 'interval-stack-chart',
  type: 'interval-stack',
  keys: {
    xDomain: list(number(), opt),
    rows: list(object({ label: text(opt), segments: list(SEGMENT, opt) }), opt),
    reference: object({ value: number(), label: text(opt) }, { ...opt, nullable: true }),
    band: object({ lo: number({ nullable: true }), hi: number({ nullable: true }) }, { ...opt, nullable: true }),
    legend: list(object({ kind: text(), label: text() }), opt),
    capacity: number(opt),
  },
});
