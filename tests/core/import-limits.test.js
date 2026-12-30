import { suite, test, assertDeepEqual, assertEqual, assertTrue } from '../test-utils.js';
import { createImportBudget, assertImportQuota } from '../../js/core/import-limits.js';
import { ImportError } from '../../js/core/import-file.js';

suite('import limits', () => {
  test('the boundary is inclusive and the next value is rejected', () => {
    const budget = createImportBudget({ fileBytes: 4 });
    budget.check('fileBytes', 4);
    let error;
    try { budget.check('fileBytes', 5); } catch (caught) { error = caught; }
    assertTrue(error instanceof ImportError);
    assertEqual(error?.code, 'limitExceeded');
    assertDeepEqual(error?.params, { metric: 'fileBytes', limit: 4, actual: 5 });
  });

  test('only increments contribute to a cumulative total', () => {
    const budget = createImportBudget({ fileBytes: 4, rows: 1 });
    budget.check('fileBytes', 4);
    budget.add('fileBytes', 2);
    budget.add('rows', 1);
    budget.add('fileBytes', 2);
    budget.check('columns', 10);
    budget.add('columns', 10);
    let error;
    try { budget.add('fileBytes', 1); } catch (caught) { error = caught; }
    assertEqual(error?.code, 'limitExceeded');
    assertDeepEqual(error?.params, { metric: 'fileBytes', limit: 4, actual: 5 });
  });

  test('both operations reject after cancellation, including metrics without a limit', () => {
    const controller = new AbortController();
    const budget = createImportBudget({ rows: 1 }, { signal: controller.signal });
    controller.abort();
    for (const operation of ['check', 'add']) {
      let error;
      try { budget[operation]('columns', 1); } catch (caught) { error = caught; }
      assertTrue(error instanceof ImportError);
      assertEqual(error?.code, 'cancelled');
    }
  });

  test('only actual spare quota counts', async () => {
    await assertImportQuota(3, async () => ({ quota: 10, usage: 7 }));
    let error;
    try {
      await assertImportQuota(4, async () => ({ quota: 10, usage: 7 }));
    } catch (caught) { error = caught; }
    assertTrue(error instanceof ImportError);
    assertEqual(error?.code, 'insufficientQuota');
    assertDeepEqual(error?.params, { requiredBytes: 4 });
  });

  test('unavailable quota allows the import but zero quota rejects additional bytes', async () => {
    await assertImportQuota(4);
    await assertImportQuota(4, async () => { throw new Error('unavailable'); });
    for (const estimate of [{ quota: Infinity, usage: 1 }, { quota: 0 }, { usage: 0 }]) {
      await assertImportQuota(4, async () => estimate);
    }
    await assertImportQuota(0, async () => ({ quota: 1, usage: 2 }));
    let error;
    try {
      await assertImportQuota(1, async () => ({ quota: 0, usage: 0 }));
    } catch (caught) { error = caught; }
    assertEqual(error?.code, 'insufficientQuota');
  });
});
