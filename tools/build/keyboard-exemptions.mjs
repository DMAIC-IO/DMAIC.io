/**
 * Elements that react to a click and stay without keyboard handling of their
 * own, because the same thing can be done by keyboard elsewhere. `element` is
 * written as keyboard-controls.mjs reports it. An entry without a finding fails.
 * @type {Array<{ file: string, element: string, reason: string }>}
 */
export const KEYBOARD_EXEMPTIONS = [
  { file: 'modules/activity-flowchart/resources/view.html', element: 'div.af__canvas', reason: 'closes open overlays; Escape does the same' },
  { file: 'modules/activity-flowchart/resources/view.html', element: 'div.af__insert-menu', reason: 'closes the menu after a click on one of its buttons' },
  { file: 'modules/dmaic-calendar/resources/view.html', element: 'div.dayClass(cell)', reason: 'double click on a day opens the new-event dialog of the toolbar button, with the date filled in' },
  { file: 'modules/dmaic-calendar/resources/view.html', element: 'div.module-calendar__week-slot', reason: 'double click on a slot opens the new-event dialog of the toolbar button, with date and time filled in' },
  { file: 'modules/process-map/resources/view.html', element: 'div.pmap__flow', reason: 'only notes which button was clicked' },
  { file: 'modules/rest-api/resources/view.html', element: 'div.itemClass(ep)', reason: 'selects the endpoint; focusing its name field does the same' },
  { file: 'modules/triz-contradiction-matrix/resources/view.html', element: 'td.triz-cm__mx-cell', reason: 'picks the two parameters of the select fields above' },
  { file: 'modules/triz-function-analysis/resources/view.html', element: 'article.tfa__fn', reason: 'highlights the function; tabbing into one of its fields does the same' },
  { file: 'modules/triz-function-analysis/resources/view.html', element: 'div.tfa__node', reason: 'highlights the component, as its focus ring does; Enter and Space belong to the move gesture' },
  { file: 'modules/worksheet/resources/view.html', element: 'div.sheet-tabs', reason: 'double click renames a sheet; the context menu of the tab has the same entry' },
  { file: 'modules/worksheet/resources/view.html', element: 'div.formula-editor', reason: 'closes an open function menu; its button does the same' },
  { file: 'ui/dialog/dialog.html', element: 'div.dialog', reason: 'backdrop; Escape and the close button do the same' },
];
