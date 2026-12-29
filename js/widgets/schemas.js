/**
 * D.Mike — Widget-Schemas (schemas.js)
 *
 * Die Schemas aller Widgets, ohne ihre Einhänger: lädt ohne DOM und Alpine,
 * damit reine Prüfungen (Vorschau-Konfigurationen gegen das Schema) in node
 * laufen. `registry.js` setzt daraus mit den Einhängern WIDGETS zusammen.
 */
import columnPicker from './column-picker/schema.js';
import datasetPicker from './dataset-picker/schema.js';
import histogramChart from './histogram-chart/schema.js';
import controlChart from './control-chart/schema.js';
import probabilityPlotChart from './probability-plot-chart/schema.js';
import scatterChart from './scatter-chart/schema.js';
import barChart from './bar-chart/schema.js';
import mosaicChart from './mosaic-chart/schema.js';
import runChart from './run-chart/schema.js';
import intervalStackChart from './interval-stack-chart/schema.js';
import paretoChart from './pareto-chart/schema.js';
import boxplotChart from './boxplot-chart/schema.js';
import dotPlotChart from './dot-plot-chart/schema.js';
import individualValuePlotChart from './individual-value-plot-chart/schema.js';
import heatmapChart from './heatmap-chart/schema.js';
import multiVariChart from './multi-vari-chart/schema.js';
import gageRunChart from './gage-run-chart/schema.js';
import trendChart from './trend-chart/schema.js';
import ganttChart from './gantt-chart/schema.js';
import cumulativeCostChart from './cumulative-cost-chart/schema.js';
import pieChart from './pie-chart/schema.js';
import contourChart from './contour-chart/schema.js';
import nodeDiagram from './node-diagram/schema.js';
import nodeLinks from './node-links/schema.js';
import datagrid from './datagrid/schema.js';
import statsTable from './stats-table/schema.js';
import richText from './rich-text/schema.js';
import colorLegend from './color-legend/schema.js';
import algoLabLink from './algo-lab-link/schema.js';

export const WIDGET_SCHEMAS = Object.freeze({
  'column-picker': columnPicker,
  'rich-text': richText,
  'dataset-picker': datasetPicker,
  'stats-table': statsTable,
  datagrid: datagrid,
  'histogram-chart': histogramChart,
  'control-chart': controlChart,
  'probability-plot-chart': probabilityPlotChart,
  'scatter-chart': scatterChart,
  'bar-chart': barChart,
  'mosaic-chart': mosaicChart,
  'run-chart': runChart,
  'interval-stack-chart': intervalStackChart,
  'pareto-chart': paretoChart,
  'boxplot-chart': boxplotChart,
  'dot-plot-chart': dotPlotChart,
  'individual-value-plot-chart': individualValuePlotChart,
  'heatmap-chart': heatmapChart,
  'contour-chart': contourChart,
  'color-legend': colorLegend,
  'multi-vari-chart': multiVariChart,
  'gage-run-chart': gageRunChart,
  'algo-lab-link': algoLabLink,
  'trend-chart': trendChart,
  'gantt-chart': ganttChart,
  'cumulative-cost-chart': cumulativeCostChart,
  'pie-chart': pieChart,
  'node-diagram': nodeDiagram,
  'node-links': nodeLinks,
});
