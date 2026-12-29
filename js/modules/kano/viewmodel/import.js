/**
 * D.Mike — Kano: view part "import" (viewmodel/import.js)
 *
 * Reads a survey file in the browser and opens a dialog with a proposal:
 * which column holds which question of which feature, which column names the
 * respondent, which level an answer text stands for. Every change shows at
 * once what would be taken over and what not. Confirmed, the command
 * `importAnswers` writes it in one history step. The table of the file stays
 * in this closure, the UI state holds only what the dialog shows.
 */
import { commandErrorText } from '../../../core/command-directives.js';
import { readOnlyReason } from '../../../core/write-guard.js';
import { planImport } from '../domain/import/plan.js';
import { answerTexts, proposeFeatures, proposeRespondent, QUESTIONS } from '../domain/import/proposal.js';
import { ANSWER_FILE_ACCEPT, readAnswerFile } from '../io/answer-file.js';

/**
 * @typedef {import('../domain/import/wording.js').Question} Question
 * @typedef {import('../domain/import/proposal.js').Table} Table
 * @typedef {import('../domain/import/proposal.js').Feature} Feature
 * @typedef {import('../domain/import/proposal.js').AnswerText} AnswerText
 * @typedef {import('../domain/import/plan.js').ImportPlan} ImportPlan
 * @typedef {import('../domain/import/plan.js').Existing} Existing
 * @typedef {import('../domain/import/plan.js').Problem} Problem
 * @typedef {Feature & { key: string }} FeatureRow
 */

/** What can happen to respondents who are there already. @type {ReadonlyArray<Existing>} */
const EXISTING = Object.freeze(['skip', 'replace', 'add']);
/** @type {Readonly<Record<Existing, string>>} */
const EXISTING_LABELS = Object.freeze({ skip: 'importSkip', replace: 'importReplace', add: 'importAdd' });
/** @type {Readonly<Record<Problem, string>>} */
const PROBLEM_TEXTS = Object.freeze({
  incomplete: 'importIncomplete', unnamed: 'importUnnamed', sameName: 'importSameName', columnTwice: 'importColumnTwice',
});
/** @type {Readonly<Record<Question, string>>} */
const QUESTION_LABELS = Object.freeze({ f: 'importPresent', d: 'importAbsent', w: 'colImportance' });
const LEVELS = Object.freeze([1, 2, 3, 4, 5]);
/** So many texts are named in one line; the rest is counted. */
const NAMED = 8;

/** The value of a select as a number, `null` for the empty choice. @param {Event} event @returns {number|null} */
function chosen(event) {
  const { value } = /** @type {HTMLSelectElement} */ (event.target);
  return value === '' ? null : Number(value);
}

/** @type {import('./state.types.js').KanoViewFn} */
export const importView = (ctx) => {
  /** The sheets of the file. @type {Table[]} */
  let tables = [];
  /** @type {ImportPlan|null} */
  let plan = null;
  /** Levels the user chose, by text; they survive a change of the columns. @type {Map<string, number|null>} */
  let ownLevels = new Map();
  /** Counts the files: an older one that is read slowly does not open its dialog. */
  let reads = 0;
  let keys = 0;
  let open = false;

  const newKey = () => { keys += 1; return `f${keys}`; };

  return {
    destroy() { reads += 1; },

    /** Kinds of file on offer. */
    get importAccept() { return ANSWER_FILE_ACCEPT; },
    /** Why nothing can be imported, else `null`. @returns {string|null} */
    get importBlocked() { return readOnlyReason(this.model); },
    /** @returns {ReadonlyArray<Question>} */
    get importQuestions() { return QUESTIONS; },
    /** @returns {ReadonlyArray<number>} */
    get importLevels() { return LEVELS; },
    /** @returns {ReadonlyArray<Existing>} */
    get importModes() { return EXISTING; },
    /** Name of the radio group, one per instance. */
    get importModeGroup() { return `${ctx.instanceId}-import-existing`; },

    /**
     * Reads a file and opens the dialog; a file that cannot be read is named
     * and changes nothing.
     * @param {File} file
     * @returns {Promise<void>}
     */
    async openImport(file) {
      if (open) return;
      if (this.importBlocked) {
        ctx.notify(this.importBlocked, 'info');
        return;
      }
      const read = ++reads;
      /** @type {Table[]} */
      let sheets;
      try {
        sheets = await readAnswerFile(file);
      } catch (err) {
        if (read !== reads) return;
        const code = /** @type {{ code?: string }} */ (err).code;
        if (code !== 'unsupported') console.warn('[kano] reading the survey file failed', err);
        ctx.notify(this.t(code === 'unsupported' ? 'importUnsupported' : 'importUnreadable', { file: file.name }), 'error');
        return;
      }
      if (read !== reads) return;
      if (sheets.length === 0) {
        ctx.notify(this.t('importNoRows', { file: file.name }), 'info');
        return;
      }
      open = true;
      const opener = document.activeElement;
      try {
        tables = sheets;
        ownLevels = new Map();
        this.state.importFile = file.name;
        this.state.importSheets = sheets.map((s) => s.name);
        this.state.importExisting = 'skip';
        this.showImportSheet(0);
        // The dialog borrows the form only after its rows are rendered.
        await this.$nextTick();
        await ctx.dialog.form({
          title: this.t('importTitle'),
          content: this.$refs.importForm,
          confirmLabel: this.t('importConfirm'),
          size: 'wide',
          onConfirm: () => this.applyImport(),
        });
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      } finally {
        open = false;
        tables = [];
        plan = null;
        this.state.importRev = 0;
      }
    },

    /** Shows a sheet with its proposal. @param {number} index */
    showImportSheet(index) {
      const table = tables[index];
      this.state.importSheet = index;
      this.state.importColumns = table.columns.map((c) => ({
        index: c.index,
        // The same header twice: the position tells them apart.
        name: table.columns.some((o) => o !== c && o.name === c.name) ? this.t('importColumnNumbered', { name: c.name, n: c.index + 1 }) : c.name,
      }));
      this.state.importRespondent = proposeRespondent(table);
      const { features, guessed } = proposeFeatures(table, this.model.items, this.state.importRespondent);
      this.state.importFeatures = features.map((x) => ({ ...x, key: newKey() }));
      this.state.importGuessed = guessed;
      this.refreshImport();
    },
    /** Answer texts and numbers after a change; computed once for the whole dialog. */
    refreshImport() {
      const table = tables[this.state.importSheet];
      if (!table) return;
      const features = plain(this.state.importFeatures);
      const texts = answerTexts(table, features).map((x) => ({ ...x, level: ownLevels.has(x.key) ? (ownLevels.get(x.key) ?? null) : x.level }));
      this.state.importTexts = texts;
      plan = planImport({
        table,
        features,
        respondentColumn: this.state.importRespondent,
        levels: new Map(texts.map((x) => [x.key, x.level])),
        existing: this.state.importExisting,
        rowName: (n) => this.t('importRowName', { n }),
        model: plain({ items: this.model.items, respondents: this.model.respondents, answers: this.model.answers }),
      });
      this.state.importRev += 1;
    },
    /** What would be taken over. @returns {ImportPlan|null} */
    get importPlan() { return this.state.importRev > 0 ? plan : null; },

    // ─── Assignment ────────────────────────────────────────
    /** @returns {boolean} */
    get hasImportSheets() { return this.state.importSheets.length > 1; },
    /** @param {number} index @returns {boolean} */
    isImportSheet(index) { return this.state.importSheet === index; },
    /** @param {Event} event */
    importSheetChanged(event) { this.showImportSheet(chosen(event) ?? 0); },
    /** @param {number} index @returns {boolean} the column names the respondents */
    isRespondentColumn(index) { return this.state.importRespondent === index; },
    /** @param {Event} event */
    respondentColumnChanged(event) {
      this.state.importRespondent = chosen(event);
      this.refreshImport();
    },
    /** @param {Question} question @returns {string} */
    importQuestionLabel(question) { return this.t(QUESTION_LABELS[question]); },
    /** Accessible name of the select of a feature. @param {FeatureRow} row @param {Question} question @returns {string} */
    importColumnLabel(row, question) { return `${row.label || this.t('importNewFeature')}: ${this.importQuestionLabel(question)}`; },
    /** Name of the chosen column: it is often longer than the select. @param {FeatureRow} row @param {Question} question @returns {string} */
    importColumnName(row, question) { return this.state.importColumns.find((/** @type {{ index: number }} */ c) => c.index === row[question])?.name ?? ''; },
    /** @param {FeatureRow} row @param {Question} question @param {number} index @returns {boolean} */
    isFeatureColumn(row, question, index) { return row[question] === index; },
    /** @param {FeatureRow} row @returns {boolean} not an item of the analysis yet */
    isNewFeature(row) { return row.itemId === null; },
    /** @param {FeatureRow} row @param {Question} question @param {Event} event */
    featureColumnChanged(row, question, event) {
      row[question] = chosen(event);
      this.refreshImport();
    },
    /** @param {FeatureRow} row @param {Event} event */
    featureRenamed(row, event) {
      row.label = /** @type {HTMLInputElement} */ (event.target).value;
      this.refreshImport();
    },
    /** A further row for a new feature. */
    addImportFeature() {
      this.state.importFeatures.push({ key: newKey(), itemId: null, label: '', f: null, d: null, w: null });
      this.refreshImport();
    },
    /** @param {FeatureRow} row */
    removeImportFeature(row) {
      this.state.importFeatures = this.state.importFeatures.filter((/** @type {FeatureRow} */ x) => x.key !== row.key);
      this.refreshImport();
    },
    /** What keeps a feature from being taken over, else empty. @param {number} index @returns {string} */
    importProblem(index) {
      const found = this.importPlan?.problems.filter((p) => p.feature === index) ?? [];
      return found.map((p) => this.t(PROBLEM_TEXTS[p.problem])).join(' ');
    },

    // ─── Answer texts ──────────────────────────────────────
    /** @returns {boolean} */
    get hasImportTexts() { return this.state.importTexts.length > 0; },
    /** @param {AnswerText} text @param {number} level @returns {boolean} */
    isTextLevel(text, level) { return text.level === level; },
    /** @param {number} level @returns {string} */
    importLevelText(level) { return this.t(`scale${level}`); },
    /** @param {AnswerText} text @returns {string} accessible name of the select of a text */
    importLevelLabel(text) { return this.t('importLevelOf', { text: text.text }); },
    /** @param {AnswerText} text @param {Event} event */
    textLevelChanged(text, event) {
      ownLevels.set(text.key, chosen(event));
      this.refreshImport();
    },

    // ─── Respondents who are there already ─────────────────
    /** @returns {boolean} */
    get hasKnownRespondents() { return (this.importPlan?.known ?? 0) > 0; },
    /** @param {Existing} mode @returns {boolean} */
    isImportMode(mode) { return this.state.importExisting === mode; },
    /** @param {Existing} mode @returns {string} */
    importModeLabel(mode) { return this.t(EXISTING_LABELS[mode], { changed: this.importPlan?.changed ?? 0 }); },
    /** @param {Existing} mode */
    chooseImportMode(mode) {
      this.state.importExisting = mode;
      this.refreshImport();
    },
    /** @returns {boolean} the same answers are there under other names */
    get importSeenBefore() { return this.importPlan?.seenBefore ?? false; },

    // ─── What would happen ─────────────────────────────────
    /** The numbers in lines; answers that are lost are named. @returns {string[]} */
    get importSummary() {
      const p = this.importPlan;
      if (!p) return [];
      const list = (/** @type {string[]} */ xs) => (xs.length > NAMED
        ? this.t('importMore', { list: xs.slice(0, NAMED).join(', '), n: xs.length - NAMED }) : xs.join(', '));
      return [
        this.t('importSumRespondents', p),
        this.t('importSumAnswers', p),
        p.unassignable > 0 ? this.t('importSumTexts', { list: list(p.unassignableTexts.map((x) => `„${x.text}“ (${x.count})`)) }) : '',
        p.empty > 0 ? this.t('importSumEmpty', p) : '',
        p.numbered > 0 ? this.t('importSumNumbered', p) : '',
        p.unused.length > 0 ? this.t('importSumUnused', { list: list(p.unused) }) : '',
      ].filter((x) => x !== '');
    },
    /** Why the import cannot be confirmed, else empty. @returns {string} */
    get importStop() {
      const p = this.importPlan;
      if (!p || p.args) return '';
      return this.t(p.problems.length > 0 ? 'importHasProblems' : 'importNothing');
    },

    /**
     * Takes over what the dialog shows, against the analysis as it is now.
     * @returns {boolean} close the dialog
     */
    applyImport() {
      this.refreshImport();
      if (!plan?.args) {
        ctx.notify(this.importStop, 'warning');
        return false;
      }
      try {
        const done = this.model.importAnswers(plan.args);
        const lost = plan.missing + plan.unassignable > 0;
        ctx.notify([this.t('importDone', done), lost ? this.t('importDoneLost', plan) : ''].filter(Boolean).join(' '), lost ? 'warning' : 'success');
        return true;
      } catch (err) {
        ctx.notify(commandErrorText(this._ui, err), 'error');
        return false;
      }
    },
  };
};

/** A copy without the proxy of the view: reading thousands of answers through it is slow. @template T @param {T} value @returns {T} */
function plain(value) { return JSON.parse(JSON.stringify(value)); }
