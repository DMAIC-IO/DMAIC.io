/**
 * D.Mike — Survey builder: viewmodel (viewmodel/viewmodel.js)
 *
 * A questionnaire is drafted (sections, questions, options, conditions),
 * sent to recipients as self-contained HTML files, and the returned answer
 * files are read in and evaluated. Data and commands live in the model
 * (domain/model.js), the api surface comes from its schema. The interface
 * is put together from view parts, one per area of the draft.
 *
 * The runs (`asyncTasks`) build the questionnaire, recipient and report
 * files and do the hand-overs to other modules; what they share is in
 * tasks.js, which also says how the hand-overs work.
 */
import { userError } from '../../../core/user-error.js';
import { createModule } from '../../../core/template-module.js';
import { setFields, cloneJSON, idOf, list, text } from '../../../core/model.js';
import { uid } from '../../../core/uid.js';
import descriptor from '../module.js';
import { SurveyModel } from '../domain/model.js';
import { UiState } from './state.js';
import { sectionGesture, questionGesture, itemGesture } from '../interaction/reorder.js';
import { asyncTask } from '../../../core/async-task.js';
import { worksheetWrite, commitWorksheetWrite, completeStack, WriteError } from '../../../core/worksheet-write.js';
import { requireKnownId } from '../../../core/api/api-argcheck.js';
import { findQuestion } from '../domain/conditions.js';
import { legacyResponses } from '../domain/answers.js';
import { worksheetColumnsFor, worksheetStrings } from '../domain/handover/worksheet.js';
import { vocStack, openTexts } from '../domain/handover/voc.js';
import { planKanoNodes } from '../domain/handover/kano-nodes.js';
import { kanoOwnEntries, kanoLegacyEntries, kanoStack } from '../domain/handover/kano.js';
import {
  KANO_FIELDS, HTML_TYPE, plain, buildFile, buildAllFiles, failure, readTrees, send, resultOf, kanoQuestionIds, snapshot, titleOf,
} from './tasks.js';
import { reportDocument, reportFileName } from './report.js';
import { outlineView } from './outline.js';
import { reorderView } from './reorder.js';
import { propertiesView } from './properties.js';
import { conditionsView } from './conditions.js';
import { questionnaireView } from './questionnaire.js';
import { recipientsView } from './recipients.js';
import { stakeholdersView } from './stakeholders.js';
import { treeNodesView } from './tree-nodes.js';
import { responsesView } from './responses.js';
import { resultsView } from './results.js';
import { chartsView } from './charts.js';
import { handoverView } from './handover.js';
import { ratingNeedTasks, ratingNeedsView } from './rating-needs.js';
import { tableExportsView } from './table-exports.js';

export default createModule({
  descriptor,
  Model: SurveyModel,
  history: true,
  State: UiState,
  gestures: [sectionGesture, questionGesture, itemGesture],
  config: {
    actions: [
      // Shows the results tab and opens the file picker (responses.js).
      { icon: 'action.upload', title: 'importAnswers', apiAction: 'importResponse', onClick: (/** @type {any} */ d) => d.importAnswers() },
    ],
  },
  asyncTasks: {
    buildSurveyFile: asyncTask({
      /**
       * A cancelled run leaves version and export mark as they were.
       * @param {object} _args @param {{ signal: AbortSignal }} ctl
       * @returns {Promise<{ fileName: string, mimeType: string, content: string }>}
       */
      async run(_args, { signal }) {
        const model = /** @type {any} */ (this.model);
        const survey = plain(model.survey);
        survey.version = model.nextExportVersion;
        const file = await buildFile(survey, null, this.t('surveyFileFailed'));
        signal.throwIfAborted();
        model.markExported();
        return file;
      },
    }),
    buildRecipientFile: asyncTask({
      params: { recipientId: idOf('recipients') },
      /**
       * A recipient deleted while the texts load, or a cancelled run, leaves
       * everything as it was.
       * @param {{ recipientId: string }} args @param {{ signal: AbortSignal }} ctl
       * @returns {Promise<{ fileName: string, mimeType: string, content: string }>}
       */
      async run({ recipientId }, { signal }) {
        const model = /** @type {any} */ (this.model);
        const survey = plain(model.survey);
        const recipient = plain(model.recipients.find((/** @type {any} */ r) => r.id === recipientId));
        survey.version = model.nextExportVersion;
        const failed = this.t('recipientFileFailed');
        const file = await buildFile(survey, recipient, failed);
        signal.throwIfAborted();
        if (!model.recipients.some((/** @type {any} */ r) => r.id === recipientId)) throw userError(failed);
        model.markExported();
        model.markSent({ recipientId });
        return file;
      },
    }),
    buildAllRecipientFiles: asyncTask({
      /** @returns {string|null} why there is nothing to build */
      blocked() { return this.model.recipients.length > 0 ? null : this.t('exportAllNoRecipients'); },
      /**
       * The files of all recipients there are at the start. One deleted
       * meanwhile keeps its file but is not marked; a cancelled run leaves
       * everything as it was.
       * @param {object} _args @param {{ signal: AbortSignal }} ctl
       * @returns {Promise<{ fileName: string, files: Array<{ recipientId: string, fileName: string, mimeType: string, content: string }> }>}
       */
      async run(_args, { signal }) {
        const model = /** @type {any} */ (this.model);
        const survey = plain(model.survey);
        survey.version = model.nextExportVersion;
        const out = await buildAllFiles(survey, plain(model.recipients), this.t('allFilesFailed'));
        signal.throwIfAborted();
        model.markExported();
        model.markAllSent({});
        return out;
      },
    }),
    buildReport: asyncTask({
      readOnly: true,
      /**
       * The report under the active filter and grouping; nothing is downloaded.
       * @returns {Promise<{ fileName: string, mimeType: string, content: string }>}
       */
      async run() {
        return { fileName: `${reportFileName(this)}.html`, mimeType: HTML_TYPE, content: reportDocument(this) };
      },
    }),
    toWorksheet: asyncTask({
      /**
       * All responses into a new worksheet in this phase, one row per response.
       * @param {object} _args @param {{ signal: AbortSignal }} ctl
       * @returns {Promise<{ instanceId: string }>}
       */
      async run(_args, { signal }) {
        const services = this._ui.services;
        const data = snapshot(this.model);
        const failed = this.t('handoverFailed');
        const strings = worksheetStrings((k) => this.t(k));
        let plan;
        try {
          let write = worksheetWrite().newWorksheet({ name: titleOf(data, (k) => this.t(k)), fitRows: true });
          for (const c of worksheetColumnsFor(data, strings)) write = write.column({ name: c.name, type: c.type, values: c.values, role: c.role });
          plan = write.build();
        } catch (err) {
          throw failure(failed, 'toWorksheet', err, { signal, notify: services.notify });
        }
        // The name the sheet gets in the project, as the commit settles it.
        const rename = /** @type {any} */ (completeStack(services, plan).find((/** @type {any} */ a) => a.method === 'renameSheet'));
        const created = this.t('worksheetCreated', { name: rename?.args?.[0]?.name ?? titleOf(data, (k) => this.t(k)) });
        let res;
        try {
          res = await commitWorksheetWrite(services, plan);
        } catch (err) {
          // commitWorksheetWrite has put a failed stack into the console itself.
          throw failure(failed, 'toWorksheet', err, { signal, notify: services.notify, warned: err instanceof WriteError });
        }
        services.notify(created, 'success');
        return { instanceId: res.instanceId };
      },
    }),
    takeToVocTree: asyncTask({
      params: { keys: list(text()) },
      /**
       * Free texts and „Sonstiges“ texts as voices into the project's first VoC
       * tree, or into a new one. An answer taken before is added again.
       * @param {{ keys: string[] }} args @param {{ signal: AbortSignal }} ctl
       * @returns {Promise<{ taken: number, instanceId: string|null }>}
       * @throws {Error} if `keys` is empty or a key names no non-empty answer
       */
      async run({ keys }, { signal }) {
        const services = this._ui.services;
        const instanceId = this._ui.instanceId;
        const data = snapshot(this.model);
        const texts = openTexts(data);
        if (keys.length === 0) throw new Error('invalid keys []; allowed: at least one answer key');
        keys.forEach((k, i) => requireKnownId(`keys[${i}]`, k, [...texts.keys()]));
        const treeId = services.instances.list({ modules: ['voc-ctx-tree'] })[0]?.instanceId ?? null;
        const stack = vocStack({
          treeId,
          entries: keys.map((k) => /** @type {{ text: string, name: string }} */ (texts.get(k))),
          sourceLabel: this.t('vocSource', { title: titleOf(data, (k) => this.t(k)) }),
          anonymous: data.survey.anonymous,
          surveyInstanceId: instanceId,
          keys,
        });
        const taken = this.t('vocTaken', { count: keys.length });
        const res = await send(services, stack, 'takeToVocTree', this.t('handoverFailed'), signal);
        services.notify(taken, 'success');
        return { taken: keys.length, instanceId: treeId ?? resultOf(res, 'tree')?.instanceId ?? null };
      },
    }),
    ...ratingNeedTasks,
    handOverToKano: asyncTask({
      params: { questionId: text() },
      /**
       * A Kano question with all responses, filter aside, to its chosen Kano
       * instance or to a new one in this phase. Only what came from this
       * question is replaced. Rows from the VoC tree keep their node
       * (domain/handover/kano-nodes.js). Order: Kano is read, then the trees if
       * there are such rows, then the write stack.
       * @param {{ questionId: string }} args @param {{ signal: AbortSignal }} ctl
       * @returns {Promise<{ instanceId: string|null }>}
       * @throws {Error} if the question is no Kano question
       */
      async run({ questionId }, { signal }) {
        const services = this._ui.services;
        const instanceId = this._ui.instanceId;
        const data = snapshot(this.model);
        const ownKano = kanoQuestionIds(data.survey);
        requireKnownId('questionId', questionId, ownKano);
        const question = findQuestion(data.survey, questionId);
        const responses = legacyResponses(data);
        const labels = responses.map((_r, i) => this.t('respondentLabel', { n: i + 1 }));
        const failed = this.t('handoverFailed');
        const done = this.t('kanoHandedOver');
        const reportUnlinked = (/** @type {number} */ n) => this.t('kanoUnlinked', { n });
        const markers = (data.transfers.vocTree.nodes ?? []).filter((/** @type {any} */ m) => m.questionId === questionId);
        const notifyFail = { signal, notify: services.notify };

        const surveys = services.instances.list({ modules: ['survey-builder'] });
        const phase = surveys.find((/** @type {any} */ i) => i.instanceId === instanceId)?.phase;
        if (!phase) throw failure(failed, 'handOverToKano', new Error('the survey is in no phase'), notifyFail);
        const remembered = data.transfers.kano[questionId];
        const target = remembered?.instanceId ?? null;
        const kanoId = target && services.instances.list({ modules: ['kano'] }).some((/** @type {any} */ i) => i.instanceId === target)
          ? target : null;

        let kanoRead = null;
        let own = { itemIds: /** @type {string[]} */ ([]), respondentIds: /** @type {string[]} */ ([]) };
        if (kanoId) {
          const read = await send(services, [{
            op: 'instance.call', module: 'kano', instance: kanoId, method: 'read', args: [{ fields: KANO_FIELDS }],
          }], 'handOverToKano', failed, signal);
          const value = read.results?.[0]?.result?.value;
          if (!value || !Array.isArray(value.items) || !Array.isArray(value.respondents)) {
            throw failure(failed, 'handOverToKano', new Error('kano read gave no items or respondents'), notifyFail);
          }
          kanoRead = value;
          const refs = remembered?.byInstance[kanoId];
          // Content matching only for a transfer made before markers existed (`legacy`, set by the
          // migration) into its own target. A marker with both arrays empty (nothing of it left) is
          // no marker: without the mark it owns nothing, so no foreign entry is ever matched.
          const hasMarker = Boolean(refs && (refs.itemIds.length || refs.respondentIds.length));
          try {
            own = hasMarker || !(remembered?.legacy && remembered.instanceId === kanoId)
              ? kanoOwnEntries(value, refs)
              : kanoLegacyEntries(value, {
                question, responses, recipients: data.recipients, anonymous: data.survey.anonymous,
                respondentLabel: (n) => labels[n - 1] ?? '',
              });
          } catch (err) {
            throw failure(failed, 'handOverToKano', err, notifyFail);
          }
        }
        const trees = markers.length > 0 ? await readTrees(services, 'handOverToKano', failed, signal) : [];
        let stack;
        let nodes;
        try {
          nodes = planKanoNodes({ question, markers, trees, kanoRead, ownItemIds: own.itemIds });
          stack = kanoStack({
            kanoId, phase, kanoRead, question, responses, recipients: data.recipients, anonymous: data.survey.anonymous,
            respondentLabel: (n) => labels[n - 1] ?? '', surveyInstanceId: instanceId, own, nodes,
          });
        } catch (err) {
          throw failure(failed, 'handOverToKano', err, notifyFail);
        }
        const res = await send(services, stack, 'handOverToKano', failed, signal);
        if (nodes.unlinked > 0) services.notify(`${done} ${reportUnlinked(nodes.unlinked)}`, 'warning');
        else services.notify(done, 'success');
        return { instanceId: kanoId ?? resultOf(res, 'kano')?.instanceId ?? null };
      },
    }),
  },

  exports: {
    fileName() { return reportFileName(this); },
    document() { return reportDocument(this); },
  },

  /**
   * An empty survey with an id of its own (answer files name it).
   * @returns {SurveyModel}
   */
  createDefault() {
    const m = new SurveyModel();
    setFields(m, { survey: { ...cloneJSON(m.survey), id: uid() } });
    return m;
  },

  /**
   * A loaded example gets a fresh survey id, so answers to an earlier copy
   * are told apart.
   * @param {object} data module state of the example
   * @returns {object} copy with a new `survey.id`
   */
  beforeLoadExample(data) {
    const copy = JSON.parse(JSON.stringify(data));
    if (copy.survey && typeof copy.survey === 'object') copy.survey.id = uid();
    return copy;
  },

  view: [outlineView, reorderView, propertiesView, conditionsView, questionnaireView, recipientsView, stakeholdersView, treeNodesView, responsesView, resultsView, chartsView, handoverView, ratingNeedsView, tableExportsView],
});
