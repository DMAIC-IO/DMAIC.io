/**
 * D.Mike — Course "Relationships" (relationships.js)
 *
 * Manifest. Lessons without `content` are shown as "in preparation".
 * Browser-free: the static handbook imports this in Node.
 */

import correlation from '../lessons/correlation.js';
import regression from '../lessons/regression.js';
import regressionFit from '../lessons/regression-fit.js';
import regressionAnova from '../lessons/regression-anova.js';

export default {
  id: 'relationships',
  de: {
    title: 'Zusammenhänge',
    summary: 'Wann zwei Größen zusammenhängen, wie stark – und was das nicht beweist.',
  },
  en: {
    title: 'Relationships',
    summary: 'When two quantities are related, how strongly – and what that does not prove.',
  },
  lessons: [
    {
      id: 'correlation',
      de: { title: 'Wie der Korrelationskoeffizient entsteht', summary: 'Aus einer Punktwolke Schritt für Schritt zur Zahl r.' },
      en: { title: 'How the correlation coefficient comes about', summary: 'From a scatter of points to the number r, step by step.' },
      prerequisites: [],
      content: correlation,
    },
    {
      id: 'regression',
      de: { title: 'Die Regressionsgerade: kleinste Quadrate', summary: 'Welche Gerade am besten durch die Punktwolke passt – und warum.' },
      en: { title: 'The regression line: least squares', summary: 'Which line fits the scatter best – and why.' },
      prerequisites: ['correlation'],
      content: regression,
    },
    {
      id: 'regression-fit',
      de: { title: 'Wie gut ist die Gerade? R² und Residuen', summary: 'Was die Gerade erklärt und was übrig bleibt.' },
      en: { title: 'How good is the line? R² and residuals', summary: 'What the line explains and what is left over.' },
      prerequisites: ['regression'],
      content: regressionFit,
    },
    {
      id: 'regression-anova',
      de: { title: 'Die Varianztabelle der Regression', summary: 'Woher DF, MS, F und p in der Regressionsausgabe kommen.' },
      en: { title: 'The regression ANOVA table', summary: 'Where DF, MS, F and p in the regression output come from.' },
      prerequisites: ['regression-fit'],
      content: regressionAnova,
    },
  ],
};
