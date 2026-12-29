// erzeugt von tools/build/build.mjs — nicht von Hand ändern
/** @typedef {import('../../../widgets/widget-props.types.js').WidgetProps} WidgetProps */
/** @type {NonNullable<typeof import('./viewmodel.js').default['__view']>} */ const vm = /** @type {any} */ (null);
/** @type {NonNullable<typeof import('./viewmodel.js').default['__asyncTasks']>} */ const tasks = /** @type {any} */ (null);
/** @type {WidgetProps['scatter-chart']['config']} */ export const b0 = vm.computed.burndownChart(); // resources/view.html:561 x-widget-config
/** @type {WidgetProps['scatter-chart']['legacyEditKey']} */ export const b1 = vm.legacyEditKey; // resources/view.html:561 x-widget-legacy-edit-key
/** @type {import('../../../core/async-task.js').AsyncTaskDef} */ export const b2 = tasks.importProcessSteps; // resources/view.html:215 x-async-task
