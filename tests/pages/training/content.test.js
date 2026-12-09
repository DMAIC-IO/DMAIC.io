/**
 * Course content lint: every course and every built lesson.
 */
import { suite, test, assertEqual, assertDeepEqual, assertTrue } from '../../test-utils.js';
import { COURSES, findLesson, quizIds } from '../../../js/pages/training/courses/index.js';
import { WIDGETS } from '../../../js/pages/training/widgets/index.js';
import { GLOSSARY_TERMS } from '../../../js/core/glossary-data.generated.js';
import { LAYERS } from '../../../js/pages/training/widgets/correlation-plot.js';
import de from '../../../i18n/de.json' with { type: 'json' };
import en from '../../../i18n/en.json' with { type: 'json' };

const LANGS = ['de', 'en'];
/** Widget settings a `revealAfterEachValue` gate may count; each needs a de and en hint. */
const EACH_VALUE_OF = ['drift', 'n', 'alpha', 'means', 'quadrant', 'showAll', 'unit', 'standardUnit', 'preset', 'suggestion', 'allSquares', 'nearBest', 'side', 'pitfall', 'reverse', 'lineTry', 'predictX', 'showSquares', 'withLine', 'turn', 'band', 'window', 'dataset', 'shuffled'];
const GATE_FIELDS = ['revealAfter', 'revealAfterN', 'revealAfterShapes', 'revealAfterValues', 'revealAfterEach', 'revealAfterSamples', 'revealAfterSettings', 'revealAfterChoices', 'revealAfterChecks', 'revealAfterEachValue'];

/** All built lessons as {course, ref, lesson}. */
function builtLessons() {
  const out = [];
  for (const course of COURSES) {
    for (const ref of course.lessons) {
      if (ref.content) out.push({ course, ref, lesson: ref.content });
    }
  }
  return out;
}

/** Every string anywhere inside a value. */
function strings(value, acc = []) {
  if (typeof value === 'string') acc.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, acc));
  else if (value && typeof value === 'object') Object.values(value).forEach((v) => strings(v, acc));
  return acc;
}

const blocksOf = (lesson, lang) => lesson[lang].steps.flatMap((s) => s.blocks);

suite('course content', () => {
  test('registry has the statistics-basics course with six lessons in order, then relationships', () => {
    const course = COURSES.find((c) => c.id === 'statistics-basics');
    assertTrue(!!course, 'course missing');
    assertDeepEqual(course.lessons.map((l) => l.id), [
      'variation', 'sampling', 'sampling-distribution',
      'confidence-interval', 'hypothesis-test', 'errors-power',
    ]);
    assertEqual(COURSES[0].id, 'statistics-basics');
    assertEqual(COURSES[1].id, 'relationships');
    assertDeepEqual(COURSES[1].lessons.map((l) => l.id), ['correlation', 'regression', 'regression-fit', 'regression-anova']);
    assertDeepEqual(COURSES[1].lessons.filter((l) => l.content).map((l) => l.id), ['correlation', 'regression', 'regression-fit', 'regression-anova']);
    assertDeepEqual(COURSES[1].lessons[3].prerequisites, ['regression-fit']);
    assertEqual(findLesson('correlation').course.id, 'relationships');
    const hit = findLesson('sampling-distribution');
    assertEqual(hit.course.id, 'statistics-basics');
    assertEqual(hit.lesson.id, 'sampling-distribution');
    assertEqual(findLesson('nope'), null);
  });

  test('afterInsight names an insight that precedes the block in its step', () => {
    for (const { lesson } of builtLessons()) {
      for (const lang of ['de', 'en']) {
        lesson[lang].steps.forEach((step, i) => {
          step.blocks.forEach((b, j) => {
            if (b.afterInsight == null) return;
            const at = step.blocks.findIndex((x) => x.type === 'insight' && x.id === b.afterInsight);
            assertTrue(at >= 0 && at < j, `${lesson.id} ${lang} step ${i} block ${j} afterInsight ${b.afterInsight}`);
          });
        });
      }
    }
  });

  test('de and en have the same steps and block types', () => {
    for (const { lesson } of builtLessons()) {
      assertEqual(lesson.de.steps.length, lesson.en.steps.length, `${lesson.id} step count`);
      lesson.de.steps.forEach((step, i) => {
        const en = lesson.en.steps[i];
        assertDeepEqual(step.blocks.map((b) => b.type), en.blocks.map((b) => b.type),
          `${lesson.id} step ${i} block types`);
        step.blocks.forEach((b, j) => {
          const e = en.blocks[j];
          assertEqual(b.id, e.id, `${lesson.id} step ${i} block ${j} id`);
          assertEqual(b.widget, e.widget, `${lesson.id} step ${i} block ${j} widget`);
          assertDeepEqual(b.params, e.params, `${lesson.id} step ${i} block ${j} params`);
          for (const gate of GATE_FIELDS) {
            assertDeepEqual(b[gate], e[gate], `${lesson.id} step ${i} block ${j} ${gate}`);
          }
          assertEqual(b.afterInsight, e.afterInsight, `${lesson.id} step ${i} block ${j} afterInsight`);
          // Stored quiz answers are option indices, so the correct position must match.
          assertDeepEqual((b.options || []).map((o) => !!o.correct), (e.options || []).map((o) => !!o.correct),
            `${lesson.id} step ${i} block ${j} correct option position`);
        });
      });
    }
  });

  test('insight and quiz ids are present and unique per lesson', () => {
    for (const { lesson } of builtLessons()) {
      for (const lang of LANGS) {
        const ids = blocksOf(lesson, lang)
          .filter((b) => b.type === 'insight' || b.type === 'quiz')
          .map((b) => b.id);
        ids.forEach((id) => assertTrue(typeof id === 'string' && id.length > 0, `${lesson.id} missing id`));
        assertEqual(new Set(ids).size, ids.length, `${lesson.id} ${lang} ids unique`);
      }
    }
  });

  test('every quiz has exactly one correct option and feedback on every option', () => {
    for (const { lesson } of builtLessons()) {
      for (const lang of LANGS) {
        for (const b of blocksOf(lesson, lang).filter((x) => x.type === 'quiz')) {
          assertTrue(b.options.length >= 2, `${b.id} needs options`);
          assertEqual(b.options.filter((o) => o.correct).length, 1, `${lesson.id}/${b.id} ${lang} correct count`);
          b.options.forEach((o) => assertTrue(!!o.feedback && !!o.text, `${b.id} option text/feedback`));
        }
      }
    }
  });

  test('the correct option does not sit at the same position in every quiz of a lesson', () => {
    for (const { lesson } of builtLessons()) {
      const positions = blocksOf(lesson, 'de').filter((b) => b.type === 'quiz')
        .map((b) => b.options.findIndex((o) => o.correct));
      if (positions.length < 2) continue;
      assertTrue(new Set(positions).size > 1, `${lesson.id} correct option always at index ${positions[0]}`);
    }
  });

  test('quizIds lists the quiz ids of a lesson', () => {
    const { lesson } = findLesson('sampling-distribution');
    const ids = quizIds(lesson);
    assertTrue(ids.length >= 1);
    assertDeepEqual(ids, blocksOf(lesson, 'de').filter((b) => b.type === 'quiz').map((b) => b.id));
  });

  test('gates use only known fields', () => {
    for (const { lesson } of builtLessons()) {
      for (const lang of LANGS) {
        for (const b of blocksOf(lesson, lang).filter((x) => x.type === 'insight')) {
          const known = new Set(['type', 'id', 'paragraphs', ...GATE_FIELDS]);
          Object.keys(b).forEach((k) => assertTrue(known.has(k), `${b.id}: unknown field ${k}`));
          if (b.revealAfterShapes != null) {
            assertTrue(b.revealAfterN != null, `${b.id}: revealAfterShapes needs revealAfterN`);
          }
          GATE_FIELDS.filter((k) => k !== 'revealAfterEachValue').forEach((k) => {
            if (b[k] != null) assertTrue(Number.isInteger(b[k]) && b[k] > 0, `${b.id}: ${k} positive integer`);
          });
          if (b.revealAfterEachValue != null) {
            const { of, k, min, ...rest } = b.revealAfterEachValue;
            assertTrue(EACH_VALUE_OF.includes(of), `${b.id}: revealAfterEachValue.of is a widget setting`);
            assertTrue(Number.isInteger(k) && k > 0 && Number.isInteger(min) && min > 0,
              `${b.id}: revealAfterEachValue k and min positive integers`);
            assertDeepEqual(Object.keys(rest), [], `${b.id}: revealAfterEachValue has only of, k, min`);
          }
        }
      }
    }
  });

  test('every revealAfterEachValue setting has a de and en hint', () => {
    for (const of of EACH_VALUE_OF) {
      for (const [lang, dict] of [['de', de], ['en', en]]) {
        const hint = dict.training.course.insightLockedEachValue[of];
        assertTrue(typeof hint === 'string' && hint.length > 0, `${lang}: insightLockedEachValue.${of}`);
      }
    }
  });

  test('simulation widgets are registered', () => {
    for (const { lesson } of builtLessons()) {
      for (const lang of LANGS) {
        for (const b of blocksOf(lesson, lang).filter((x) => x.type === 'simulation')) {
          assertTrue(WIDGETS.includes(b.widget), `${lesson.id}: unknown widget ${b.widget}`);
        }
      }
    }
  });

  test('glossary references exist', () => {
    for (const { lesson } of builtLessons()) {
      for (const lang of LANGS) {
        for (const b of blocksOf(lesson, lang)) {
          if (b.type === 'definition' && b.glossary) {
            assertTrue(!!GLOSSARY_TERMS[b.glossary], `${lesson.id}: glossary ${b.glossary}`);
          }
        }
        for (const s of strings(lesson[lang])) {
          for (const m of s.matchAll(/\{\{term:([^|}]+)/g)) {
            assertTrue(!!GLOSSARY_TERMS[m[1]], `${lesson.id}: {{term:${m[1]}}}`);
          }
        }
      }
    }
  });

  test('prerequisites name earlier lessons of the same course', () => {
    for (const course of COURSES) {
      const seen = new Set();
      course.lessons.forEach((ref, i) => {
        ref.prerequisites.forEach((p) => assertTrue(seen.has(p), `${ref.id}: prerequisite ${p} not earlier`));
        if (i > 0) assertDeepEqual(ref.prerequisites, [course.lessons[i - 1].id], `${ref.id} predecessor`);
        seen.add(ref.id);
      });
    }
  });

  test('every lessonRef has de and en title and summary', () => {
    for (const course of COURSES) {
      for (const lang of LANGS) {
        assertTrue(!!course[lang].title && !!course[lang].summary, `${course.id} ${lang}`);
      }
      for (const ref of course.lessons) {
        for (const lang of LANGS) {
          assertTrue(!!ref[lang] && !!ref[lang].title && !!ref[lang].summary, `${ref.id} ${lang}`);
        }
      }
    }
  });

  test('lessons use only block types the lesson view renders', () => {
    // Keep in sync with the isType(b, '…') branches of js/pages/training/training.html.
    const rendered = new Set(['heading', 'paragraph', 'note', 'list', 'steps', 'definition', 'table', 'insight', 'simulation', 'quiz']);
    for (const { lesson } of builtLessons()) {
      for (const lang of LANGS) {
        for (const b of blocksOf(lesson, lang)) {
          assertTrue(rendered.has(b.type), `${lesson.id} ${lang}: block type "${b.type}" is not rendered`);
        }
      }
    }
  });

  test('manifest title and summary equal the lesson own, per language', () => {
    for (const { ref, lesson } of builtLessons()) {
      for (const lang of LANGS) {
        assertEqual(ref[lang].title, lesson[lang].title, `${ref.id} ${lang} title`);
        assertEqual(ref[lang].summary, lesson[lang].summary, `${ref.id} ${lang} summary`);
      }
    }
  });

  test('definitions carry exactly one of formula/content; formulas are LaTeX, never Unicode math', () => {
    for (const { lesson } of builtLessons()) {
      for (const lang of LANGS) {
        for (const b of blocksOf(lesson, lang).filter((x) => x.type === 'definition')) {
          const where = `${lesson.id} ${lang} ${b.term}`;
          const hasFormula = typeof b.formula === 'string' && b.formula.length > 0;
          const hasContent = typeof b.content === 'string' && b.content.length > 0;
          assertTrue(hasFormula !== hasContent, `${where}: exactly one of formula/content`);
          if (hasFormula) assertTrue(!/[Σσμ√ᵢ²]|̄/.test(b.formula), `${where}: formula is LaTeX`);
        }
      }
    }
  });

  test('summation formulas in lesson text are written as $…$', () => {
    for (const { lesson } of builtLessons()) {
      for (const lang of LANGS) {
        const unicode = strings(lesson[lang]).filter((x) => /Σ\s*\(|Σx/.test(x));
        assertDeepEqual(unicode, [], `${lesson.id} ${lang}`);
      }
    }
  });

  test('lesson 3 follows the approved structure', () => {
    const { lesson } = findLesson('sampling-distribution');
    for (const lang of LANGS) {
      const steps = lesson[lang].steps;
      assertEqual(steps.length, 7, `${lang} step count`);
      const withTheory = steps
        .map((s, i) => (s.blocks.some((b) => b.type === 'simulation' && b.params.showTheory) ? i : -1))
        .filter((i) => i >= 0);
      assertDeepEqual(withTheory, [4], `${lang} theory overlay only in the standard error step`);
      const clt = blocksOf(lesson, lang).find((b) => b.type === 'insight' && b.id === 'clt');
      assertEqual(clt.revealAfterShapes, 2);
      assertEqual(clt.revealAfterN, 3);
      assertEqual(quizIds(lesson).length, 4);
      assertTrue(!strings(lesson[lang]).some((x) => /Prozessfähigkeit|process capability/i.test(x)), 'no capability mention');
      assertTrue(!strings(steps.slice(0, 4)).some((x) => /σ\s*\/\s*√n|\\sigma\s*\/\s*\\sqrt|\\frac\{\\sigma\}\{\\sqrt/.test(x)), 'sigma/sqrt(n) only from the standard error step on');
    }
  });

  test('lesson correlation follows the approved structure', () => {
    const found = findLesson('correlation');
    const lesson = found && found.lesson;
    assertTrue(!!lesson, 'correlation lesson is built');
    assertEqual(found.course.id, 'relationships');
    assertDeepEqual(found.ref.prerequisites, []);
    const titles = [
      'Die Ausgangsfrage', 'Die Punktwolke', 'Die Mitte und vier Felder', 'Abweichungen',
      'Das Produkt als Rechteck', 'Der Zähler', 'Das Problem mit dem Zähler', 'Der Nenner',
      'Selbst ausprobieren', 'Wo r täuscht', 'Korrelation ist nicht Kausalität', 'Quiz',
    ];
    assertDeepEqual(lesson.de.steps.map((s) => s.title), titles, 'de step titles');
    const expectedGates = [
      null,
      { revealAfterChoices: 3 },
      { revealAfterEachValue: { of: 'means', k: 1, min: 1 } },
      { revealAfterEachValue: { of: 'quadrant', k: 3, min: 1 } },
      { revealAfterEachValue: { of: 'showAll', k: 1, min: 1 } },
      null,
      { revealAfterEachValue: { of: 'unit', k: 2, min: 1 } },
      { revealAfterEachValue: { of: 'standardUnit', k: 2, min: 1 } },
      { revealAfterEachValue: { of: 'preset', k: 4, min: 1 } },
      { revealAfterEachValue: { of: 'preset', k: 2, min: 1 } },
      null,
      null,
    ];
    const withPlot = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    const definitions = (step) => step.blocks.filter((b) => b.type === 'definition');
    for (const lang of LANGS) {
      const steps = lesson[lang].steps;
      assertEqual(steps.length, 12, `${lang} step count`);
      steps.forEach((step, i) => {
        const insights = step.blocks.filter((b) => b.type === 'insight');
        const want = expectedGates[i];
        if (!want) { assertEqual(insights.length, 0, `${lang}: step ${i + 1} has no insight`); return; }
        assertEqual(insights.length, 1, `${lang}: step ${i + 1} has one insight`);
        const gate = Object.fromEntries(Object.entries(insights[0]).filter(([k]) => k.startsWith('revealAfter')));
        assertDeepEqual(gate, want, `${lang}: step ${i + 1} gate`);
      });
      const sims = steps.map((s) => s.blocks.filter((b) => b.type === 'simulation'));
      sims.forEach((list, i) => {
        assertEqual(list.length, withPlot.includes(i) ? 1 : 0, `${lang}: step ${i + 1} simulation count`);
        list.forEach((b) => assertEqual(b.widget, 'correlation-plot', `${lang}: step ${i + 1} widget`));
      });
      assertDeepEqual(sims[8][0].params.presets, ['original', 'line-steep', 'line-flat', 'line-falling', 'cloud'],
        `${lang}: step 9 presets`);
      assertEqual(sims[8][0].params.drag, true, `${lang}: step 9 drag`);
      assertDeepEqual(sims[9][0].params.presets, ['original', 'outlier', 'u-shape'], `${lang}: step 10 presets`);
      // Experience first: r is named from step 8 on, and the formulas wait for their step.
      assertDeepEqual(strings(steps.slice(0, 7)).filter((x) => /Korrelationskoeffizient|correlation coefficient|\br\b\s*[=≈]|\{\{term:korrelation/i.test(x)), [],
        `${lang}: r is not named before step 8`);
      assertDeepEqual(strings(steps.slice(0, 5)).filter((x) => /Kovarianz|covariance|\\sum/i.test(x)), [],
        `${lang}: no sum or covariance before step 6`);
      const formulas6 = definitions(steps[5]).map((b) => b.formula);
      assertTrue(formulas6.includes('\\sum (x_i-\\bar{x})(y_i-\\bar{y})'), `${lang}: step 6 numerator`);
      assertTrue(formulas6.includes('s_{xy} = \\frac{\\sum (x_i-\\bar{x})(y_i-\\bar{y})}{n-1}'), `${lang}: step 6 covariance`);
      assertTrue(definitions(steps[5]).some((b) => b.glossary === 'kovarianz'), `${lang}: step 6 glossary kovarianz`);
      const formulas8 = definitions(steps[7]).map((b) => b.formula);
      assertTrue(formulas8.includes('r = \\frac{1}{n-1}\\sum z_{x,i}\\, z_{y,i}'), `${lang}: step 8 z form`);
      assertTrue(formulas8.includes('r = \\frac{\\sum (x_i-\\bar{x})(y_i-\\bar{y})}{\\sqrt{\\sum (x_i-\\bar{x})^2 \\, \\sum (y_i-\\bar{y})^2}}'),
        `${lang}: step 8 printed form`);
      const refs = (step) => strings(step).flatMap((x) => [...x.matchAll(/\{\{term:([^|}]+)/g)].map((m) => m[1]))
        .concat(definitions(step).map((b) => b.glossary).filter(Boolean));
      const wanted = { 1: 'streudiagramm', 2: 'mittelwert', 5: 'kovarianz', 7: 'standardabweichung' };
      for (const [i, id] of Object.entries(wanted)) assertTrue(refs(steps[i]).includes(id), `${lang}: step ${+i + 1} links ${id}`);
      assertTrue(refs(steps[7]).includes('korrelation'), `${lang}: step 8 links korrelation`);
      const quizzes = steps[11].blocks.filter((b) => b.type === 'quiz');
      assertTrue(quizzes.length >= 3 && quizzes.length <= 4, `${lang}: 3–4 quiz questions`);
    }
  });

  test('correlation layers are cumulative and known to the widget', () => {
    const { lesson } = findLesson('correlation');
    for (const lang of LANGS) {
      let prev = [];
      lesson[lang].steps.forEach((step, i) => {
        for (const b of step.blocks.filter((x) => x.type === 'simulation' && x.widget === 'correlation-plot')) {
          const layers = b.params.layers || [];
          layers.forEach((l) => assertTrue(LAYERS.includes(l), `${lang}: step ${i + 1} unknown layer ${l}`));
          prev.forEach((l) => assertTrue(layers.includes(l), `${lang}: step ${i + 1} drops layer ${l}`));
          prev = layers;
        }
      });
    }
  });

  test('lesson regression follows the approved structure', () => {
    const found = findLesson('regression');
    const lesson = found && found.lesson;
    assertTrue(!!lesson, 'regression lesson is built');
    assertEqual(found.course.id, 'relationships');
    assertDeepEqual(found.ref.prerequisites, ['correlation']);
    const titles = [
      'Die Ausgangsfrage', 'Eine Gerade nach Augenmaß', 'Die Abweichungen', 'Warum quadrieren?',
      'Die kleinste Fläche suchen', 'Durch die Mitte drehen', 'Die Formel', 'Die Vorhersage',
      'Wo die Gerade täuscht', 'Andersherum ist eine andere Gerade', 'Quiz',
    ];
    assertDeepEqual(lesson.de.steps.map((s) => s.title), titles, 'de step titles');
    const expected = [
      null,
      { params: { line: 'free', predictAt: 185 }, gate: { revealAfterEachValue: { of: 'lineTry', k: 3, min: 1 } } },
      { params: { line: 'free', predictAt: 185, residuals: true, residualSum: true, suggestions: true }, gate: { revealAfterEachValue: { of: 'suggestion', k: 2, min: 1 } } },
      { params: { line: 'free', residuals: true, squares: true, sse: true }, gate: { revealAfterEachValue: { of: 'allSquares', k: 1, min: 1 }, revealAfterChoices: 1 } },
      { params: { line: 'free', residuals: true, squares: 'all', sse: true, bestSoFar: true, means: true }, gate: { revealAfterEachValue: { of: 'nearBest', k: 1, min: 1 } } },
      { params: { line: 'pivot', means: true, squares: 'all', sse: true, sseCurve: true }, gate: { revealAfterEachValue: { of: 'side', k: 2, min: 1 } } },
      { params: { line: 'pivot', means: true, sse: true, lsButton: true, formulaTable: true }, gate: null },
      { params: { line: 'ls', predict: true, predictAt: 185 }, gate: { revealAfterEachValue: { of: 'predictX', k: 3, min: 1 } } },
      { params: { line: 'ls', residuals: true, squares: 'all', predict: true, predictAt: 185, presets: ['original', 'outlier', 'u-shape'], drag: true }, gate: { revealAfterEachValue: { of: 'pitfall', k: 3, min: 1 } } },
      { params: { line: 'ls', means: true, reverseLine: true, presets: ['original', 'line-steep', 'cloud'] }, gate: { revealAfterEachValue: { of: 'reverse', k: 2, min: 1 } } },
      null,
    ];
    const definitions = (step) => step.blocks.filter((b) => b.type === 'definition');
    for (const lang of LANGS) {
      const steps = lesson[lang].steps;
      assertEqual(steps.length, 11, `${lang} step count`);
      steps.forEach((step, i) => {
        const sims = step.blocks.filter((b) => b.type === 'simulation');
        const insights = step.blocks.filter((b) => b.type === 'insight');
        const want = expected[i];
        if (!want) {
          assertEqual(sims.length, 0, `${lang}: step ${i + 1} has no simulation`);
          assertEqual(insights.length, 0, `${lang}: step ${i + 1} has no insight`);
          return;
        }
        assertEqual(sims.length, 1, `${lang}: step ${i + 1} has one simulation`);
        assertEqual(sims[0].widget, 'regression-plot', `${lang}: step ${i + 1} widget`);
        assertDeepEqual(sims[0].params, want.params, `${lang}: step ${i + 1} params`);
        if (!want.gate) { assertEqual(insights.length, 0, `${lang}: step ${i + 1} has no insight`); return; }
        assertEqual(insights.length, 1, `${lang}: step ${i + 1} has one insight`);
        const gate = Object.fromEntries(Object.entries(insights[0]).filter(([k]) => k.startsWith('revealAfter')));
        assertDeepEqual(gate, want.gate, `${lang}: step ${i + 1} gate`);
      });
      const formulas7 = definitions(steps[6]).map((b) => b.formula);
      assertDeepEqual(formulas7, [
        'b = \\frac{\\sum (x_i-\\bar{x})(y_i-\\bar{y})}{\\sum (x_i-\\bar{x})^2}',
        'a = \\bar{y} - b\\,\\bar{x}',
        'b = r \\cdot \\frac{s_y}{s_x}',
      ], `${lang}: step 7 formulas`);
      const refs = (step) => strings(step).flatMap((x) => [...x.matchAll(/\{\{term:([^|}]+)/g)].map((m) => m[1]))
        .concat(definitions(step).map((b) => b.glossary).filter(Boolean));
      assertTrue(refs(steps[2]).includes('residuen'), `${lang}: step 3 links residuen`);
      assertTrue(refs(steps[5]).includes('kleinste-quadrate'), `${lang}: step 6 links kleinste-quadrate`);
      assertTrue(refs(steps[6]).includes('kovarianz') && refs(steps[6]).includes('regression'), `${lang}: step 7 links kovarianz and regression`);
      assertTrue(strings(steps[0]).some((x) => x.includes('185 cm')), `${lang}: step 1 asks about 185 cm`);
      assertTrue(strings(steps[8]).some((x) => /21[,.]2/.test(x)), `${lang}: step 9 child example`);
      assertTrue(steps[9].blocks.some((b) => b.type === 'note'), `${lang}: step 10 outlook note`);
      // Experience first: no slope formula and no least-squares term before their steps.
      assertDeepEqual(strings(steps.slice(0, 6)).filter((x) => /\\frac\{\\sum/.test(x)), [], `${lang}: no slope formula before step 7`);
      assertDeepEqual(strings(steps.slice(0, 5)).filter((x) => /\{\{term:kleinste-quadrate/.test(x)), [], `${lang}: least squares named from step 6 on`);
      const quizzes = steps[10].blocks.filter((b) => b.type === 'quiz');
      assertEqual(quizzes.length, 4, `${lang}: four quiz questions`);
      const positions = new Set(quizzes.map((q) => q.options.findIndex((o) => o.correct)));
      assertTrue(positions.size >= 2, `${lang}: correct option position varies`);
      quizzes.forEach((q) => assertEqual(q.options.filter((o) => o.correct).length, 1, `${lang}: ${q.id} one correct option`));
    }
  });

  test('lesson regression-fit follows the approved structure', () => {
    const found = findLesson('regression-fit');
    const lesson = found && found.lesson;
    assertTrue(!!lesson, 'regression-fit lesson is built');
    assertEqual(found.course.id, 'relationships');
    assertDeepEqual(found.ref.prerequisites, ['regression']);
    const titles = [
      'Die Ausgangsfrage', 'Raten ohne Gerade', 'Raten mit Gerade', 'Die Zerlegung', 'R²', 'R² = r²',
      'Was übrig bleibt: S', 'Der Residuenplot', 'Muster in den Residuen', 'Wo R² täuscht', 'Quiz',
    ];
    assertDeepEqual(lesson.de.steps.map((s) => s.title), titles, 'de step titles');
    const each = (of, k) => ({ revealAfterEachValue: { of, k, min: 1 } });
    const expected = [
      null,
      { params: { baseline: true, totalSquares: true, ssTable: true }, gate: { ...each('showSquares', 1), revealAfterChoices: 3 } },
      { params: { baseline: true, totalSquares: true, withLine: true, residualSquares: true, ssTable: true }, gate: each('withLine', 1) },
      { params: { line: 'ls', decomposition: true, ssBar: true, ssTable: true }, gate: { revealAfterChoices: 3 } },
      { params: { line: 'pivot', ssTable: true, r2: true }, gate: each('turn', 2) },
      { params: { line: 'ls', r2: true, rRow: true, reverseLine: true, presets: ['original', 'line-steep', 'line-flat', 'cloud'] }, gate: each('preset', 3) },
      { params: { line: 'ls', sRow: true, band: true }, gate: each('band', 1) },
      { params: { line: 'ls', residuals: true, residualPlot: true }, gate: { revealAfterChoices: 3 } },
      { params: { line: 'ls', residuals: true, residualPlot: true, r2: true, drag: true, presets: ['original', 'curve', 'funnel', 'outlier'] }, gate: each('preset', 3) },
      { params: { line: 'ls', r2: true, xWindow: [170, 180] }, gate: each('window', 1) },
      null,
    ];
    const definitions = (step) => step.blocks.filter((b) => b.type === 'definition');
    const refs = (step) => strings(step).flatMap((x) => [...x.matchAll(/\{\{term:([^|}]+)/g)].map((m) => m[1]))
      .concat(definitions(step).map((b) => b.glossary).filter(Boolean));
    for (const lang of LANGS) {
      const steps = lesson[lang].steps;
      assertEqual(steps.length, 11, `${lang} step count`);
      steps.forEach((step, i) => {
        const sims = step.blocks.filter((b) => b.type === 'simulation');
        const insights = step.blocks.filter((b) => b.type === 'insight');
        const want = expected[i];
        if (!want) {
          assertEqual(sims.length, 0, `${lang}: step ${i + 1} has no simulation`);
          assertEqual(insights.length, 0, `${lang}: step ${i + 1} has no insight`);
          return;
        }
        assertEqual(sims.length, 1, `${lang}: step ${i + 1} has one simulation`);
        assertEqual(sims[0].widget, 'fit-plot', `${lang}: step ${i + 1} widget`);
        assertDeepEqual(sims[0].params, want.params, `${lang}: step ${i + 1} params`);
        assertEqual(insights.length, 1, `${lang}: step ${i + 1} has one insight`);
        const gate = Object.fromEntries(Object.entries(insights[0]).filter(([k]) => k.startsWith('revealAfter')));
        assertDeepEqual(gate, want.gate, `${lang}: step ${i + 1} gate`);
      });
      assertTrue(definitions(steps[3]).length >= 1, `${lang}: step 4 defines the split`);
      assertTrue(definitions(steps[4]).some((b) => /R\^2/.test(b.formula)), `${lang}: step 5 defines R²`);
      assertTrue(definitions(steps[6]).some((b) => /\\sqrt/.test(b.formula)), `${lang}: step 7 defines S`);
      assertTrue(refs(steps[2]).includes('residuen'), `${lang}: step 3 links residuen`);
      assertTrue(refs(steps[4]).includes('r-quadrat'), `${lang}: step 5 links r-quadrat`);
      assertTrue(refs(steps[5]).includes('korrelation'), `${lang}: step 6 links korrelation`);
      assertTrue(refs(steps[7]).includes('residuenplot'), `${lang}: step 8 links residuenplot`);
      assertTrue(strings(steps[0]).some((x) => /44[,.]3/.test(x)), `${lang}: step 1 recalls the prediction 44.3`);
      assertTrue(steps[6].blocks.some((b) => b.type === 'note'), `${lang}: step 7 note on the band`);
      // The ±2S band describes the data, never the accuracy of a prediction (spec non-goal).
      const bandInsight = strings(steps[6].blocks.filter((b) => b.type === 'insight'));
      assertDeepEqual(bandInsight.filter((x) => /Vorhersage[^.]*genau|prediction[^.]*good to/i.test(x)), [], `${lang}: band not sold as prediction accuracy`);
      assertTrue(steps[9].blocks.some((b) => b.type === 'note'), `${lang}: step 10 outlook note`);
      // Experience first: R² is neither shown as a formula nor named before step 5.
      assertDeepEqual(strings(steps.slice(0, 4)).filter((x) => /R\^2|R²|\{\{term:r-quadrat/.test(x)), [], `${lang}: no R² before step 5`);
      const quizzes = steps[10].blocks.filter((b) => b.type === 'quiz');
      assertEqual(quizzes.length, 4, `${lang}: four quiz questions`);
      const positions = new Set(quizzes.map((q) => q.options.findIndex((o) => o.correct)));
      assertTrue(positions.size >= 2, `${lang}: correct option position varies`);
      quizzes.forEach((q) => assertEqual(q.options.filter((o) => o.correct).length, 1, `${lang}: ${q.id} one correct option`));
    }
  });

  test('lesson regression-anova follows the approved structure', () => {
    const found = findLesson('regression-anova');
    const lesson = found && found.lesson;
    assertTrue(!!lesson, 'regression-anova lesson is built');
    assertEqual(found.course.id, 'relationships');
    assertDeepEqual(found.ref.prerequisites, ['regression-fit']);
    const titles = [
      'Die Ausgangsfrage', 'Angenommen, es gibt keinen Zusammenhang', 'Mit wenigen Punkten', 'Freiheitsgrade',
      'Mittlere Quadrate', 'Die F-Statistik', 'F unter der Nullhypothese', 'p-Wert und Entscheidung', 'R²(korr)',
      'Die Koeffiziententabelle', 'Die ganze Ausgabe', 'Quiz',
    ];
    assertDeepEqual(lesson.de.steps.map((s) => s.title), titles, 'de step titles');
    const W = [170, 180];
    const ALL = ['ss', 'df', 'ms', 'f', 'p'];
    const seen = { revealAfterEachValue: { of: 'dataset', k: 2, min: 1 } };
    const shuffled = { revealAfterEachValue: { of: 'shuffled', k: 2, min: 1000 } };
    const expected = [
      null,
      { widget: 'shuffle-f', params: { statistic: 'r2' }, gate: { revealAfterSamples: 1000 } },
      { widget: 'shuffle-f', params: { statistic: 'r2', window: W }, gate: shuffled },
      { widget: 'anova-table', params: { columns: ['ss', 'df'], highlight: 'df', window: W }, gate: seen },
      { widget: 'anova-table', params: { columns: ['ss', 'df', 'ms'], highlight: 'ms', sRow: true, window: W }, gate: seen },
      { widget: 'anova-table', params: { columns: ['ss', 'df', 'ms', 'f'], highlight: 'f', window: W }, gate: seen },
      { widget: 'shuffle-f', params: { statistic: 'f', window: W, curve: true }, gate: shuffled },
      { widget: 'anova-table', params: { columns: ALL, highlight: 'p', window: W }, gate: seen },
      { widget: 'anova-table', params: { columns: ALL, summary: ['s', 'r2', 'r2adj', 'r2pred'], highlight: 'summary', window: W }, gate: seen },
      { widget: 'anova-table', params: { coefficients: true, tSquared: true, highlight: 'coefficients', window: W }, gate: seen },
      { widget: 'anova-table', params: { layout: 'module', columns: ALL, summary: ['s', 'r2', 'r2adj', 'r2pred'], coefficients: true }, gate: null },
      null,
    ];
    const definitions = (step) => step.blocks.filter((b) => b.type === 'definition');
    const refs = (step) => strings(step).flatMap((x) => [...x.matchAll(/\{\{term:([^|}]+)/g)].map((m) => m[1]))
      .concat(definitions(step).map((b) => b.glossary).filter(Boolean));
    for (const lang of LANGS) {
      const steps = lesson[lang].steps;
      assertEqual(steps.length, 12, `${lang} step count`);
      steps.forEach((step, i) => {
        const sims = step.blocks.filter((b) => b.type === 'simulation');
        const insights = step.blocks.filter((b) => b.type === 'insight');
        const want = expected[i];
        if (!want) {
          assertEqual(sims.length, 0, `${lang}: step ${i + 1} has no simulation`);
          assertEqual(insights.length, 0, `${lang}: step ${i + 1} has no insight`);
          return;
        }
        assertEqual(sims.length, 1, `${lang}: step ${i + 1} has one simulation`);
        assertEqual(sims[0].widget, want.widget, `${lang}: step ${i + 1} widget`);
        assertDeepEqual(sims[0].params, want.params, `${lang}: step ${i + 1} params`);
        if (!want.gate) {
          assertEqual(insights.length, 0, `${lang}: step ${i + 1} has no insight`);
          return;
        }
        assertEqual(insights.length, 1, `${lang}: step ${i + 1} has one insight`);
        const gate = Object.fromEntries(Object.entries(insights[0]).filter(([k]) => k.startsWith('revealAfter')));
        assertDeepEqual(gate, want.gate, `${lang}: step ${i + 1} gate`);
      });
      const text = (i) => strings(steps[i]).join(' ');
      assertTrue(/hypothes/i.test(text(0)), `${lang}: step 1 refers to the hypothesis-test lesson`);
      assertTrue(definitions(steps[5]).some((b) => /MS/.test(b.formula)), `${lang}: step 6 defines F`);
      assertTrue(/72[,.]8/.test(text(5)) && /5[,.]6/.test(text(5)), `${lang}: step 6 names both F`);
      assertTrue(/12 ?%/.test(text(2)) && /12 ?%/.test(text(6)), `${lang}: steps 3 and 7 name the 12 % share`);
      assertTrue(/7[,.]7 ?%/.test(text(6)), `${lang}: step 7 names the curve's 7.7 %`);
      assertTrue(/0[,.]077/.test(text(7)), `${lang}: step 8 names p = 0.077`);
      assertTrue(/0[,.]818/.test(text(8)) && /0[,.]481/.test(text(8)), `${lang}: step 9 names both R²(adj)`);
      assertTrue(/8[,.]53/.test(text(9)), `${lang}: step 10 names t = 8.53`);
      for (const id of ['nullhypothese', 'permutationstest']) assertTrue(refs(steps[1]).includes(id), `${lang}: step 2 links ${id}`);
      assertTrue(refs(steps[3]).includes('freiheitsgrade'), `${lang}: step 4 links freiheitsgrade`);
      assertTrue(refs(steps[6]).includes('f-verteilung'), `${lang}: step 7 links f-verteilung`);
      for (const id of ['p-wert', 'signifikanzniveau']) assertTrue(refs(steps[7]).includes(id), `${lang}: step 8 links ${id}`);
      assertTrue(refs(steps[8]).includes('adjustiertes-r-quadrat'), `${lang}: step 9 links adjustiertes-r-quadrat`);
      assertTrue(refs(steps[9]).includes('standardfehler'), `${lang}: step 10 links standardfehler`);
      // Experience first: F is neither named nor defined before step 6.
      assertDeepEqual(strings(steps.slice(0, 5)).filter((x) => /F-Statisti|F statisti|MS_\{?Reg/.test(x)), [], `${lang}: no F before step 6`);
      const quizzes = steps[11].blocks.filter((b) => b.type === 'quiz');
      assertEqual(quizzes.length, 4, `${lang}: four quiz questions`);
      const positions = new Set(quizzes.map((q) => q.options.findIndex((o) => o.correct)));
      assertTrue(positions.size >= 2, `${lang}: correct option position varies`);
      quizzes.forEach((q) => assertEqual(q.options.filter((o) => o.correct).length, 1, `${lang}: ${q.id} one correct option`));
    }
  });

  test('correlation outlook asks about 185 cm', () => {
    const { lesson } = findLesson('correlation');
    const note = (lang) => lesson[lang].steps[10].blocks.filter((b) => b.type === 'note').map((b) => b.content).join(' ');
    assertTrue(note('de').includes('185 cm') && !note('de').includes('Schuhgröße 44'), 'de outlook');
    assertTrue(note('en').includes('185 cm') && !note('en').includes('shoe size 44'), 'en outlook');
  });

  test('lesson 1 follows the approved structure', () => {
    const found = findLesson('variation');
    const lesson = found && found.lesson;
    assertTrue(!!lesson, 'lesson 1 is built');
    for (const lang of LANGS) {
      const steps = lesson[lang].steps;
      assertEqual(steps.length, 8, `${lang} step count`);
      // Symbols case-sensitive: /σ/i would also match the Σ of x̄ = Σxᵢ / n.
      const banned = strings(lesson[lang]).filter((x) => /Grundgesamtheit|Stichprobe|population|\bsamples?\b/i.test(x) || /[μσ]|\\mu|\\sigma/.test(x));
      assertDeepEqual(banned, [], `${lang}: no population/sample words or symbols`);
      const glossaries = blocksOf(lesson, lang).filter((b) => b.type === 'definition').map((b) => b.glossary);
      for (const id of ['mittelwert', 'spannweite', 'standardabweichung']) {
        assertTrue(glossaries.includes(id), `${lang}: definition ${id}`);
      }
      const waiting = steps[5].blocks.find((b) => b.type === 'simulation');
      assertDeepEqual(waiting.params.bands, [1], `${lang}: waiting times show only ± 1 s`);
    }
    assertDeepEqual(quizIds(lesson), ['q-reliable', 'q-sd-calc', 'q-two-thirds', 'q-wait-below']);
  });

  test('lesson 2 follows the approved structure', () => {
    const found = findLesson('sampling');
    const lesson = found && found.lesson;
    assertTrue(!!lesson, 'lesson 2 is built');
    for (const lang of LANGS) {
      const steps = lesson[lang].steps;
      assertEqual(steps.length, 6, `${lang} step count`);
      const banned = strings(lesson[lang])
        .filter((x) => /Stichprobenverteilung|Standardfehler|sampling distribution|standard error|√n/i.test(x));
      assertDeepEqual(banned, [], `${lang}: no lesson-3 wording`);
      const definitions = blocksOf(lesson, lang).filter((b) => b.type === 'definition');
      for (const id of ['grundgesamtheit', 'stichprobe', 'varianz']) {
        assertTrue(definitions.some((b) => b.glossary === id), `${lang}: definition ${id}`);
      }
      assertTrue(definitions.some((b) => b.formula?.includes('\\mu = \\frac{\\sum x_i}{N}')), `${lang}: μ formula`);
      const check = steps[3].blocks.find((b) => b.type === 'simulation');
      assertEqual(check.widget, 'variance-check', `${lang}: step 4 widget`);
      assertEqual(check.params.n, 3, `${lang}: step 4 n`);
      const insight = steps[3].blocks.find((b) => b.type === 'insight');
      assertEqual(insight.revealAfterSamples, 1000, `${lang}: step 4 gate`);
    }
    assertDeepEqual(quizIds(lesson), ['q-fixed', 'q-estimate', 'q-symbol', 'q-n-minus-1']);
  });

  test('lesson 4 follows the approved structure', () => {
    const found = findLesson('confidence-interval');
    const lesson = found && found.lesson;
    assertTrue(!!lesson, 'lesson 4 is built');
    const misreading = /mit\s*95\s*%\s*Wahrscheinlichkeit|95\s*%\s*(probability|chance)/i;
    for (const lang of LANGS) {
      const steps = lesson[lang].steps;
      assertEqual(steps.length, 7, `${lang} step count`);
      const all = strings(lesson[lang]);
      assertDeepEqual(all.filter((x) => /Signifikanz|p-Wert|significan|p-value|α|\\alpha/i.test(x)), [],
        `${lang}: no significance, p-value or α`);
      // Distractors may state the misreading; everything else must not.
      const wrongOptions = blocksOf(lesson, lang).filter((b) => b.type === 'quiz')
        .flatMap((q) => q.options.filter((o) => !o.correct));
      const wrongTexts = new Set(strings(wrongOptions));
      assertDeepEqual(all.filter((x) => misreading.test(x) && !wrongTexts.has(x)), [],
        `${lang}: no probability misreading outside wrong options`);
      const glossaries = blocksOf(lesson, lang).filter((b) => b.type === 'definition').map((b) => b.glossary);
      for (const id of ['konfidenzintervall', 'konfidenzniveau', 't-verteilung']) {
        assertTrue(glossaries.includes(id), `${lang}: definition ${id}`);
      }
      const sims = steps.map((s) => s.blocks.find((b) => b.type === 'simulation') || null);
      assertDeepEqual(sims.map((b) => b && b.widget),
        [null, null, 'interval-coverage', 'interval-coverage', 'interval-coverage', null, null], `${lang}: widgets`);
      assertDeepEqual(sims[2].params, { nChoices: [10], levelChoices: [0.95] }, `${lang}: step 3 params`);
      assertDeepEqual(sims[3].params, { nChoices: [5, 10, 40], levelChoices: [0.9, 0.95, 0.99] }, `${lang}: step 4 params`);
      assertDeepEqual(sims[4].params, { nChoices: [5], levelChoices: [0.95], sigma: 'unknown', compare: true },
        `${lang}: step 5 params`);
      const insights = steps.map((s) => s.blocks.find((b) => b.type === 'insight') || null);
      assertEqual(insights[2].id, 'hit-rate');
      assertEqual(insights[2].revealAfterSamples, 1000, `${lang}: step 3 gate`);
      assertEqual(insights[3].id, 'width');
      assertEqual(insights[3].revealAfterSettings, 2, `${lang}: step 4 gate`);
      assertEqual(insights[4].id, 't-factor');
      assertEqual(insights[4].revealAfterSamples, 1000, `${lang}: step 5 gate`);
    }
    assertDeepEqual(quizIds(lesson), ['q-meaning', 'q-n', 'q-level', 'q-t']);
    const correctAt = lesson.de.steps[5].blocks.filter((b) => b.type === 'quiz')
      .map((q) => q.options.findIndex((o) => o.correct));
    assertDeepEqual(correctAt, [2, 1, 0, 2], 'correct option positions');
  });

  test('lesson 5 follows the approved structure', () => {
    const found = findLesson('hypothesis-test');
    const lesson = found && found.lesson;
    assertTrue(!!lesson, 'lesson 5 is built');
    const early = /H₀|H_0|H₁|Nullhypothese|p-Wert|null hypothesis|p-value|Signifikan|significan|α|\\alpha/i;
    const noLevel = /Signifikan|significan|α|\\alpha/i;
    const lesson6 = /Fehler\s*(1\.|2\.|erster|zweiter)\s*Art|type\s*(I|II|1|2)\b|β|\\beta|Teststärke/;
    const misreading = /Wahrscheinlichkeit,?\s*dass\s*(H₀|H_0|die Nullhypothese|die Maschine)|probability\s*that\s*(H₀|H_0|the null|the machine)|(ist|is)\s*(damit\s*)?(bewiesen|proven)|beweist|proves/i;
    for (const lang of LANGS) {
      const steps = lesson[lang].steps;
      assertEqual(steps.length, 8, `${lang} step count`);
      const sims = steps.map((st) => st.blocks.find((b) => b.type === 'simulation') || null);
      assertDeepEqual(sims.map((b) => b && b.widget),
        [null, 'null-distribution', 'normal-tails', 'null-distribution', null, null, null, null], `${lang}: widgets`);
      assertDeepEqual(sims[1].params, { n: 10, observedChoices: [501.6] }, `${lang}: step 2 params`);
      assertDeepEqual(sims[2].params, { z: 2.53 }, `${lang}: step 3 params`);
      const tFormula = steps[5].blocks.find((b) => b.type === 'definition' && /s \/ \\sqrt\{n\}/.test(b.formula || ''));
      assertTrue(tFormula && tFormula.formula.startsWith('t = '), `${lang}: step 6 shows the t statistic`);
      assertDeepEqual(sims[3].params, { n: 10, observedChoices: [500.8, 501.2, 501.6], showP: true },
        `${lang}: step 4 params`);
      const insights = steps.map((st) => st.blocks.find((b) => b.type === 'insight') || null);
      assertEqual(insights[1].id, 'rare');
      assertEqual(insights[1].revealAfterSamples, 1000, `${lang}: step 2 gate`);
      assertEqual(insights[3].id, 'decision');
      assertEqual(insights[3].revealAfterSamples, 1000, `${lang}: step 4 samples gate`);
      assertEqual(insights[3].revealAfterChoices, 3, `${lang}: step 4 choices gate`);
      const glossaries = blocksOf(lesson, lang).filter((b) => b.type === 'definition').map((b) => b.glossary);
      for (const id of ['nullhypothese', 'alternativhypothese', 'teststatistik', 'p-wert', 'signifikanzniveau']) {
        assertTrue(glossaries.includes(id), `${lang}: definition ${id}`);
      }
      for (const i of [0, 1]) {
        assertDeepEqual(strings(steps[i]).filter((x) => early.test(x)), [], `${lang}: step ${i + 1} names nothing yet`);
      }
      assertDeepEqual(strings(steps[2]).filter((x) => noLevel.test(x)), [], `${lang}: step 3 has no α yet`);
      const all = strings(lesson[lang]);
      assertDeepEqual(all.filter((x) => lesson6.test(x)), [], `${lang}: error types belong to lesson 6`);
      assertDeepEqual(strings(steps.slice(0, -1)).filter((x) => /power/i.test(x)), [],
        `${lang}: power only in the bridge`);
      // Distractors may state the misreading; everything else must not.
      const wrongOptions = blocksOf(lesson, lang).filter((b) => b.type === 'quiz')
        .flatMap((q) => q.options.filter((o) => !o.correct));
      const wrongTexts = new Set(strings(wrongOptions));
      assertDeepEqual(all.filter((x) => misreading.test(x) && !wrongTexts.has(x)), [],
        `${lang}: no misreading of p outside wrong options`);
    }
    assertDeepEqual(quizIds(lesson), ['q-h0', 'q-p', 'q-keep', 'q-interval']);
    const correctAt = lesson.de.steps[6].blocks.filter((b) => b.type === 'quiz')
      .map((q) => q.options.findIndex((o) => o.correct));
    assertDeepEqual(correctAt, [1, 2, 0, 1], 'correct option positions');
  });

  test('lesson 6 says power depends on the drift and the packs per check', () => {
    const { lesson } = findLesson('errors-power');
    const wanted = { de: [/Verschiebung/, /Packungen pro Prüfung/], en: [/drift/, /packs per check/] };
    for (const lang of LANGS) {
      const text = strings(lesson[lang]).find((s) => s.includes('{{term:power|Power}}') && /35 %/.test(s));
      assertTrue(!!text, `${lang}: power paragraph found`);
      wanted[lang].forEach((re) => assertTrue(re.test(text), `${lang}: power paragraph names ${re}`));
    }
  });

  test('lesson 6 worked example adds up with the printed z values', () => {
    const { lesson } = findLesson('errors-power');
    const example = /\((\d+[.,]\d+) \+ (\d+[.,]\d+)\)² · (\d+)² \/ (\d+)² ≈ (\d+[.,]\d+)/;
    const num = (s) => Number(s.replace(',', '.'));
    for (const lang of LANGS) {
      const text = strings(lesson[lang]).find((s) => example.test(s));
      assertTrue(!!text, `${lang}: worked example found`);
      const [, za, zb, sd, delta, shown] = text.match(example).map((v, i) => (i ? num(v) : v));
      const value = ((za + zb) * sd / delta) ** 2;
      assertEqual(value.toFixed(2), shown.toFixed(2), `${lang}: printed result`);
    }
  });

  test('lesson 6 follows the approved structure', () => {
    const found = findLesson('errors-power');
    const lesson = found && found.lesson;
    assertTrue(!!lesson, 'lesson 6 is built');
    const typeOne = /Fehler\s*1\.\s*Art|type\s*I\b/i;
    const typeTwo = /Fehler\s*2\.\s*Art|type\s*II|β|\\beta|power/i;
    const misreading = /beweist|bewiesen|proves|proven|1\s*[−-]\s*α\s*=\s*β|β\s*=\s*1\s*[−-]\s*α/i;
    const drifts = [0.5, 1, 1.5, 2];
    const expectedParams = [
      null,
      { driftChoices: [0] },
      { driftChoices: [1], showTheory: 'afterInsight' },
      { driftChoices: drifts, showTheory: true, showExact: true },
      { driftChoices: drifts, nChoices: [10, 20, 40], showTheory: true, showExact: true },
      { driftChoices: [1], alphaChoices: [0.01, 0.05, 0.1], showTheory: true, showExact: true },
      { driftChoices: [1], nChoices: [43], showTheory: true, showExact: true },
      null,
      null,
    ];
    const expectedInsights = [
      null,
      { id: 'false-alarms', gate: { revealAfterChecks: 1000 } },
      { id: 'missed', gate: { revealAfterChecks: 1000 } },
      { id: 'drift-size', gate: { revealAfterEachValue: { of: 'drift', k: 3, min: 100 } } },
      { id: 'more-packs', gate: { revealAfterEachValue: { of: 'n', k: 3, min: 100 } } },
      { id: 'alpha-beta', gate: { revealAfterEachValue: { of: 'alpha', k: 3, min: 100 } } },
      { id: 'plan-n', gate: { revealAfterChecks: 1000 } },
      null,
      null,
    ];
    // Blocks that may name a term: the step's insight and the blocks it reveals.
    const afterInsight = (step) => step.blocks.filter((b) => b.type !== 'insight' && b.afterInsight == null);
    for (const lang of LANGS) {
      const steps = lesson[lang].steps;
      assertEqual(steps.length, 9, `${lang} step count`);
      const sims = steps.map((st) => st.blocks.find((b) => b.type === 'simulation') || null);
      assertDeepEqual(sims.map((b) => b && b.widget),
        [null, 'test-errors', 'test-errors', 'test-errors', 'test-errors', 'test-errors', 'test-errors', null, null],
        `${lang}: widgets`);
      sims.forEach((b, i) => { if (b) assertDeepEqual(b.params, expectedParams[i], `${lang}: step ${i} params`); });
      const insights = steps.map((st) => st.blocks.find((b) => b.type === 'insight') || null);
      insights.forEach((b, i) => {
        const want = expectedInsights[i];
        if (!want) { assertEqual(b, null, `${lang}: step ${i} has no insight`); return; }
        assertEqual(b.id, want.id, `${lang}: step ${i} insight id`);
        const gate = Object.fromEntries(Object.entries(b).filter(([k]) => k.startsWith('revealAfter')));
        assertDeepEqual(gate, want.gate, `${lang}: step ${i} gate`);
      });
      const definitions = (i) => steps[i].blocks.filter((b) => b.type === 'definition');
      assertTrue(definitions(1).some((b) => b.glossary === 'fehler-erster-art'), `${lang}: step 1 fehler-erster-art`);
      assertTrue(definitions(2).some((b) => b.glossary === 'fehler-zweiter-art'), `${lang}: step 2 fehler-zweiter-art`);
      assertTrue(definitions(2).some((b) => b.glossary === 'power'), `${lang}: step 2 power`);
      assertTrue(definitions(6).some((b) => (b.formula || '').includes('z_{1-\\beta}')), `${lang}: step 6 sample-size formula`);
      assertDeepEqual(strings(steps[0]).filter((x) => typeOne.test(x)), [], `${lang}: step 0 names no type I error`);
      for (const i of [0, 1]) {
        assertDeepEqual(strings(steps[i]).filter((x) => typeTwo.test(x)), [], `${lang}: step ${i} names no type II error`);
      }
      assertDeepEqual(strings(afterInsight(steps[1])).filter((x) => typeOne.test(x)), [],
        `${lang}: step 1 names the type I error only after its insight`);
      assertDeepEqual(strings(afterInsight(steps[2])).filter((x) => typeTwo.test(x)), [],
        `${lang}: step 2 names the type II error only after its insight`);
      const all = strings(lesson[lang]);
      assertDeepEqual(all.filter((x) => /Ablehnungsbereich|rejection region/i.test(x)), [], `${lang}: no rejection region`);
      // Distractors may state the misreading; everything else must not.
      const wrongOptions = blocksOf(lesson, lang).filter((b) => b.type === 'quiz')
        .flatMap((q) => q.options.filter((o) => !o.correct));
      const wrongTexts = new Set(strings(wrongOptions));
      assertDeepEqual(all.filter((x) => misreading.test(x) && !wrongTexts.has(x)), [],
        `${lang}: no proof claim and no β = 1 − α outside wrong options`);
    }
    assertDeepEqual(quizIds(lesson), ['q-count', 'q-miss', 'q-power', 'q-help']);
    const correctAt = lesson.de.steps[7].blocks.filter((b) => b.type === 'quiz')
      .map((q) => q.options.findIndex((o) => o.correct));
    assertDeepEqual(correctAt, [2, 0, 1, 2], 'correct option positions');
  });
});
