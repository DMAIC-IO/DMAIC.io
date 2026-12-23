/**
 * D.Mike — Widget-Registry (registry.js)
 *
 * Alle Widgets mit Schema und Einhänger; `app.js` reicht sie an
 * `x-widget` und `x-field`. Ein neues Widget: Ordner `js/widgets/<name>/`
 * mit `schema.js` und `mount.js`, das Schema in `schemas.js`, den Einhänger
 * hier eintragen.
 */
import { WIDGET_SCHEMAS } from './schemas.js';
import { mount as mountColumnPicker } from './column-picker/mount.js';
import { mount as mountDatasetPicker } from './dataset-picker/mount.js';
import { mount as mountHistogramChart } from './histogram-chart/mount.js';
import { mount as mountControlChart } from './control-chart/mount.js';
import { mount as mountProbabilityPlotChart } from './probability-plot-chart/mount.js';
import { mount as mountScatterChart } from './scatter-chart/mount.js';
import { mount as mountBarChart } from './bar-chart/mount.js';
import { mount as mountMosaicChart } from './mosaic-chart/mount.js';
import { mount as mountRunChart } from './run-chart/mount.js';
import { mount as mountIntervalStackChart } from './interval-stack-chart/mount.js';
import { mount as mountParetoChart } from './pareto-chart/mount.js';
import { mount as mountBoxplotChart } from './boxplot-chart/mount.js';
import { mount as mountDotPlotChart } from './dot-plot-chart/mount.js';
import { mount as mountIndividualValuePlotChart } from './individual-value-plot-chart/mount.js';
import { mount as mountHeatmapChart } from './heatmap-chart/mount.js';
import { mount as mountMultiVariChart } from './multi-vari-chart/mount.js';
import { mount as mountGageRunChart } from './gage-run-chart/mount.js';
import { mount as mountTrendChart } from './trend-chart/mount.js';
import { mount as mountGanttChart } from './gantt-chart/mount.js';
import { mount as mountCumulativeCostChart } from './cumulative-cost-chart/mount.js';
import { mount as mountPieChart } from './pie-chart/mount.js';
import { mount as mountContourChart } from './contour-chart/mount.js';
import { mount as mountNodeDiagram } from './node-diagram/mount.js';
import { mount as mountNodeLinks } from './node-links/mount.js';
import { mount as mountDatagrid } from './datagrid/mount.js';
import { mount as mountStatsTable } from './stats-table/mount.js';
import { mount as mountRichText } from './rich-text/mount.js';
import { mount as mountColorLegend } from './color-legend/mount.js';
import { mount as mountAlgoLabLink } from './algo-lab-link/mount.js';

export const WIDGETS = Object.freeze({
  'column-picker': { schema: WIDGET_SCHEMAS['column-picker'], mount: mountColumnPicker },
  'rich-text': { schema: WIDGET_SCHEMAS['rich-text'], mount: mountRichText },
  'dataset-picker': { schema: WIDGET_SCHEMAS['dataset-picker'], mount: mountDatasetPicker },
  'stats-table': { schema: WIDGET_SCHEMAS['stats-table'], mount: mountStatsTable },
  datagrid: { schema: WIDGET_SCHEMAS['datagrid'], mount: mountDatagrid },
  'histogram-chart': { schema: WIDGET_SCHEMAS['histogram-chart'], mount: mountHistogramChart },
  'control-chart': { schema: WIDGET_SCHEMAS['control-chart'], mount: mountControlChart },
  'probability-plot-chart': { schema: WIDGET_SCHEMAS['probability-plot-chart'], mount: mountProbabilityPlotChart },
  'scatter-chart': { schema: WIDGET_SCHEMAS['scatter-chart'], mount: mountScatterChart },
  'bar-chart': { schema: WIDGET_SCHEMAS['bar-chart'], mount: mountBarChart },
  'mosaic-chart': { schema: WIDGET_SCHEMAS['mosaic-chart'], mount: mountMosaicChart },
  'run-chart': { schema: WIDGET_SCHEMAS['run-chart'], mount: mountRunChart },
  'interval-stack-chart': { schema: WIDGET_SCHEMAS['interval-stack-chart'], mount: mountIntervalStackChart },
  'pareto-chart': { schema: WIDGET_SCHEMAS['pareto-chart'], mount: mountParetoChart },
  'boxplot-chart': { schema: WIDGET_SCHEMAS['boxplot-chart'], mount: mountBoxplotChart },
  'dot-plot-chart': { schema: WIDGET_SCHEMAS['dot-plot-chart'], mount: mountDotPlotChart },
  'individual-value-plot-chart': { schema: WIDGET_SCHEMAS['individual-value-plot-chart'], mount: mountIndividualValuePlotChart },
  'heatmap-chart': { schema: WIDGET_SCHEMAS['heatmap-chart'], mount: mountHeatmapChart },
  'contour-chart': { schema: WIDGET_SCHEMAS['contour-chart'], mount: mountContourChart },
  'color-legend': { schema: WIDGET_SCHEMAS['color-legend'], mount: mountColorLegend },
  'multi-vari-chart': { schema: WIDGET_SCHEMAS['multi-vari-chart'], mount: mountMultiVariChart },
  'gage-run-chart': { schema: WIDGET_SCHEMAS['gage-run-chart'], mount: mountGageRunChart },
  'algo-lab-link': { schema: WIDGET_SCHEMAS['algo-lab-link'], mount: mountAlgoLabLink },
  'trend-chart': { schema: WIDGET_SCHEMAS['trend-chart'], mount: mountTrendChart },
  'gantt-chart': { schema: WIDGET_SCHEMAS['gantt-chart'], mount: mountGanttChart },
  'cumulative-cost-chart': { schema: WIDGET_SCHEMAS['cumulative-cost-chart'], mount: mountCumulativeCostChart },
  'pie-chart': { schema: WIDGET_SCHEMAS['pie-chart'], mount: mountPieChart },
  'node-diagram': { schema: WIDGET_SCHEMAS['node-diagram'], mount: mountNodeDiagram },
  'node-links': { schema: WIDGET_SCHEMAS['node-links'], mount: mountNodeLinks },
});
