/**
 * D.Mike — Survey builder: helpers of the runs (viewmodel/tasks.js)
 *
 * The runs themselves are declared in viewmodel.js (`asyncTasks`).
 *
 * `buildSurveyFile` builds the general questionnaire file (no recipient) in
 * the language of the questionnaire. The file carries the version the export
 * settles on; the model is marked as exported only once the file is built,
 * so a failure does not raise the version. Questionnaire, version and the
 * error text are read before the texts load.
 *
 * `buildRecipientFile` builds the file of one recipient the same way, with
 * the recipient's id in it and their name in the file name; once it is
 * built, the export is marked and the recipient is marked as sent with the
 * version it settled on.
 *
 * `buildAllRecipientFiles` builds the files of all recipients at once, with
 * numbered names where two would be the same; the interface packs them into
 * one ZIP.
 *
 * The hand-overs `toWorksheet`, `takeToVocTree` and `handOverToKano` send
 * one stack each through `instances.interact`: all or nothing. Kano is read
 * with a stack of its own, which leaves the view alone. A write stack may
 * switch the view and tear this viewmodel down, which cancels the run; it goes on regardless. So everything a run
 * needs is read into locals before its first `await` — the model as plain
 * copies, the services, the own instance id, the texts — and nothing but the
 * stack writes afterwards: the marks the survey keeps (`setKanoTransfer`,
 * `setKanoTarget`, `markVocTaken`) are steps of the stack. A failure ends the run with the
 * module's own text; the cause goes to the console.
 */
import { userError } from '../../../core/user-error.js';
import { rejectedText } from '../../../core/async-task.js';
import { downloadBlob } from '../../../core/export-utils.js';
import { uniqueFileNames } from '../../../core/zip-write.js';
import { buildSurveyHtml, surveyFileName, runnerStringsOf } from '../io/questionnaire.js';
import { documentOrder } from '../domain/conditions.js';
import { loadTexts } from './texts.js';

/** What the hand-over reads from Kano. */
export const KANO_FIELDS = ['items', 'respondents', 'options', 'source'];

/** @param {any} v @returns {any} a plain deep copy */
export const plain = (v) => JSON.parse(JSON.stringify(v));

/** The type of the questionnaire, recipient and report files. */
export const HTML_TYPE = 'text/html;charset=utf-8';

/**
 * The questionnaire file in the language of the questionnaire, with the
 * version the export settles on.
 * @param {any} survey plain copy, `version` already settled
 * @param {any} recipient plain copy of the recipient, or null for the general file
 * @param {string} failed the error text if the build fails
 * @returns {Promise<{ fileName: string, mimeType: string, content: string }>}
 * @throws {Error} with `failed` as message and the cause attached
 */
export async function buildFile(survey, recipient, failed) {
  try {
    const strings = runnerStringsOf(await loadTexts(survey.lang));
    return {
      fileName: surveyFileName(survey, strings, recipient),
      mimeType: HTML_TYPE,
      content: buildSurveyHtml(survey, strings, { recipientId: recipient ? recipient.id : null }),
    };
  } catch (err) {
    throw userError(failed, { cause: err });
  }
}

/**
 * The files of all recipients, and the name of the archive that holds them.
 * @param {any} survey plain copy, `version` already settled
 * @param {any[]} recipients plain copies
 * @param {string} failed the error text if the build fails
 * @returns {Promise<{ fileName: string, files: Array<{ recipientId: string, fileName: string, mimeType: string, content: string }> }>}
 * @throws {Error} with `failed` as message and the cause attached
 */
export async function buildAllFiles(survey, recipients, failed) {
  try {
    const strings = runnerStringsOf(await loadTexts(survey.lang));
    const names = uniqueFileNames(recipients.map((r) => surveyFileName(survey, strings, r)));
    return {
      fileName: surveyFileName(survey, strings, null).replace(/\.html$/, '.zip'),
      files: recipients.map((r, i) => ({
        recipientId: r.id,
        fileName: names[i],
        mimeType: HTML_TYPE,
        content: buildSurveyHtml(survey, strings, { recipientId: r.id }),
      })),
    };
  } catch (err) {
    throw userError(failed, { cause: err });
  }
}

/**
 * Starts a run from the interface; a run that cannot start is reported.
 * @param {any} vm the component @param {any} ctx module context
 * @param {string} name the run @param {object} args its arguments
 * @returns {Promise<import('../../../core/async-task.js').TaskOutcome>}
 */
export async function startTask(vm, ctx, name, args) {
  const out = await vm._asyncTaskHost.start(name, args);
  if (out.status === 'rejected') ctx.notify(rejectedText(ctx.i18n, out), 'error');
  return out;
}

/**
 * Starts a run that builds a file and downloads it; a run that cannot
 * start is reported.
 * @param {any} vm the component @param {any} ctx module context
 * @param {string} name the run @param {object} args its arguments
 * @returns {Promise<void>}
 */
export async function downloadBuiltFile(vm, ctx, name, args) {
  const out = await startTask(vm, ctx, name, args);
  if (out.status !== 'done') return;
  downloadBlob(new Blob([out.value.content], { type: out.value.mimeType }), out.value.fileName);
}

/**
 * The error a hand-over ends with: the module's own text; the cause goes to
 * the console. A run whose view was torn down meanwhile is no longer
 * reported by its host, so it reports itself.
 * @param {string} message translated text @param {string} where name of the run
 * @param {unknown} cause @param {{ signal: AbortSignal, notify: Function, warned?: boolean }} run
 *   `warned`: the cause is in the console already
 * @returns {Error}
 */
export function failure(message, where, cause, { signal, notify, warned = false }) {
  if (!warned) console.warn(`[survey-builder] ${where} failed`, cause);
  if (signal.aborted) notify(message, 'error');
  return userError(message, { cause });
}

/**
 * Sends a stack; a stack that is not written ends the run.
 * @param {any} services @param {any[]} stack @param {string} where @param {string} failed
 * @param {AbortSignal} signal
 * @param {string} [notSaved] error text if the stack ran and only saving the project failed
 * @returns {Promise<any>} the answer of a written stack
 */
export async function send(services, stack, where, failed, signal, notSaved = failed) {
  let res;
  try {
    res = await services.instances.interact(stack);
  } catch (err) {
    throw failure(failed, where, err, { signal, notify: services.notify });
  }
  if (res?.ok !== true) throw failure(res?.error === 'flush_failed' ? notSaved : failed, where, res, { signal, notify: services.notify });
  return res;
}

/**
 * The VoC trees of the project with their voices, read in one stack.
 * @param {any} services @param {string} where name of the run @param {string} failed error text @param {AbortSignal} signal
 * @returns {Promise<Array<{ instanceId: string, vocs: any[] }>>}
 * @throws {Error} if a tree cannot be read
 */
export async function readTrees(services, where, failed, signal) {
  const ids = services.instances.list({ modules: ['voc-ctx-tree'] }).map((/** @type {any} */ i) => i.instanceId);
  if (ids.length === 0) return [];
  const read = await send(services, ids.map((/** @type {string} */ instance) => (
    { op: 'instance.call', module: 'voc-ctx-tree', instance, method: 'read', args: [{ fields: ['vocs'] }] })), where, failed, signal);
  return ids.map((/** @type {string} */ instanceId, /** @type {number} */ i) => {
    const vocs = read.results?.[i]?.result?.value?.vocs;
    if (!Array.isArray(vocs)) throw failure(failed, where, new Error('the tree read gave no vocs'), { signal, notify: services.notify });
    return { instanceId, vocs };
  });
}

/**
 * @param {any} res answer of a stack @param {string} id id of a step
 * @returns {any} the result of that step
 */
export const resultOf = (res, id) => (res.results ?? []).find((/** @type {any} */ r) => r.id === id)?.result;

/** @param {any} survey @returns {string[]} ids of its Kano questions */
export const kanoQuestionIds = (survey) => (survey && Array.isArray(survey.sections)
  ? documentOrder(survey).filter((e) => e.question.type === 'kano').map((e) => e.question.id) : []);

/**
 * The data of the model as plain copies.
 * @param {any} model
 * @returns {{ survey: any, responses: any[], recipients: any[], transfers: any }}
 */
export const snapshot = (model) => ({
  survey: plain(model.survey), responses: plain(model.responses), recipients: plain(model.recipients), transfers: plain(model.transfers),
});

/** @param {any} data @param {(key: string) => string} t @returns {string} the title, or the placeholder */
export const titleOf = (data, t) => data.survey.title.trim() || t('report.untitled');
