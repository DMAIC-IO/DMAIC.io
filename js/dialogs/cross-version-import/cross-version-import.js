import { createDialog } from '../../core/create-dialog.js';
import { Model } from './cross-version-import-model.js';
import { VERSION } from '../../core/version.js';

/** Build the cross-version-import dialog. @param {{i18n,eventBus}} ctx */
export function buildCrossVersionImportDialog(ctx) {
  return createDialog({
    id: 'cross-version-import',
    i18nKey: 'crossVersion',
    titleKey: 'title',
    Model,
    ctx,
    data: (t) => ({
      /** @returns {string} the question naming the offered version and its project count */
      introText() {
        const source = this.model.source;
        if (!source) return '';
        const projects = t('projectsCount', { count: source.projectCount });
        return t('intro', { from: source.versionMM, projects, current: VERSION });
      },
    }),
  });
}
