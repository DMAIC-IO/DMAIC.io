/**
 * D.Mike — Lesson "How good is the line? R² and residuals" (regression-fit.js)
 *
 * Eleven steps on the picture of lessons 1 and 2 (height against shoe size of
 * 17 people, same axes): guessing without the line (ȳ for everyone, SS total)
 * -> guessing with it (SS error) -> the split SS total = SS regression +
 * SS error -> R², largest for the least-squares line -> R² = r² -> the typical
 * miss S -> the residual plot -> patterns R² hides -> R² depends on the x range.
 * Answers lesson 2's outlook; lesson 4 (the ANOVA table) follows.
 * Browser-free: the static handbook imports this in Node.
 */

const PLOT = 'fit-plot';

const SPLIT_POINT = 'y_i-\\bar{y} = (\\hat{y}_i-\\bar{y}) + (y_i-\\hat{y}_i)';
const SPLIT_DE = 'SS_{Gesamt} = SS_{Regression} + SS_{Fehler}';
const SPLIT_EN = 'SS_{total} = SS_{regression} + SS_{error}';
const R2_DE = 'R^2 = \\frac{SS_{Regression}}{SS_{Gesamt}} = 1 - \\frac{SS_{Fehler}}{SS_{Gesamt}}';
const R2_EN = 'R^2 = \\frac{SS_{regression}}{SS_{total}} = 1 - \\frac{SS_{error}}{SS_{total}}';
const S_DE = 'S = \\sqrt{\\frac{SS_{Fehler}}{n-2}}';
const S_EN = 'S = \\sqrt{\\frac{SS_{error}}{n-2}}';

const params = {
  without: { baseline: true, totalSquares: true, ssTable: true },
  withLine: { baseline: true, totalSquares: true, withLine: true, residualSquares: true, ssTable: true },
  split: { line: 'ls', decomposition: true, ssBar: true, ssTable: true },
  r2: { line: 'pivot', ssTable: true, r2: true },
  r2r: { line: 'ls', r2: true, rRow: true, reverseLine: true, presets: ['original', 'line-steep', 'line-flat', 'cloud'] },
  s: { line: 'ls', sRow: true, band: true },
  residualPlot: { line: 'ls', residuals: true, residualPlot: true },
  patterns: { line: 'ls', residuals: true, residualPlot: true, r2: true, drag: true, presets: ['original', 'curve', 'funnel', 'outlier'] },
  window: { line: 'ls', r2: true, xWindow: [170, 180] },
};

const gates = {
  without: { revealAfterEachValue: { of: 'showSquares', k: 1, min: 1 }, revealAfterChoices: 3 },
  withLine: { revealAfterEachValue: { of: 'withLine', k: 1, min: 1 } },
  split: { revealAfterChoices: 3 },
  r2: { revealAfterEachValue: { of: 'turn', k: 2, min: 1 } },
  r2r: { revealAfterEachValue: { of: 'preset', k: 3, min: 1 } },
  s: { revealAfterEachValue: { of: 'band', k: 1, min: 1 } },
  residualPlot: { revealAfterChoices: 3 },
  patterns: { revealAfterEachValue: { of: 'preset', k: 3, min: 1 } },
  window: { revealAfterEachValue: { of: 'window', k: 1, min: 1 } },
};

export default {
  id: 'regression-fit',
  de: {
    title: 'Wie gut ist die Gerade? R² und Residuen',
    summary: 'Was die Gerade erklärt und was übrig bleibt.',
    steps: [
      {
        title: 'Die Ausgangsfrage',
        blocks: [
          { type: 'paragraph', content: 'In der letzten Lektion hat die Kleinste-Quadrate-Gerade für 185 cm Schuhgröße 44,3 vorhergesagt. Aber wie gut ist diese Vorhersage?' },
          { type: 'paragraph', content: 'Um das zu beurteilen, brauchen wir einen Vergleich: Wie gut könnte man die Schuhgröße raten, wenn man die Körpergröße gar nicht kennt? Und wie viel besser wird es mit der Geraden?' },
        ],
      },
      {
        title: 'Raten ohne Gerade',
        blocks: [
          { type: 'paragraph', content: 'Wer die Körpergröße nicht kennt, rät am besten für jeden den Mittelwert $\\bar{y} = 41{,}7$. Die gestrichelte Linie zeigt diesen Tipp.' },
          { type: 'paragraph', content: 'Jeder Punkt weicht um $y_i - \\bar{y}$ davon ab. Wie in Lektion 2 wird jede Abweichung zur Seite eines Quadrats. Wähle Punkte aus und lass dir alle Quadrate zeigen.' },
          { type: 'simulation', widget: PLOT, params: params.without },
          { type: 'insight', id: 'total', ...gates.without, paragraphs: [
            'Die Fläche aller Quadrate ist $\\sum (y_i-\\bar{y})^2 = 133{,}5$ – dieselbe Summe wie im Nenner von $r$ in Lektion 1. Sie heißt SS Gesamt (SS für „sum of squares“).',
            'SS Gesamt misst, wie stark die Schuhgrößen insgesamt streuen. Diese Streuung wollen wir mit der Körpergröße erklären.',
          ] },
        ],
      },
      {
        title: 'Raten mit Gerade',
        blocks: [
          { type: 'paragraph', content: 'Jetzt kennen wir die Körpergröße und raten mit der Kleinste-Quadrate-Geraden. Übrig bleiben die {{term:residuen|Residuen}} $y_i - \\hat{y}_i$ und ihre Quadrate.' },
          { type: 'paragraph', content: 'Schalte „Mit Gerade“ ein und wieder aus und vergleiche die Flächen und die beiden Summen in der Tabelle.' },
          { type: 'simulation', widget: PLOT, params: params.withLine },
          { type: 'insight', id: 'shrink', ...gates.withLine, paragraphs: [
            'Mit der Geraden schrumpft die Fläche von 133,5 auf 22,8. Diese Restfläche heißt SS Fehler: die Streuung, die die Gerade nicht erklären kann.',
            'Der Rest ist viel kleiner als vorher – die Körpergröße verrät also viel über die Schuhgröße. Wie viel genau, sehen wir im nächsten Schritt.',
          ] },
        ],
      },
      {
        title: 'Die Zerlegung',
        blocks: [
          { type: 'paragraph', content: 'Wähle einen Punkt. Seine Abweichung vom Mittelwert zerfällt am Wert der Geraden $\\hat{y}_i$ in zwei Teile: den Teil, den die Gerade erklärt (von $\\bar{y}$ bis zur Geraden), und den Rest (von der Geraden bis zum Punkt).' },
          { type: 'simulation', widget: PLOT, params: params.split },
          { type: 'definition', term: 'Zerlegung eines Punkts', formula: SPLIT_POINT },
          { type: 'insight', id: 'split', ...gates.split, paragraphs: [
            'Für jeden Punkt addieren sich erklärter Teil und Rest zur ganzen Abweichung. Erstaunlich ist: Auch die quadrierten Summen addieren sich – $110{,}7 + 22{,}8 = 133{,}5$. Der Balken zeigt diese Aufteilung.',
            'Das gilt genau für die Kleinste-Quadrate-Gerade. Für jede andere Gerade passt die Rechnung nicht mehr auf.',
          ] },
          { type: 'definition', term: 'Zerlegung der Streuung', formula: SPLIT_DE },
        ],
      },
      {
        title: 'R²',
        blocks: [
          { type: 'paragraph', content: 'Der Anteil der erklärten Streuung an der ganzen Streuung ist eine Zahl zwischen 0 und 1. Sie heißt {{term:r-quadrat|Bestimmtheitsmaß}} $R^2$.' },
          { type: 'definition', term: 'Bestimmtheitsmaß', formula: R2_DE, glossary: 'r-quadrat' },
          { type: 'paragraph', content: 'Für unsere Daten ist $R^2 = 110{,}7 \\div 133{,}5 \\approx 0{,}83$: 83 % der Streuung der Schuhgrößen hängen mit der Körpergröße zusammen, 17 % bleiben unerklärt. Beide Formen der Formel ergeben dasselbe – aber nur für die Kleinste-Quadrate-Gerade.' },
          { type: 'paragraph', content: 'Drehe die Gerade um den Mittelpunkt und beobachte $R^2 = 1 - SS_{Fehler} / SS_{Gesamt}$. Bei Steigung 0 ist die Gerade genau die waagrechte Linie bei $\\bar{y}$ aus Schritt 2.' },
          { type: 'simulation', widget: PLOT, params: params.r2 },
          { type: 'insight', id: 'max', ...gates.r2, paragraphs: [
            'Bei Steigung 0 ist $R^2 = 0$: Die Gerade ist dann nicht besser als der Mittelwert. Je näher die Steigung an 0,271 kommt, desto größer wird $R^2$.',
            'Die Kleinste-Quadrate-Gerade hat das kleinste SS Fehler und damit das größte $R^2$ aller Geraden.',
          ] },
        ],
      },
      {
        title: 'R² = r²',
        blocks: [
          { type: 'paragraph', content: 'In Lektion 1 war $r = 0{,}9106$. Rechne nach: $0{,}9106^2 \\approx 0{,}829$ – genau $R^2$. Bei einer Geraden mit einem einzigen x ist das Bestimmtheitsmaß das Quadrat der {{term:korrelation|Korrelation}}.' },
          { type: 'paragraph', content: 'Probiere die Datensätze aus und schalte auch die Gerade für die Körpergröße aus der Schuhgröße ein.' },
          { type: 'simulation', widget: PLOT, params: params.r2r },
          { type: 'insight', id: 'square', ...gates.r2r, paragraphs: [
            'Bei „Linie steil“ und „Linie flach“ ist $R^2 = 1$, obwohl die Steigungen ganz verschieden sind: $R^2$ misst, wie gut die Punkte auf der Geraden liegen, nicht wie steil sie ist. Bei der „Wolke“ ist $R^2$ fast 0.',
            '$R^2$ hat keine Einheit, und es ist für die Umkehrgerade gleich groß – denn $r^2$ hängt nicht davon ab, welche Größe man vorhersagt. Ein Vorzeichen hat $R^2$ nicht: $r = -0{,}9$ ergibt ebenso $R^2 = 0{,}81$.',
          ] },
        ],
      },
      {
        title: 'Was übrig bleibt: S',
        blocks: [
          { type: 'paragraph', content: '$R^2$ ist ein Anteil. Wer wissen will, wie weit eine Vorhersage typischerweise danebenliegt, braucht eine Zahl in Schuhgrößen. Dafür teilt man SS Fehler durch $n - 2$ und zieht die Wurzel – wie bei der Standardabweichung.' },
          { type: 'definition', term: 'Standardfehler der Regression', formula: S_DE },
          { type: 'simulation', widget: PLOT, params: params.s },
          { type: 'insight', id: 'typical', ...gates.s, paragraphs: [
            'Hier ist $S \\approx 1{,}23$ Schuhgrößen. Ohne Gerade wäre der typische Fehler die Standardabweichung der Schuhgrößen, $s_y \\approx 2{,}89$. Die Gerade mehr als halbiert ihn.',
            'Im Band von $\\pm 2S$ um die Gerade liegen 16 der 17 Punkte: Die meisten Personen tragen höchstens etwa 2,5 Schuhgrößen mehr oder weniger, als die Gerade angibt.',
          ] },
          { type: 'note', content: 'Warum $n - 2$ und nicht $n - 1$? Die Gerade hat zwei Zahlen aus den Daten verbraucht, $a$ und $b$. Mehr dazu in der nächsten Lektion. Das Band ist kein Vorhersageintervall – das berücksichtigt zusätzlich, wie unsicher die Gerade selbst ist.' },
        ],
      },
      {
        title: 'Der Residuenplot',
        blocks: [
          { type: 'paragraph', content: 'Zwei Zahlen fassen die Gerade zusammen: $R^2$ und $S$. Was sie nicht zeigen, ist, wie die Reste verteilt sind. Dafür trägt man jedes Residuum über der Körpergröße ab – der {{term:residuenplot|Residuenplot}}.' },
          { type: 'paragraph', content: 'Wähle Punkte aus, im oberen Bild oder im Residuenplot. Der gewählte Punkt ist in beiden Bildern markiert.' },
          { type: 'simulation', widget: PLOT, params: params.residualPlot },
          { type: 'insight', id: 'no-pattern', ...gates.residualPlot, paragraphs: [
            'Die Residuen streuen ohne erkennbares Muster um die Nulllinie: mal darüber, mal darunter, links so breit wie rechts.',
            'So soll es aussehen. Die Gerade hat herausgeholt, was die Körpergröße erklären kann; was bleibt, ist Zufall.',
          ] },
        ],
      },
      {
        title: 'Muster in den Residuen',
        blocks: [
          { type: 'paragraph', content: 'Lade die anderen Datensätze und vergleiche $R^2$ mit dem Residuenplot. Du kannst auch Punkte ziehen.' },
          { type: 'simulation', widget: PLOT, params: params.patterns },
          { type: 'insight', id: 'patterns', ...gates.patterns, paragraphs: [
            '„Kurve“: $R^2$ ist sogar höher als beim Original, aber die Residuen bilden einen Bogen – außen unter, in der Mitte über der Nulllinie. Eine Gerade ist hier die falsche Form.',
            '„Trichter“: Die Residuen werden nach rechts immer breiter. Ein einziges $S$ beschreibt den Fehler dann schlecht – links ist er kleiner, rechts größer. „Ausreißer“: Ein Punkt hat ein riesiges Residuum und zieht die Gerade zu sich.',
          ] },
        ],
      },
      {
        title: 'Wo R² täuscht',
        blocks: [
          { type: 'paragraph', content: 'Angenommen, man hätte nur Personen zwischen 170 und 180 cm gemessen. Der Zusammenhang zwischen Körper- und Schuhgröße ist derselbe – aber was passiert mit $R^2$?' },
          { type: 'simulation', widget: PLOT, params: params.window },
          { type: 'insight', id: 'range', ...gates.window, paragraphs: [
            'Mit nur 6 Personen aus dem schmalen Bereich sinkt $R^2$ von 0,83 auf 0,58. Die Körpergrößen streuen dort kaum, also kann die Körpergröße auch wenig von der Streuung der Schuhgrößen erklären.',
            '$R^2$ hängt also nicht nur vom Zusammenhang ab, sondern auch davon, wie breit die x-Werte gestreut sind. Und wie $r$ beweist auch ein hohes $R^2$ keine Ursache: Die Schuhgröße macht niemanden groß.',
          ] },
          { type: 'note', content: 'Ausblick: 83 % erklärte Streuung bei 17 Personen – könnte das auch Zufall sein? Die nächste Lektion baut daraus die Varianztabelle der Regression mit Freiheitsgraden, F und p.' },
        ],
      },
      {
        title: 'Quiz',
        blocks: [
          { type: 'quiz', id: 'q-meaning', question: 'Für die 17 Personen ist $R^2 = 0{,}83$. Was heißt das?', options: [
            { text: '83 % der Punkte liegen genau auf der Geraden.', correct: false, feedback: 'Genau auf der Geraden liegt kaum ein Punkt. $R^2$ ist ein Anteil der Streuung, nicht der Punkte.' },
            { text: '83 % der Streuung der Schuhgrößen hängen mit der Körpergröße zusammen.', correct: true, feedback: 'Genau: $R^2 = SS_{Regression} / SS_{Gesamt}$, der erklärte Anteil der Streuung.' },
            { text: 'Die Gerade steigt um 0,83 Schuhgrößen pro cm.', correct: false, feedback: 'Die Steigung ist 0,271. $R^2$ sagt nichts über die Steilheit.' },
          ] },
          { type: 'quiz', id: 'q-negative', question: 'In anderen Daten ist $r = -0{,}9$. Wie groß ist $R^2$?', options: [
            { text: '$-0{,}81$', correct: false, feedback: 'Ein Quadrat ist nie negativ. $R^2$ ist ein Anteil zwischen 0 und 1.' },
            { text: '$-0{,}9$', correct: false, feedback: 'Das ist $r$ selbst. $R^2$ ist sein Quadrat.' },
            { text: '$0{,}81$', correct: true, feedback: 'Genau: $R^2 = r^2 = 0{,}81$. Das Vorzeichen von $r$ verrät die Richtung, $R^2$ nur die Stärke.' },
          ] },
          { type: 'quiz', id: 'q-s', question: 'Die Gerade hat $S \\approx 1{,}23$. In welcher Einheit ist das?', options: [
            { text: 'In Schuhgrößen – der typische Fehler einer Vorhersage', correct: true, feedback: 'Genau: $S$ hat die Einheit von $y$.' },
            { text: 'In Prozent der Streuung', correct: false, feedback: 'Das wäre $R^2$. $S$ ist ein Abstand in Schuhgrößen.' },
            { text: 'In cm Körpergröße', correct: false, feedback: 'Die Residuen werden senkrecht gemessen, also in der Einheit von $y$.' },
          ] },
          { type: 'quiz', id: 'q-bow', question: '$R^2$ ist 0,92, aber der Residuenplot zeigt einen deutlichen Bogen. Was folgt daraus?', options: [
            { text: 'Alles in Ordnung – $R^2$ ist hoch.', correct: false, feedback: 'Ein hohes $R^2$ sagt nicht, dass die Form stimmt. Der Bogen zeigt, dass die Gerade systematisch danebenliegt.' },
            { text: 'Die Daten haben Ausreißer.', correct: false, feedback: 'Ein Ausreißer zeigt sich als einzelnes großes Residuum, nicht als Bogen.' },
            { text: 'Eine Gerade ist die falsche Form; der Zusammenhang ist gekrümmt.', correct: true, feedback: 'Genau: Der Residuenplot zeigt, was $R^2$ verschweigt.' },
          ] },
        ],
      },
    ],
  },
  en: {
    title: 'How good is the line? R² and residuals',
    summary: 'What the line explains and what is left over.',
    steps: [
      {
        title: 'The starting question',
        blocks: [
          { type: 'paragraph', content: 'In the last lesson the least-squares line predicted shoe size 44.3 for 185 cm. But how good is that prediction?' },
          { type: 'paragraph', content: 'To judge it we need a comparison: how well could you guess the shoe size without knowing the height at all? And how much better does it get with the line?' },
        ],
      },
      {
        title: 'Guessing without a line',
        blocks: [
          { type: 'paragraph', content: 'Without the height, the best guess for everyone is the mean $\\bar{y} = 41.7$. The dashed line shows this guess.' },
          { type: 'paragraph', content: 'Every point deviates from it by $y_i - \\bar{y}$. As in lesson 2, each deviation becomes the side of a square. Select points and show all squares.' },
          { type: 'simulation', widget: PLOT, params: params.without },
          { type: 'insight', id: 'total', ...gates.without, paragraphs: [
            'The area of all squares is $\\sum (y_i-\\bar{y})^2 = 133.5$ – the same sum as in the denominator of $r$ in lesson 1. It is called SS total (SS for “sum of squares”).',
            'SS total measures how much the shoe sizes vary overall. This is the variation we want to explain with height.',
          ] },
        ],
      },
      {
        title: 'Guessing with the line',
        blocks: [
          { type: 'paragraph', content: 'Now we know the height and guess with the least-squares line. What is left are the {{term:residuen|residuals}} $y_i - \\hat{y}_i$ and their squares.' },
          { type: 'paragraph', content: 'Switch “With line” on and off and compare the areas and the two sums in the table.' },
          { type: 'simulation', widget: PLOT, params: params.withLine },
          { type: 'insight', id: 'shrink', ...gates.withLine, paragraphs: [
            'With the line the area shrinks from 133.5 to 22.8. This remaining area is called SS error: the variation the line cannot explain.',
            'The rest is much smaller than before – so height tells a lot about shoe size. How much exactly is the next step.',
          ] },
        ],
      },
      {
        title: 'The split',
        blocks: [
          { type: 'paragraph', content: 'Select a point. Its deviation from the mean splits at the line’s value $\\hat{y}_i$ into two parts: the part the line explains (from $\\bar{y}$ to the line) and the rest (from the line to the point).' },
          { type: 'simulation', widget: PLOT, params: params.split },
          { type: 'definition', term: 'Split of one point', formula: SPLIT_POINT },
          { type: 'insight', id: 'split', ...gates.split, paragraphs: [
            'For every point, explained part and rest add up to the whole deviation. Remarkably, the squared sums add up too – $110.7 + 22.8 = 133.5$. The bar shows this split.',
            'This holds exactly for the least-squares line. For any other line the sum no longer works out.',
          ] },
          { type: 'definition', term: 'Split of the variation', formula: SPLIT_EN },
        ],
      },
      {
        title: 'R²',
        blocks: [
          { type: 'paragraph', content: 'The share of explained variation in the whole variation is a number between 0 and 1. It is called the {{term:r-quadrat|coefficient of determination}} $R^2$.' },
          { type: 'definition', term: 'Coefficient of determination', formula: R2_EN, glossary: 'r-quadrat' },
          { type: 'paragraph', content: 'For our data $R^2 = 110.7 \\div 133.5 \\approx 0.83$: 83 % of the variation in shoe size goes with height, 17 % stays unexplained. Both forms of the formula give the same – but only for the least-squares line.' },
          { type: 'paragraph', content: 'Turn the line about the mean point and watch $R^2 = 1 - SS_{error} / SS_{total}$. At slope 0 the line is exactly the horizontal line at $\\bar{y}$ from step 2.' },
          { type: 'simulation', widget: PLOT, params: params.r2 },
          { type: 'insight', id: 'max', ...gates.r2, paragraphs: [
            'At slope 0, $R^2 = 0$: the line is then no better than the mean. The closer the slope gets to 0.271, the larger $R^2$ becomes.',
            'The least-squares line has the smallest SS error and so the largest $R^2$ of all lines.',
          ] },
        ],
      },
      {
        title: 'R² = r²',
        blocks: [
          { type: 'paragraph', content: 'In lesson 1, $r = 0.9106$. Check: $0.9106^2 \\approx 0.829$ – exactly $R^2$. For a line with a single x, the coefficient of determination is the square of the {{term:korrelation|correlation}}.' },
          { type: 'paragraph', content: 'Try the datasets and also switch on the line for height from shoe size.' },
          { type: 'simulation', widget: PLOT, params: params.r2r },
          { type: 'insight', id: 'square', ...gates.r2r, paragraphs: [
            'For “Steep line” and “Flat line”, $R^2 = 1$ although the slopes are very different: $R^2$ measures how well the points lie on the line, not how steep it is. For the “Cloud”, $R^2$ is almost 0.',
            '$R^2$ has no unit, and it is the same for the reverse line – because $r^2$ does not depend on which quantity is predicted. $R^2$ has no sign: $r = -0.9$ gives $R^2 = 0.81$ as well.',
          ] },
        ],
      },
      {
        title: 'What is left: S',
        blocks: [
          { type: 'paragraph', content: '$R^2$ is a share. To know how far a prediction is typically off, you need a number in shoe sizes. For that, divide SS error by $n - 2$ and take the root – as for the standard deviation.' },
          { type: 'definition', term: 'Standard error of the regression', formula: S_EN },
          { type: 'simulation', widget: PLOT, params: params.s },
          { type: 'insight', id: 'typical', ...gates.s, paragraphs: [
            'Here $S \\approx 1.23$ shoe sizes. Without the line, the typical miss would be the standard deviation of the shoe sizes, $s_y \\approx 2.89$. The line more than halves it.',
            '16 of the 17 points lie in the band of $\\pm 2S$ around the line: most people wear at most about 2.5 shoe sizes more or less than the line says.',
          ] },
          { type: 'note', content: 'Why $n - 2$ and not $n - 1$? The line used up two numbers from the data, $a$ and $b$. More in the next lesson. The band is no prediction interval – that one also accounts for how uncertain the line itself is.' },
        ],
      },
      {
        title: 'The residual plot',
        blocks: [
          { type: 'paragraph', content: 'Two numbers sum up the line: $R^2$ and $S$. What they do not show is how the rests are spread. For that, each residual is plotted over height – the {{term:residuenplot|residual plot}}.' },
          { type: 'paragraph', content: 'Select points, in the upper chart or in the residual plot. The selected point is marked in both.' },
          { type: 'simulation', widget: PLOT, params: params.residualPlot },
          { type: 'insight', id: 'no-pattern', ...gates.residualPlot, paragraphs: [
            'The residuals scatter around the zero line without a visible pattern: sometimes above, sometimes below, as wide on the left as on the right.',
            'That is how it should look. The line has taken out what height can explain; what is left is chance.',
          ] },
        ],
      },
      {
        title: 'Patterns in the residuals',
        blocks: [
          { type: 'paragraph', content: 'Load the other datasets and compare $R^2$ with the residual plot. You can also drag points.' },
          { type: 'simulation', widget: PLOT, params: params.patterns },
          { type: 'insight', id: 'patterns', ...gates.patterns, paragraphs: [
            '“Curve”: $R^2$ is even higher than for the original, but the residuals form a bow – below the zero line at the ends, above it in the middle. A straight line is the wrong form here.',
            '“Funnel”: the residuals get wider to the right. A single $S$ then describes the miss badly – smaller on the left, larger on the right. “Outlier”: one point has a huge residual and pulls the line towards it.',
          ] },
        ],
      },
      {
        title: 'Where R² misleads',
        blocks: [
          { type: 'paragraph', content: 'Suppose only people between 170 and 180 cm had been measured. The relation between height and shoe size is the same – but what happens to $R^2$?' },
          { type: 'simulation', widget: PLOT, params: params.window },
          { type: 'insight', id: 'range', ...gates.window, paragraphs: [
            'With only 6 people from the narrow range, $R^2$ drops from 0.83 to 0.58. Heights hardly vary there, so height can explain little of the variation in shoe size.',
            'So $R^2$ depends not only on the relation but also on how widely the x values are spread. And like $r$, a high $R^2$ proves no cause: shoe size makes nobody tall.',
          ] },
          { type: 'note', content: 'Outlook: 83 % explained variation with 17 people – could that be chance? The next lesson builds the regression ANOVA table from it, with degrees of freedom, F and p.' },
        ],
      },
      {
        title: 'Quiz',
        blocks: [
          { type: 'quiz', id: 'q-meaning', question: 'For the 17 people $R^2 = 0.83$. What does that mean?', options: [
            { text: '83 % of the points lie exactly on the line.', correct: false, feedback: 'Hardly any point lies exactly on the line. $R^2$ is a share of the variation, not of the points.' },
            { text: '83 % of the variation in shoe size goes with height.', correct: true, feedback: 'Right: $R^2 = SS_{regression} / SS_{total}$, the explained share of the variation.' },
            { text: 'The line rises by 0.83 shoe sizes per cm.', correct: false, feedback: 'The slope is 0.271. $R^2$ says nothing about steepness.' },
          ] },
          { type: 'quiz', id: 'q-negative', question: 'In other data $r = -0.9$. What is $R^2$?', options: [
            { text: '$-0.81$', correct: false, feedback: 'A square is never negative. $R^2$ is a share between 0 and 1.' },
            { text: '$-0.9$', correct: false, feedback: 'That is $r$ itself. $R^2$ is its square.' },
            { text: '$0.81$', correct: true, feedback: 'Right: $R^2 = r^2 = 0.81$. The sign of $r$ tells the direction, $R^2$ only the strength.' },
          ] },
          { type: 'quiz', id: 'q-s', question: 'The line has $S \\approx 1.23$. In which unit is that?', options: [
            { text: 'In shoe sizes – the typical miss of a prediction', correct: true, feedback: 'Right: $S$ has the unit of $y$.' },
            { text: 'In percent of the variation', correct: false, feedback: 'That would be $R^2$. $S$ is a distance in shoe sizes.' },
            { text: 'In cm of height', correct: false, feedback: 'Residuals are measured vertically, so in the unit of $y$.' },
          ] },
          { type: 'quiz', id: 'q-bow', question: '$R^2$ is 0.92, but the residual plot shows a clear bow. What follows?', options: [
            { text: 'All fine – $R^2$ is high.', correct: false, feedback: 'A high $R^2$ does not say the form is right. The bow shows the line is systematically off.' },
            { text: 'The data have outliers.', correct: false, feedback: 'An outlier shows as one large residual, not as a bow.' },
            { text: 'A straight line is the wrong form; the relation is curved.', correct: true, feedback: 'Right: the residual plot shows what $R^2$ keeps quiet about.' },
          ] },
        ],
      },
    ],
  },
};
