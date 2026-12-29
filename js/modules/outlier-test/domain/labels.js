/**
 * D.Mike — Outlier test: names of the methods (domain/labels.js)
 */

/** Method → text key of its name. @type {Readonly<Record<string, string>>} */
const LABEL_KEYS = Object.freeze({
  'grubbs': 'mGrubbs',
  'dixon-q': 'mDixon',
  'generalized-esd': 'mESD',
  'tukey-iqr': 'mTukey',
  'hampel': 'mHampel',
  'z-score': 'mZScore',
  'modified-z': 'mModZ',
});

/** Method → short name in the table heading, the same in every language. @type {Readonly<Record<string, string>>} */
const SHORT_LABELS = Object.freeze({
  'grubbs': 'G',
  'dixon-q': 'Q',
  'generalized-esd': 'ESD',
  'tukey-iqr': 'IQR',
  'hampel': 'Ham',
  'z-score': 'Z',
  'modified-z': 'M-Z',
});

/**
 * Name of a method in the language of `t`; an unknown id stays as it is.
 * @param {string} id @param {(key: string, params?: Record<string, unknown>) => string} t
 * @returns {string}
 */
export const methodLabel = (id, t) => (LABEL_KEYS[id] ? t(LABEL_KEYS[id]) : id);

/**
 * Short name of a method.
 * @param {string} id
 * @returns {string}
 */
export const shortLabel = (id) => SHORT_LABELS[id] ?? id;
