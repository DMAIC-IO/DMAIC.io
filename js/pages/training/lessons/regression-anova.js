/**
 * D.Mike — Lesson "The regression ANOVA table" (regression-anova.js)
 *
 * Twelve steps on lesson 3's data (height against shoe size of 17 people, and
 * the window 170–180 cm with 6 of them): what R² chance produces when the shoe
 * sizes are shuffled -> with few points chance reaches more -> degrees of
 * freedom -> mean squares -> F -> F under the null hypothesis, simulated and as
 * the F distribution -> p and the decision -> R²(adj) -> the coefficients table
 * with t² = F -> the whole output in the regression module's labels -> quiz.
 * Answers lesson 3's outlook. Assumes the hypothesis test of the course
 * "Statistics basics". Browser-free: the static handbook imports this in Node.
 */

const SHUFFLE = 'shuffle-f';
const TABLE = 'anova-table';
const WINDOW = [170, 180];
const ALL_COLUMNS = ['ss', 'df', 'ms', 'f', 'p'];
const ALL_SUMMARY = ['s', 'r2', 'r2adj', 'r2pred'];

const F_DE = 'F = \\frac{MS_{Regression}}{MS_{Fehler}} = \\frac{SS_{Regression} / 1}{SS_{Fehler} / (n-2)}';
const F_EN = 'F = \\frac{MS_{regression}}{MS_{error}} = \\frac{SS_{regression} / 1}{SS_{error} / (n-2)}';
const MS_DE = 'MS = \\frac{SS}{DF}, \\qquad MS_{Fehler} = S^2';
const MS_EN = 'MS = \\frac{SS}{DF}, \\qquad MS_{error} = S^2';
const R2ADJ_DE = 'R^2_{korr} = 1 - \\frac{MS_{Fehler}}{MS_{Gesamt}} = 1 - \\frac{SS_{Fehler} / (n-2)}{SS_{Gesamt} / (n-1)}';
const R2ADJ_EN = 'R^2_{adj} = 1 - \\frac{MS_{error}}{MS_{total}} = 1 - \\frac{SS_{error} / (n-2)}{SS_{total} / (n-1)}';
const SE_B = 'SE_b = \\frac{S}{\\sqrt{\\sum (x_i - \\bar{x})^2}}, \\qquad t = \\frac{b}{SE_b}';

const params = {
  shuffleR2: { statistic: 'r2' },
  shuffleR2Window: { statistic: 'r2', window: WINDOW },
  df: { columns: ['ss', 'df'], highlight: 'df', window: WINDOW },
  ms: { columns: ['ss', 'df', 'ms'], highlight: 'ms', sRow: true, window: WINDOW },
  f: { columns: ['ss', 'df', 'ms', 'f'], highlight: 'f', window: WINDOW },
  shuffleF: { statistic: 'f', window: WINDOW, curve: true },
  p: { columns: ALL_COLUMNS, highlight: 'p', window: WINDOW },
  r2adj: { columns: ALL_COLUMNS, summary: ALL_SUMMARY, highlight: 'summary', window: WINDOW },
  coefficients: { coefficients: true, tSquared: true, highlight: 'coefficients', window: WINDOW },
  output: { layout: 'module', columns: ALL_COLUMNS, summary: ALL_SUMMARY, coefficients: true },
};

const gates = {
  shuffle: { revealAfterSamples: 1000 },
  shuffleBoth: { revealAfterEachValue: { of: 'shuffled', k: 2, min: 1000 } },
  seenBoth: { revealAfterEachValue: { of: 'dataset', k: 2, min: 1 } },
};

export default {
  id: 'regression-anova',
  de: {
    title: 'Die Varianztabelle der Regression',
    summary: 'Woher DF, MS, F und p in der Regressionsausgabe kommen.',
    steps: [
      {
        title: 'Die Ausgangsfrage',
        blocks: [
          { type: 'paragraph', content: 'Die Gerade erklärt 83 % der Streuung der Schuhgrößen. Aber auch wenn Körpergröße und Schuhgröße gar nichts miteinander zu tun hätten, würde eine Gerade durch 17 zufällige Punkte etwas erklären – ganz waagrecht liegt sie fast nie.' },
          { type: 'paragraph', content: 'Wie viel erklärt der Zufall allein? Die Frage kennst du aus der Lektion „Die Idee des Hypothesentests“ im Kurs „Statistik-Grundlagen“: Dort haben wir angenommen, dass sich nichts geändert hat, und nachgesehen, wie oft der Zufall so weit abweicht wie die Messung. Genau so gehen wir hier vor.' },
        ],
      },
      {
        title: 'Angenommen, es gibt keinen Zusammenhang',
        blocks: [
          { type: 'paragraph', content: 'Wenn die Körpergröße nichts über die Schuhgröße verrät, ist es egal, wer welche Schuhgröße hat. Also verteilen wir die 17 Schuhgrößen zufällig neu auf die 17 Personen, legen die Gerade hindurch und notieren ihr $R^2$. Das ist die {{term:nullhypothese|Nullhypothese}} „In Wahrheit ist die Steigung 0“, durchgespielt als {{term:permutationstest|Permutationstest}}.' },
          { type: 'paragraph', content: 'Mische mindestens 1000-mal. Links siehst du die letzte Mischung mit ihrer Geraden, rechts sammelt das Histogramm alle $R^2$.' },
          { type: 'simulation', widget: SHUFFLE, params: params.shuffleR2 },
          { type: 'insight', id: 'chance-r2', ...gates.shuffle, paragraphs: [
            'Die Geraden durch gemischte Daten liegen fast flach. Sie erklären meist nur wenige Prozent, selten mehr als 25 %.',
            'Die echten Daten mit 0,83 erreicht keine einzige Mischung. Mit 17 Personen ist ein so großes $R^2$ kein Zufall.',
          ] },
        ],
      },
      {
        title: 'Mit wenigen Punkten',
        blocks: [
          { type: 'paragraph', content: 'In Lektion 3 hatten nur 6 Personen zwischen 170 und 180 cm noch $R^2 = 0{,}58$. Schalte auf „nur 170–180 cm“ um und mische auch dort mindestens 1000-mal.' },
          { type: 'simulation', widget: SHUFFLE, params: params.shuffleR2Window },
          { type: 'insight', id: 'few-points', ...gates.shuffleBoth, paragraphs: [
            'Mit 6 Punkten erreicht der Zufall allein 0,58 in etwa jeder achten Mischung – rund 12 %. Bei so wenigen Punkten kippt eine Gerade leicht in eine Richtung.',
            '$R^2$ allein sagt also nicht, ob ein Zusammenhang echt ist; es kommt auch darauf an, wie viele Punkte dahinterstehen. Wir brauchen ein Maß, das die Zahl der Punkte berücksichtigt.',
          ] },
        ],
      },
      {
        title: 'Freiheitsgrade',
        blocks: [
          { type: 'paragraph', content: 'Die Tabelle zeigt die Zerlegung aus Lektion 3: SS Gesamt = SS Regression + SS Fehler. Neu ist die Spalte DF, die {{term:freiheitsgrade|Freiheitsgrade}}.' },
          { type: 'paragraph', content: 'Die 17 Abweichungen $y_i - \\bar{y}$ summieren sich immer zu 0. Kennt man 16 davon, steht die letzte fest: SS Gesamt hat 16 Freiheitsgrade – das $n - 1$ aus der Lektion „Streuung und Verteilungen“. Die Gerade braucht zusätzlich eine Zahl aus den Daten, die Steigung. Das ist 1 Freiheitsgrad für die Regression; für den Fehler bleiben 15. Daher teilt $S$ durch $n - 2$.' },
          { type: 'paragraph', content: 'Schalte zwischen allen 17 Personen und dem schmalen Bereich um.' },
          { type: 'simulation', widget: TABLE, params: params.df },
          { type: 'insight', id: 'df', ...gates.seenBoth, paragraphs: [
            'Die Freiheitsgrade addieren sich wie die Summen der Quadrate: 1 + 15 = 16, im schmalen Bereich 1 + 4 = 5.',
            'Mit 6 Punkten bleiben für den Fehler nur 4 Freiheitsgrade – nur 4 unabhängige Hinweise darauf, wie stark die Punkte um die Gerade streuen.',
          ] },
        ],
      },
      {
        title: 'Mittlere Quadrate',
        blocks: [
          { type: 'paragraph', content: 'Teilt man jede Summe der Quadrate durch ihre Freiheitsgrade, erhält man das mittlere Quadrat MS: die Streuung je Freiheitsgrad.' },
          { type: 'definition', term: 'Mittleres Quadrat', formula: MS_DE },
          { type: 'simulation', widget: TABLE, params: params.ms },
          { type: 'insight', id: 'ms', ...gates.seenBoth, paragraphs: [
            'MS Fehler ist 1,52 – genau $S^2$, denn $S = 1{,}23$ aus Lektion 3 ist die Wurzel daraus. MS Regression ist 110,7: so viel Streuung erklärt die Gerade mit ihrem einen Freiheitsgrad.',
            'Im schmalen Bereich ist MS Regression nur 3,2. Die Körpergrößen streuen dort kaum, also kann die Gerade auch wenig erklären.',
          ] },
        ],
      },
      {
        title: 'Die F-Statistik',
        blocks: [
          { type: 'paragraph', content: 'Jetzt lassen sich beide Teile vergleichen: die erklärte Streuung je Freiheitsgrad mit dem Rauschen je Freiheitsgrad. Ihr Verhältnis heißt F.' },
          { type: 'definition', term: 'F-Statistik', formula: F_DE },
          { type: 'paragraph', content: 'Verriete die Körpergröße nichts, wäre die erklärte Streuung je Freiheitsgrad etwa so groß wie das Rauschen – F läge im Mittel um 1.' },
          { type: 'simulation', widget: TABLE, params: params.f },
          { type: 'insight', id: 'f', ...gates.seenBoth, paragraphs: [
            'Bei allen 17 Personen ist F = 72,8: Die Gerade erklärt je Freiheitsgrad das 73-Fache des Rauschens. Im schmalen Bereich ist F = 5,6.',
            '72,8 ist weit über 1, 5,6 schon weniger. Aber wie weit ist „weit“? Das klärt der nächste Schritt.',
          ] },
        ],
      },
      {
        title: 'F unter der Nullhypothese',
        blocks: [
          { type: 'paragraph', content: 'Wir mischen wieder, notieren diesmal aber F. Mische für beide Datensätze mindestens 1000-mal und schalte dann die {{term:f-verteilung|F-Verteilung}} dazu.' },
          { type: 'simulation', widget: SHUFFLE, params: params.shuffleF },
          { type: 'insight', id: 'f-null', ...gates.shuffleBoth, paragraphs: [
            'Unter der Nullhypothese liegt F bei 17 Personen fast immer unter 4,5; die beobachteten 72,8 erreicht keine Mischung. Bei 6 Personen ist F mindestens 5,6 in rund 12 % der Mischungen.',
            'Die Kurve F(1, n − 2) beschreibt den Stapel ohne Mischen, wenn man normalverteilte Residuen annimmt. Bei 17 Punkten passt sie gut; bei 6 Punkten mit ganzen Schuhgrößen gibt sie 7,7 % statt 12 % – eine Näherung. Beide Werte liegen über 5 %.',
          ] },
        ],
      },
      {
        title: 'p-Wert und Entscheidung',
        blocks: [
          { type: 'paragraph', content: 'Die Fläche der F-Verteilung rechts vom beobachteten F ist der {{term:p-wert|p-Wert}}. Wie in der Lektion zum Hypothesentest vergleichen wir ihn mit dem {{term:signifikanzniveau|Signifikanzniveau}} α = 5 %.' },
          { type: 'simulation', widget: TABLE, params: params.p },
          { type: 'insight', id: 'p', ...gates.seenBoth, paragraphs: [
            'Bei 17 Personen ist p etwa 0,0000004 – die Tabelle zeigt „< 0,0001“. Der Zusammenhang ist signifikant. Im schmalen Bereich ist p = 0,077: nicht signifikant bei 5 %, obwohl $R^2 = 0{,}58$ ist.',
            'Derselbe Zusammenhang, verschieden starke Belege: Ob ein Ergebnis signifikant ist, hängt von der Zahl der Punkte ab, nicht nur von $R^2$.',
          ] },
          { type: 'note', content: 'p ist weder die Stärke des Zusammenhangs – das ist $R^2$ – noch die Wahrscheinlichkeit, dass die Nullhypothese stimmt. Mehr dazu in der Lektion zum Hypothesentest unter „Was der p-Wert nicht sagt“.' },
        ],
      },
      {
        title: 'R²(korr)',
        blocks: [
          { type: 'paragraph', content: '$R^2$ teilt Summen der Quadrate. Nimmt man stattdessen die mittleren Quadrate, also je Freiheitsgrad, erhält man das {{term:adjustiertes-r-quadrat|korrigierte Bestimmtheitsmaß}} $R^2_{korr}$.' },
          { type: 'definition', term: 'Korrigiertes Bestimmtheitsmaß', formula: R2ADJ_DE },
          { type: 'simulation', widget: TABLE, params: params.r2adj },
          { type: 'insight', id: 'r2adj', ...gates.seenBoth, paragraphs: [
            'Bei 17 Personen ist R²(korr) = 0,818 statt 0,829 – fast gleich. Im schmalen Bereich fällt es von 0,584 auf 0,481.',
            'R²(korr) bestraft wenige Punkte, weil der Fehler dann nur wenige Freiheitsgrade hat. Es ist nie größer als $R^2$.',
          ] },
          { type: 'note', content: 'R²(prog) fragt, wie gut die Gerade Punkte vorhersagt, mit denen sie nicht berechnet wurde: Man lässt jeden Punkt einmal weg. Bei 17 Personen ist es 0,792, im schmalen Bereich nur 0,038. Das Modul Regression zeigt es; hergeleitet wird es hier nicht.' },
        ],
      },
      {
        title: 'Die Koeffiziententabelle',
        blocks: [
          { type: 'paragraph', content: 'Die Regressionsausgabe prüft auch jeden Koeffizienten einzeln. Der {{term:standardfehler|Standardfehler}} SE sagt, wie stark die Steigung von Stichprobe zu Stichprobe schwanken würde. Je breiter die x-Werte streuen, desto genauer ist sie bestimmt – derselbe Effekt wie beim schmalen Bereich in Lektion 3.' },
          { type: 'definition', term: 'Standardfehler und t-Wert der Steigung', formula: SE_B },
          { type: 'simulation', widget: TABLE, params: params.coefficients },
          { type: 'insight', id: 't', ...gates.seenBoth, paragraphs: [
            'Für die Steigung ist t = 0,27094 / 0,03175 = 8,53, und $8{,}53^2 = 72{,}8$ – genau F, mit demselben p. Bei einer einzigen Einflussgröße sind der t-Test der Steigung und der F-Test derselbe Test.',
            'Die Konstante hat p = 0,31. Sie prüft, ob die Gerade bei 0 cm Körpergröße durch Schuhgröße 0 geht – eine Frage, die niemand stellt.',
          ] },
        ],
      },
      {
        title: 'Die ganze Ausgabe',
        blocks: [
          { type: 'paragraph', content: 'So sieht dieselbe Rechnung im Modul Regression aus: Modellgüte, Varianztabelle und Koeffizienten, mit den Beschriftungen des Moduls. Lädst du dort dieselben 17 Personen, erscheinen dieselben Zahlen.' },
          { type: 'simulation', widget: TABLE, params: params.output },
          { type: 'paragraph', content: 'Manche Begriffe heißen im Modul anders: SS Fehler steht dort in der Zeile „Residuen“, $S$ heißt „Std.-Fehler“ und R²(korr) „Adj. R²“. Die Zuordnung steht unter der Tabelle.' },
        ],
      },
      {
        title: 'Quiz',
        blocks: [
          { type: 'quiz', id: 'q-df', question: 'Warum hat der Fehler bei 17 Personen nur 15 Freiheitsgrade?', options: [
            { text: 'Weil zwei Personen Ausreißer sind.', correct: false, feedback: 'Ausreißer verändern keine Freiheitsgrade. Es geht um die Zahlen, die die Gerade aus den Daten braucht.' },
            { text: 'Weil die Gerade zwei Zahlen aus den Daten braucht: Konstante und Steigung.', correct: true, feedback: 'Genau: $n - 2 = 15$. Einer geht schon an den Mittelwert (Gesamt: 16), einer an die Steigung (Regression: 1).' },
            { text: 'Weil man immer 2 abzieht, damit S größer wird.', correct: false, feedback: 'Die 2 ist keine Vorsichtsregel, sondern die Zahl der geschätzten Koeffizienten.' },
          ] },
          { type: 'quiz', id: 'q-p', question: 'Bei 6 Personen ist $R^2 = 0{,}58$ und p = 0,077. Was folgt bei α = 5 %?', options: [
            { text: 'Es gibt keinen Zusammenhang zwischen Körper- und Schuhgröße.', correct: false, feedback: 'Ein nicht signifikantes Ergebnis beweist nicht, dass es keinen Zusammenhang gibt. Die Daten reichen nur nicht als Beleg.' },
            { text: 'Der Zusammenhang ist schwach, weil p groß ist.', correct: false, feedback: 'Die Stärke misst $R^2$, nicht p. Mit 17 Personen wäre derselbe Zusammenhang hoch signifikant.' },
            { text: 'Mit 6 Punkten könnte ein so großes $R^2$ gut Zufall sein; als Beleg reicht es nicht.', correct: true, feedback: 'Genau: p über 5 % heißt „nicht genug Belege“, nicht „kein Zusammenhang“.' },
          ] },
          { type: 'quiz', id: 'q-t', question: 'Für die Steigung ist t = 8,53. Wie groß ist F in der Varianztabelle?', options: [
            { text: '72,8', correct: true, feedback: 'Genau: Bei einer Einflussgröße gilt $t^2 = F$, und beide Tests haben denselben p-Wert.' },
            { text: '8,53', correct: false, feedback: 'F ist nicht t, sondern $t^2$.' },
            { text: '2,92', correct: false, feedback: 'Das wäre die Wurzel aus t. Es gilt $F = t^2$.' },
          ] },
          { type: 'quiz', id: 'q-adj', question: 'Wann liegt R²(korr) deutlich unter $R^2$?', options: [
            { text: 'Wenn die Gerade steil ist.', correct: false, feedback: 'Die Steigung spielt keine Rolle. R²(korr) hängt von den Freiheitsgraden ab.' },
            { text: 'Wenn es wenige Punkte gibt und der Fehler nur wenige Freiheitsgrade hat.', correct: true, feedback: 'Genau: Bei 17 Personen 0,818 statt 0,829, bei 6 Personen 0,481 statt 0,584.' },
            { text: 'Nie – beide sind immer gleich.', correct: false, feedback: 'Gleich sind sie nur, wenn die Gerade nichts übrig lässt. Sonst ist R²(korr) kleiner.' },
          ] },
        ],
      },
    ],
  },
  en: {
    title: 'The regression ANOVA table',
    summary: 'Where DF, MS, F and p in the regression output come from.',
    steps: [
      {
        title: 'The starting question',
        blocks: [
          { type: 'paragraph', content: 'The line explains 83 % of the variation in shoe sizes. But even if height and shoe size had nothing to do with each other, a line through 17 random points would explain something – it is almost never exactly flat.' },
          { type: 'paragraph', content: 'How much does chance explain on its own? You know the question from the lesson “The idea of a hypothesis test” in the course “Statistics basics”: there we assumed nothing had changed and checked how often chance deviates as far as the measurement. We do exactly that here.' },
        ],
      },
      {
        title: 'Suppose there is no relationship',
        blocks: [
          { type: 'paragraph', content: 'If height tells nothing about shoe size, it does not matter who has which shoe size. So we hand the 17 shoe sizes out to the 17 people at random, fit the line and note its $R^2$. This is the {{term:nullhypothese|null hypothesis}} “the true slope is 0”, played out as a {{term:permutationstest|permutation test}}.' },
          { type: 'paragraph', content: 'Shuffle at least 1000 times. On the left you see the last shuffle with its line, on the right the histogram collects every $R^2$.' },
          { type: 'simulation', widget: SHUFFLE, params: params.shuffleR2 },
          { type: 'insight', id: 'chance-r2', ...gates.shuffle, paragraphs: [
            'The lines through shuffled data are almost flat. They mostly explain only a few percent, rarely more than 25 %.',
            'Not a single shuffle reaches the real data’s 0.83. With 17 people an R² that large is not chance.',
          ] },
        ],
      },
      {
        title: 'With few points',
        blocks: [
          { type: 'paragraph', content: 'In lesson 3, only 6 people between 170 and 180 cm still had $R^2 = 0.58$. Switch to “only 170–180 cm” and shuffle at least 1000 times there too.' },
          { type: 'simulation', widget: SHUFFLE, params: params.shuffleR2Window },
          { type: 'insight', id: 'few-points', ...gates.shuffleBoth, paragraphs: [
            'With 6 points chance alone reaches 0.58 in about one shuffle in eight – roughly 12 %. With so few points a line easily tips one way.',
            'So $R^2$ alone does not say whether a relationship is real; it also matters how many points stand behind it. We need a measure that takes the number of points into account.',
          ] },
        ],
      },
      {
        title: 'Degrees of freedom',
        blocks: [
          { type: 'paragraph', content: 'The table shows the split from lesson 3: SS total = SS regression + SS error. New is the column DF, the {{term:freiheitsgrade|degrees of freedom}}.' },
          { type: 'paragraph', content: 'The 17 deviations $y_i - \\bar{y}$ always add up to 0. Know 16 of them and the last one is fixed: SS total has 16 degrees of freedom – the $n - 1$ from the lesson “Variation and distributions”. The line needs one more number from the data, the slope. That is 1 degree of freedom for the regression; 15 are left for the error. That is why $S$ divides by $n - 2$.' },
          { type: 'paragraph', content: 'Switch between all 17 people and the narrow range.' },
          { type: 'simulation', widget: TABLE, params: params.df },
          { type: 'insight', id: 'df', ...gates.seenBoth, paragraphs: [
            'The degrees of freedom add up like the sums of squares: 1 + 15 = 16, in the narrow range 1 + 4 = 5.',
            'With 6 points only 4 degrees of freedom are left for the error – only 4 independent clues to how widely the points scatter around the line.',
          ] },
        ],
      },
      {
        title: 'Mean squares',
        blocks: [
          { type: 'paragraph', content: 'Divide each sum of squares by its degrees of freedom and you get the mean square MS: the variation per degree of freedom.' },
          { type: 'definition', term: 'Mean square', formula: MS_EN },
          { type: 'simulation', widget: TABLE, params: params.ms },
          { type: 'insight', id: 'ms', ...gates.seenBoth, paragraphs: [
            'MS error is 1.52 – exactly $S^2$, since $S = 1.23$ from lesson 3 is its square root. MS regression is 110.7: that much variation the line explains with its one degree of freedom.',
            'In the narrow range MS regression is only 3.2. Heights barely vary there, so the line can explain little.',
          ] },
        ],
      },
      {
        title: 'The F statistic',
        blocks: [
          { type: 'paragraph', content: 'Now both parts can be compared: the explained variation per degree of freedom against the noise per degree of freedom. Their ratio is called F.' },
          { type: 'definition', term: 'F statistic', formula: F_EN },
          { type: 'paragraph', content: 'If height told nothing, the explained variation per degree of freedom would be about as large as the noise – F would be around 1 on average.' },
          { type: 'simulation', widget: TABLE, params: params.f },
          { type: 'insight', id: 'f', ...gates.seenBoth, paragraphs: [
            'For all 17 people F = 72.8: per degree of freedom the line explains 73 times the noise. In the narrow range F = 5.6.',
            '72.8 is far above 1, 5.6 less so. But how far is “far”? The next step settles that.',
          ] },
        ],
      },
      {
        title: 'F under the null hypothesis',
        blocks: [
          { type: 'paragraph', content: 'We shuffle again, but this time note F. Shuffle at least 1000 times for both datasets, then switch on the {{term:f-verteilung|F distribution}}.' },
          { type: 'simulation', widget: SHUFFLE, params: params.shuffleF },
          { type: 'insight', id: 'f-null', ...gates.shuffleBoth, paragraphs: [
            'Under the null hypothesis F for 17 people is almost always below 4.5; no shuffle reaches the observed 72.8. For 6 people F is at least 5.6 in about 12 % of shuffles.',
            'The curve F(1, n − 2) describes the pile without shuffling, assuming normally distributed residuals. For 17 points it fits well; for 6 points with whole shoe sizes it gives 7.7 % instead of 12 % – an approximation. Both are above 5 %.',
          ] },
        ],
      },
      {
        title: 'p-value and decision',
        blocks: [
          { type: 'paragraph', content: 'The area under the F distribution to the right of the observed F is the {{term:p-wert|p-value}}. As in the lesson on the hypothesis test, we compare it with the {{term:signifikanzniveau|significance level}} α = 5 %.' },
          { type: 'simulation', widget: TABLE, params: params.p },
          { type: 'insight', id: 'p', ...gates.seenBoth, paragraphs: [
            'For 17 people p is about 0.0000004 – the table shows “< 0.0001”. The relationship is significant. In the narrow range p = 0.077: not significant at 5 %, although $R^2 = 0.58$.',
            'Same relationship, different strength of evidence: whether a result is significant depends on the number of points, not only on $R^2$.',
          ] },
          { type: 'note', content: 'p is neither the strength of the relationship – that is $R^2$ – nor the probability that the null hypothesis is true. More in the lesson on the hypothesis test under “What the p-value does not say”.' },
        ],
      },
      {
        title: 'R²(adj)',
        blocks: [
          { type: 'paragraph', content: '$R^2$ divides sums of squares. Take the mean squares instead, i.e. per degree of freedom, and you get the {{term:adjustiertes-r-quadrat|adjusted coefficient of determination}} $R^2_{adj}$.' },
          { type: 'definition', term: 'Adjusted coefficient of determination', formula: R2ADJ_EN },
          { type: 'simulation', widget: TABLE, params: params.r2adj },
          { type: 'insight', id: 'r2adj', ...gates.seenBoth, paragraphs: [
            'For 17 people R²(adj) = 0.818 instead of 0.829 – almost the same. In the narrow range it drops from 0.584 to 0.481.',
            'R²(adj) penalises few points, because the error then has few degrees of freedom. It is never larger than $R^2$.',
          ] },
          { type: 'note', content: 'R²(pred) asks how well the line predicts points it was not fitted on: each point is left out once. For 17 people it is 0.792, in the narrow range only 0.038. The Regression module shows it; it is not derived here.' },
        ],
      },
      {
        title: 'The coefficients table',
        blocks: [
          { type: 'paragraph', content: 'The regression output also tests each coefficient on its own. The {{term:standardfehler|standard error}} SE says how much the slope would vary from sample to sample. The more widely the x values spread, the more precisely it is pinned down – the same effect as the narrow range in lesson 3.' },
          { type: 'definition', term: 'Standard error and t-value of the slope', formula: SE_B },
          { type: 'simulation', widget: TABLE, params: params.coefficients },
          { type: 'insight', id: 't', ...gates.seenBoth, paragraphs: [
            'For the slope t = 0.27094 / 0.03175 = 8.53, and $8.53^2 = 72.8$ – exactly F, with the same p. With a single predictor the t test of the slope and the F test are the same test.',
            'The constant has p = 0.31. It tests whether the line passes through shoe size 0 at a height of 0 cm – a question nobody asks.',
          ] },
        ],
      },
      {
        title: 'The whole output',
        blocks: [
          { type: 'paragraph', content: 'This is the same calculation as the Regression module shows it: model fit, ANOVA table and coefficients, with the module’s labels. Load the same 17 people there and the same numbers appear.' },
          { type: 'simulation', widget: TABLE, params: params.output },
          { type: 'paragraph', content: 'Some terms have other names in the module: SS error sits in the row “Residuals”, $S$ is called “Std. Error” and R²(adj) “Adj. R²”. The mapping is below the table.' },
        ],
      },
      {
        title: 'Quiz',
        blocks: [
          { type: 'quiz', id: 'q-df', question: 'Why does the error have only 15 degrees of freedom for 17 people?', options: [
            { text: 'Because two people are outliers.', correct: false, feedback: 'Outliers do not change degrees of freedom. It is about the numbers the line takes from the data.' },
            { text: 'Because the line needs two numbers from the data: constant and slope.', correct: true, feedback: 'Exactly: $n - 2 = 15$. One goes to the mean already (total: 16), one to the slope (regression: 1).' },
            { text: 'Because you always subtract 2 to make S larger.', correct: false, feedback: 'The 2 is not a safety rule but the number of estimated coefficients.' },
          ] },
          { type: 'quiz', id: 'q-p', question: 'For 6 people $R^2 = 0.58$ and p = 0.077. What follows at α = 5 %?', options: [
            { text: 'There is no relationship between height and shoe size.', correct: false, feedback: 'A non-significant result does not prove there is no relationship. The data are just not enough evidence.' },
            { text: 'The relationship is weak, because p is large.', correct: false, feedback: 'Strength is measured by $R^2$, not p. With 17 people the same relationship is highly significant.' },
            { text: 'With 6 points an R² that large could well be chance; it is not enough evidence.', correct: true, feedback: 'Exactly: p above 5 % means “not enough evidence”, not “no relationship”.' },
          ] },
          { type: 'quiz', id: 'q-t', question: 'For the slope t = 8.53. How large is F in the ANOVA table?', options: [
            { text: '72.8', correct: true, feedback: 'Exactly: with one predictor $t^2 = F$, and both tests have the same p-value.' },
            { text: '8.53', correct: false, feedback: 'F is not t but $t^2$.' },
            { text: '2.92', correct: false, feedback: 'That would be the square root of t. It is $F = t^2$.' },
          ] },
          { type: 'quiz', id: 'q-adj', question: 'When is R²(adj) clearly below $R^2$?', options: [
            { text: 'When the line is steep.', correct: false, feedback: 'The slope plays no part. R²(adj) depends on the degrees of freedom.' },
            { text: 'When there are few points and the error has only a few degrees of freedom.', correct: true, feedback: 'Exactly: for 17 people 0.818 instead of 0.829, for 6 people 0.481 instead of 0.584.' },
            { text: 'Never – both are always the same.', correct: false, feedback: 'They are equal only when the line leaves nothing over. Otherwise R²(adj) is smaller.' },
          ] },
        ],
      },
    ],
  },
};
