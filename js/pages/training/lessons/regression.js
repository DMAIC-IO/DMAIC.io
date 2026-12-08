/**
 * D.Mike — Lesson "The regression line: least squares" (regression.js)
 *
 * Eleven steps on the picture of lesson 1 (height against shoe size of 17
 * people, same axes): a line laid by eye -> residuals and why their plain sum
 * fails -> squares -> hunting the smallest sum -> turning the line about the
 * mean point with the sum-of-squares curve -> the formula, built from the
 * numerator of r -> prediction -> where the line misleads -> the reverse line.
 * Answers lesson 1's outlook: what shoe size does someone of 185 cm have?
 * Browser-free: the static handbook imports this in Node.
 */

const PLOT = 'regression-plot';

const SLOPE = 'b = \\frac{\\sum (x_i-\\bar{x})(y_i-\\bar{y})}{\\sum (x_i-\\bar{x})^2}';
const INTERCEPT = 'a = \\bar{y} - b\\,\\bar{x}';
const SLOPE_R = 'b = r \\cdot \\frac{s_y}{s_x}';

const params = {
  byEye: { line: 'free', predictAt: 185 },
  residuals: { line: 'free', predictAt: 185, residuals: true, residualSum: true, suggestions: true },
  squares: { line: 'free', residuals: true, squares: true, sse: true },
  smallest: { line: 'free', residuals: true, squares: 'all', sse: true, bestSoFar: true, means: true },
  pivot: { line: 'pivot', means: true, squares: 'all', sse: true, sseCurve: true },
  formula: { line: 'pivot', means: true, sse: true, lsButton: true, formulaTable: true },
  predict: { line: 'ls', predict: true, predictAt: 185 },
  pitfalls: { line: 'ls', residuals: true, squares: 'all', predict: true, predictAt: 185, presets: ['original', 'outlier', 'u-shape'], drag: true },
  reverse: { line: 'ls', means: true, reverseLine: true, presets: ['original', 'line-steep', 'cloud'] },
};

export default {
  id: 'regression',
  de: {
    title: 'Die Regressionsgerade: kleinste Quadrate',
    summary: 'Welche Gerade am besten durch die Punktwolke passt – und warum.',
    steps: [
      {
        title: 'Die Ausgangsfrage',
        blocks: [
          { type: 'paragraph', content: 'In der letzten Lektion hast du $r = 0{,}91$ gefunden: Körpergröße und Schuhgröße hängen eng zusammen, die Punkte liegen nahe an einer Geraden. Aber an welcher?' },
          { type: 'paragraph', content: 'Die Frage dieser Lektion: Welche Schuhgröße hat jemand mit 185 cm vermutlich? Dafür brauchen wir eine Gerade durch die Punktwolke – und zwar die beste. Was „die beste“ heißen soll, finden wir Schritt für Schritt heraus.' },
        ],
      },
      {
        title: 'Eine Gerade nach Augenmaß',
        blocks: [
          { type: 'paragraph', content: 'Lege eine Gerade, die deiner Meinung nach gut durch die Punkte passt. Ziehe dazu die beiden Anfasser links und rechts nach oben oder unten – oder nutze die Knöpfe „höher“ und „tiefer“.' },
          { type: 'paragraph', content: 'Die gestrichelte Linie bei 185 cm zeigt, welche Schuhgröße deine Gerade dort vorhersagt.' },
          { type: 'simulation', widget: PLOT, params: params.byEye },
          { type: 'insight', id: 'by-eye', revealAfterEachValue: { of: 'lineTry', k: 3, min: 1 }, paragraphs: [
            'Jede Gerade gibt eine etwas andere Antwort: Mal kommt bei 185 cm eher 44 heraus, mal eher 45. Zehn Leute würden zehn verschiedene Geraden legen.',
            'Um zu entscheiden, welche Gerade am besten passt, brauchen wir ein Maß – eine Zahl, die sagt, wie weit die Gerade insgesamt von den Punkten entfernt ist.',
          ] },
        ],
      },
      {
        title: 'Die Abweichungen',
        blocks: [
          { type: 'paragraph', content: 'Ein naheliegendes Maß: Wie weit liegt jeder Punkt von der Geraden entfernt? Gemessen wird senkrecht – denn wir wollen die Schuhgröße vorhersagen, und der Fehler einer Vorhersage ist ein Unterschied in der Schuhgröße.' },
          { type: 'paragraph', content: 'Diese Abstände heißen {{term:residuen|Residuen}} oder Abweichungen $e_i$: tatsächliche Schuhgröße minus Wert der Geraden. Liegt ein Punkt über der Geraden, ist $e_i$ positiv (grün), darunter negativ (rot).' },
          { type: 'paragraph', content: 'Probiere die drei Vorschläge aus und achte auf die Summe der Abweichungen in der Tabelle.' },
          { type: 'simulation', widget: PLOT, params: params.residuals },
          { type: 'insight', id: 'cancel', revealAfterEachValue: { of: 'suggestion', k: 2, min: 1 }, paragraphs: [
            'Bei jedem Vorschlag ist die Summe der Abweichungen 0 – obwohl die Geraden ganz verschieden steil sind. Alle drei laufen durch den Schnittpunkt der Mittelwertlinien, und für jede solche Gerade heben sich Plus und Minus genau auf.',
            'Das kennst du aus Lektion 1: Auch dort hoben sich grüne und rote Rechtecke teilweise auf. Die einfache Summe kann die beste Gerade also nicht auswählen.',
          ] },
        ],
      },
      {
        title: 'Warum quadrieren?',
        blocks: [
          { type: 'paragraph', content: 'Damit sich nichts aufhebt, muss jede Abweichung positiv zählen. Der übliche Weg: Man quadriert sie. Im Bild wird jede Abweichung zur Seite eines Quadrats – $e_i^2$ ist seine Fläche.' },
          { type: 'paragraph', content: 'Wähle einen Punkt oder zeige alle Quadrate. Verschiebe dann die Gerade und beobachte die Summe der Quadrate.' },
          { type: 'simulation', widget: PLOT, params: params.squares },
          { type: 'insight', id: 'squares', revealAfterEachValue: { of: 'allSquares', k: 1, min: 1 }, revealAfterChoices: 1, paragraphs: [
            'Große Abweichungen zählen überproportional: Ein Punkt, der doppelt so weit weg liegt, hat ein viermal so großes Quadrat. Die großen Quadrate bestimmen die Summe.',
            'Schiebst du die Gerade näher an einen weit entfernten Punkt, schrumpft sein Quadrat stark – dafür wachsen die Quadrate auf der anderen Seite. Die beste Gerade ist ein Ausgleich zwischen allen Punkten.',
          ] },
          { type: 'note', content: 'Man könnte auch die Beträge $|e_i|$ addieren. Die Quadrate haben zwei Vorteile: Es gibt immer genau eine beste Gerade, und man kann sie mit einer Formel ausrechnen. Außerdem passen sie zu Varianz und Standardabweichung, die ebenfalls mit Quadraten arbeiten.' },
        ],
      },
      {
        title: 'Die kleinste Fläche suchen',
        blocks: [
          { type: 'paragraph', content: 'Jetzt bist du dran: Lege die Gerade so, dass die Summe der Quadrate möglichst klein wird. Die Tabelle merkt sich deinen besten Wert.' },
          { type: 'simulation', widget: PLOT, params: params.smallest },
          { type: 'insight', id: 'near-best', revealAfterEachValue: { of: 'nearBest', k: 1, min: 1 }, paragraphs: [
            'Gut gemacht – deine Gerade ist nah an der besten. Jetzt erscheinen die Mittelwertlinien aus Lektion 1: Deine beste Gerade läuft fast durch ihren Schnittpunkt $(\\bar{x}, \\bar{y})$.',
            'Das ist kein Zufall: Die beste Gerade geht immer durch den Mittelpunkt der Punktwolke. Damit bleibt nur noch eine Frage offen – wie steil sie ist.',
          ] },
        ],
      },
      {
        title: 'Durch die Mitte drehen',
        blocks: [
          { type: 'paragraph', content: 'Wir halten die Gerade im Schnittpunkt der Mittelwertlinien fest und drehen sie nur noch – mit dem Anfasser rechts oder den Knöpfen „flacher“ und „steiler“.' },
          { type: 'paragraph', content: 'Das untere Diagramm zeigt für jede Steigung die Summe der Quadrate. Der Punkt darauf ist deine aktuelle Gerade.' },
          { type: 'simulation', widget: PLOT, params: params.pivot },
          { type: 'insight', id: 'minimum', revealAfterEachValue: { of: 'side', k: 2, min: 1 }, paragraphs: [
            'Die Kurve hat genau einen tiefsten Punkt: Zu flach und zu steil sind beide schlechter. An der tiefsten Stelle liegt die Steigung $b \\approx 0{,}271$ – dort ist die Summe der Quadrate mit etwa 22,81 am kleinsten.',
            'Diese Gerade heißt Kleinste-Quadrate-Gerade oder Regressionsgerade, das Verfahren dahinter {{term:kleinste-quadrate|Methode der kleinsten Quadrate}}.',
          ] },
        ],
      },
      {
        title: 'Die Formel',
        blocks: [
          { type: 'paragraph', content: 'Man muss die tiefste Stelle nicht suchen – man kann sie ausrechnen. Drücke „Kleinste-Quadrate-Gerade zeigen“ und vergleiche die Tabelle mit den Formeln.' },
          { type: 'simulation', widget: PLOT, params: params.formula },
          { type: 'paragraph', content: 'Die Steigung ist ein Bruch, den du kennst: Im Zähler steht die Summe der Produkte aus Lektion 1 – der Zähler des Korrelationskoeffizienten, das $(n-1)$-Fache der {{term:kovarianz|Kovarianz}}. Im Nenner steht die Summe der quadrierten Abweichungen der Körpergrößen.' },
          { type: 'definition', term: 'Steigung der Regressionsgeraden', formula: SLOPE, glossary: 'regression' },
          { type: 'paragraph', content: 'Für unsere Daten: $b = 408{,}65 \\div 1508{,}24 \\approx 0{,}271$. Pro cm Körpergröße steigt die Schuhgröße im Mittel um gut ein Viertel – eine ganze Schuhgröße auf etwa 3,7 cm.' },
          { type: 'paragraph', content: 'Die Gerade läuft durch den Mittelpunkt $(\\bar{x}, \\bar{y})$. Daraus folgt der Achsenabschnitt:' },
          { type: 'definition', term: 'Achsenabschnitt', formula: INTERCEPT },
          { type: 'paragraph', content: 'Hier ist $a \\approx -5{,}85$. Das ist keine Schuhgröße bei 0 cm – so klein ist niemand. $a$ legt nur fest, auf welcher Höhe die Gerade liegt.' },
          { type: 'paragraph', content: 'Setzt man $r$ aus Lektion 1 ein, wird die Verbindung sichtbar:' },
          { type: 'definition', term: 'Steigung und Korrelation', formula: SLOPE_R },
          { type: 'paragraph', content: '$r = 0{,}91$ ist also nicht die Steigung. Die Steigung ist $r$ mal das Verhältnis der Streuungen: $0{,}91 \\cdot 2{,}89 \\div 9{,}71 \\approx 0{,}271$. $r$ sagt, wie gut die Gerade passt; $s_y / s_x$ rechnet von cm in Schuhgrößen um.' },
        ],
      },
      {
        title: 'Die Vorhersage',
        blocks: [
          { type: 'paragraph', content: 'Jetzt lässt sich die Ausgangsfrage beantworten. Die Gerade lautet $\\hat{y} = -5{,}85 + 0{,}271 \\cdot x$. Für $x = 185$ cm ergibt das $\\hat{y} \\approx 44{,}3$.' },
          { type: 'paragraph', content: 'Ändere die Körpergröße mit den Knöpfen und lies die Vorhersage ab.' },
          { type: 'simulation', widget: PLOT, params: params.predict },
          { type: 'insight', id: 'average', revealAfterEachValue: { of: 'predictX', k: 3, min: 1 }, paragraphs: [
            'Die Gerade sagt für 185 cm etwa Schuhgröße 44,3 voraus. Das heißt: Menschen mit 185 cm tragen im Mittel etwa Schuhgröße 44 – nicht jeder von ihnen.',
            'Wie weit einzelne Personen davon abweichen, zeigen die Abweichungen der Punkte von der Geraden. Wie groß diese Streuung um die Gerade ist, misst die nächste Lektion.',
          ] },
        ],
      },
      {
        title: 'Wo die Gerade täuscht',
        blocks: [
          { type: 'paragraph', content: 'Die Gerade ist nur so gut wie die Daten, aus denen sie entsteht. Lade die Datensätze „Ausreißer“ und „U-Form“, verschiebe einzelne Punkte und schiebe die Vorhersage an den Rand des Diagramms – über die gemessenen Personen hinaus.' },
          { type: 'simulation', widget: PLOT, params: params.pitfalls },
          { type: 'insight', id: 'pitfalls', revealAfterEachValue: { of: 'pitfall', k: 3, min: 1 }, paragraphs: [
            'Ein einziger Ausreißer zieht die Gerade zu sich: Sein Quadrat ist riesig, und die Methode der kleinsten Quadrate tut viel, um es zu verkleinern. Die Steigung fällt von 0,271 auf 0,202.',
            'Bei der U-Form liegt die Gerade fast flach, obwohl die Punkte eng einer Kurve folgen. Eine Gerade passt nicht zu jedem Zusammenhang – schau dir immer das Streudiagramm an.',
            'Außerhalb der Daten wird die Gerade zur Vermutung. Gemessen haben wir Menschen zwischen 158 und 192 cm. Ein Kind mit 100 cm bekäme nach der Geraden Schuhgröße 21,2 – tatsächlich tragen Kinder dieser Größe etwa Schuhgröße 25 bis 26.',
          ] },
        ],
      },
      {
        title: 'Andersherum ist eine andere Gerade',
        blocks: [
          { type: 'paragraph', content: 'Bisher haben wir die Schuhgröße aus der Körpergröße vorhergesagt. Was, wenn jemand andersherum fragt: Wie groß ist eine Person mit Schuhgröße 44?' },
          { type: 'paragraph', content: 'Schalte die zweite Gerade ein. Sie minimiert die waagrechten Abweichungen – die Fehler in der Körpergröße – und ist im selben Bild gezeichnet. Vergleiche die Datensätze „Linie steil“ und „Wolke“.' },
          { type: 'simulation', widget: PLOT, params: params.reverse },
          { type: 'insight', id: 'two-lines', revealAfterEachValue: { of: 'reverse', k: 2, min: 1 }, paragraphs: [
            'Liegen alle Punkte genau auf einer Linie, fallen beide Geraden zusammen. Je schwächer der Zusammenhang, desto weiter klaffen sie auseinander – bei der Wolke stehen sie fast senkrecht aufeinander.',
            'Jede Gerade beantwortet ihre eigene Frage: Wer die Schuhgröße schätzen will, nimmt die eine, wer die Körpergröße schätzen will, die andere. Beide laufen durch den Mittelpunkt $(\\bar{x}, \\bar{y})$. Anders als $r$ ist die Regressionsgerade nicht symmetrisch.',
          ] },
          { type: 'note', content: 'Ausblick: Die Gerade passt gut – aber wie gut genau? Wie viel der Streuung der Schuhgrößen erklärt sie, und was bleibt übrig? Das untersucht die nächste Lektion mit $R^2$ und den Residuen.' },
        ],
      },
      {
        title: 'Quiz',
        blocks: [
          { type: 'quiz', id: 'q-sum', question: 'Warum taugt die einfache Summe der Abweichungen nicht als Maß für die beste Gerade?', options: [
            { text: 'Weil sie zu groß wird.', correct: false, feedback: 'Groß wird sie gerade nicht: Positive und negative Abweichungen heben sich auf.' },
            { text: 'Weil sie für jede Gerade durch den Mittelpunkt 0 ist – Plus und Minus heben sich auf.', correct: true, feedback: 'Genau: Viele verschiedene Geraden haben die Summe 0. Deshalb quadriert man die Abweichungen.' },
            { text: 'Weil man Abweichungen nicht addieren darf.', correct: false, feedback: 'Addieren darf man sie – nur sagt die Summe nichts darüber, wie gut die Gerade passt.' },
          ] },
          { type: 'quiz', id: 'q-mean', question: 'Durch welchen Punkt läuft die Kleinste-Quadrate-Gerade immer?', options: [
            { text: 'Durch den Ursprung $(0, 0)$', correct: false, feedback: 'Hier ist $a \\approx -5{,}85$, die Gerade läuft also nicht durch den Ursprung.' },
            { text: 'Durch den ersten und den letzten Punkt', correct: false, feedback: 'Sie muss durch keinen der Datenpunkte laufen.' },
            { text: 'Durch den Mittelpunkt $(\\bar{x}, \\bar{y})$', correct: true, feedback: 'Genau: $a = \\bar{y} - b\\,\\bar{x}$ sorgt dafür. Das hast du in Schritt 5 entdeckt.' },
          ] },
          { type: 'quiz', id: 'q-slope', question: 'Für die 17 Personen ist $r = 0{,}91$. Wie groß ist die Steigung der Regressionsgeraden?', options: [
            { text: '0,91 – die Steigung ist $r$.', correct: false, feedback: '$r$ hat keine Einheit, die Steigung schon: Schuhgrößen pro cm. Sie ist $r \\cdot s_y / s_x$.' },
            { text: 'etwa 0,27 Schuhgrößen pro cm', correct: true, feedback: 'Genau: $b = r \\cdot s_y / s_x = 0{,}91 \\cdot 2{,}89 \\div 9{,}71 \\approx 0{,}271$.' },
            { text: 'Das lässt sich aus $r$ nicht berechnen, auch nicht mit den Standardabweichungen.', correct: false, feedback: 'Mit den beiden Standardabweichungen geht es: $b = r \\cdot s_y / s_x$.' },
          ] },
          { type: 'quiz', id: 'q-predict', question: 'Die Gerade sagt für 185 cm Schuhgröße 44,3 voraus. Was heißt das?', options: [
            { text: 'Menschen mit 185 cm tragen im Mittel etwa Schuhgröße 44.', correct: true, feedback: 'Genau: Die Gerade beschreibt den Mittelwert bei gegebener Körpergröße.' },
            { text: 'Jeder Mensch mit 185 cm trägt Schuhgröße 44,3.', correct: false, feedback: 'Die Punkte streuen um die Gerade – einzelne Personen weichen davon ab.' },
            { text: 'Für 120 cm ist die Vorhersage genauso verlässlich.', correct: false, feedback: '120 cm liegt weit außerhalb der gemessenen 158 bis 192 cm. Dort ist die Gerade nur eine Vermutung.' },
          ] },
        ],
      },
    ],
  },
  en: {
    title: 'The regression line: least squares',
    summary: 'Which line fits the scatter best – and why.',
    steps: [
      {
        title: 'The starting question',
        blocks: [
          { type: 'paragraph', content: 'In the last lesson you found $r = 0.91$: height and shoe size are closely related, the points lie close to a straight line. But which line?' },
          { type: 'paragraph', content: 'The question of this lesson: what shoe size is someone of 185 cm likely to have? For that we need a line through the scatter – the best one. What “the best” should mean, we find out step by step.' },
        ],
      },
      {
        title: 'A line by eye',
        blocks: [
          { type: 'paragraph', content: 'Lay a line that you think fits the points well. Drag the two handles on the left and right up or down – or use the buttons “higher” and “lower”.' },
          { type: 'paragraph', content: 'The dashed line at 185 cm shows which shoe size your line predicts there.' },
          { type: 'simulation', widget: PLOT, params: params.byEye },
          { type: 'insight', id: 'by-eye', revealAfterEachValue: { of: 'lineTry', k: 3, min: 1 }, paragraphs: [
            'Every line gives a slightly different answer: sometimes 185 cm comes out nearer 44, sometimes nearer 45. Ten people would lay ten different lines.',
            'To decide which line fits best, we need a measure – a number that says how far the line is from the points overall.',
          ] },
        ],
      },
      {
        title: 'The deviations',
        blocks: [
          { type: 'paragraph', content: 'An obvious measure: how far is each point from the line? We measure vertically – we want to predict the shoe size, and the error of a prediction is a difference in shoe size.' },
          { type: 'paragraph', content: 'These distances are called {{term:residuen|residuals}} or deviations $e_i$: actual shoe size minus the line\'s value. If a point lies above the line, $e_i$ is positive (green); below it, negative (red).' },
          { type: 'paragraph', content: 'Try the three suggestions and watch the sum of deviations in the table.' },
          { type: 'simulation', widget: PLOT, params: params.residuals },
          { type: 'insight', id: 'cancel', revealAfterEachValue: { of: 'suggestion', k: 2, min: 1 }, paragraphs: [
            'With every suggestion the sum of deviations is 0 – although the lines have very different slopes. All three pass through the crossing of the mean lines, and for every such line plus and minus cancel exactly.',
            'You know this from lesson 1: there, too, green and red rectangles partly cancelled. So the plain sum cannot pick the best line.',
          ] },
        ],
      },
      {
        title: 'Why square?',
        blocks: [
          { type: 'paragraph', content: 'So that nothing cancels, every deviation must count as positive. The usual way: square it. In the picture each deviation becomes the side of a square – $e_i^2$ is its area.' },
          { type: 'paragraph', content: 'Select a point or show all squares. Then move the line and watch the sum of squares.' },
          { type: 'simulation', widget: PLOT, params: params.squares },
          { type: 'insight', id: 'squares', revealAfterEachValue: { of: 'allSquares', k: 1, min: 1 }, revealAfterChoices: 1, paragraphs: [
            'Large deviations count disproportionately: a point twice as far away has a square four times as large. The big squares dominate the sum.',
            'Move the line closer to a far point and its square shrinks a lot – but the squares on the other side grow. The best line is a balance between all points.',
          ] },
          { type: 'note', content: 'One could also add the absolute values $|e_i|$. Squares have two advantages: there is always exactly one best line, and it can be computed with a formula. They also match variance and standard deviation, which work with squares too.' },
        ],
      },
      {
        title: 'Hunting the smallest area',
        blocks: [
          { type: 'paragraph', content: 'Your turn: lay the line so that the sum of squares becomes as small as possible. The table remembers your best value.' },
          { type: 'simulation', widget: PLOT, params: params.smallest },
          { type: 'insight', id: 'near-best', revealAfterEachValue: { of: 'nearBest', k: 1, min: 1 }, paragraphs: [
            'Well done – your line is close to the best. Now the mean lines from lesson 1 appear: your best line passes almost through their crossing $(\\bar{x}, \\bar{y})$.',
            'That is no accident: the best line always passes through the centre of the scatter. Only one question is left – how steep it is.',
          ] },
        ],
      },
      {
        title: 'Turning about the centre',
        blocks: [
          { type: 'paragraph', content: 'We pin the line at the crossing of the mean lines and only turn it – with the handle on the right or the buttons “flatter” and “steeper”.' },
          { type: 'paragraph', content: 'The lower chart shows the sum of squares for every slope. The marker on it is your current line.' },
          { type: 'simulation', widget: PLOT, params: params.pivot },
          { type: 'insight', id: 'minimum', revealAfterEachValue: { of: 'side', k: 2, min: 1 }, paragraphs: [
            'The curve has exactly one lowest point: too flat and too steep are both worse. At the lowest point the slope is $b \\approx 0.271$ – there the sum of squares is smallest, about 22.81.',
            'This line is called the least-squares line or regression line, and the procedure behind it the {{term:kleinste-quadrate|method of least squares}}.',
          ] },
        ],
      },
      {
        title: 'The formula',
        blocks: [
          { type: 'paragraph', content: 'You do not have to search for the lowest point – you can compute it. Press “Show least-squares line” and compare the table with the formulas.' },
          { type: 'simulation', widget: PLOT, params: params.formula },
          { type: 'paragraph', content: 'The slope is a fraction you know: its numerator is the sum of products from lesson 1 – the numerator of the correlation coefficient, $(n-1)$ times the {{term:kovarianz|covariance}}. Its denominator is the sum of squared deviations of the heights.' },
          { type: 'definition', term: 'Slope of the regression line', formula: SLOPE, glossary: 'regression' },
          { type: 'paragraph', content: 'For our data: $b = 408.65 \\div 1508.24 \\approx 0.271$. Per cm of height, the shoe size rises on average by just over a quarter – one whole shoe size per about 3.7 cm.' },
          { type: 'paragraph', content: 'The line passes through the centre $(\\bar{x}, \\bar{y})$. That gives the intercept:' },
          { type: 'definition', term: 'Intercept', formula: INTERCEPT },
          { type: 'paragraph', content: 'Here $a \\approx -5.85$. That is no shoe size at 0 cm – nobody is that small. $a$ only fixes the height at which the line lies.' },
          { type: 'paragraph', content: 'Insert $r$ from lesson 1 and the link becomes visible:' },
          { type: 'definition', term: 'Slope and correlation', formula: SLOPE_R },
          { type: 'paragraph', content: 'So $r = 0.91$ is not the slope. The slope is $r$ times the ratio of the spreads: $0.91 \\cdot 2.89 \\div 9.71 \\approx 0.271$. $r$ says how well the line fits; $s_y / s_x$ converts from cm to shoe sizes.' },
        ],
      },
      {
        title: 'The prediction',
        blocks: [
          { type: 'paragraph', content: 'Now the starting question can be answered. The line is $\\hat{y} = -5.85 + 0.271 \\cdot x$. For $x = 185$ cm that gives $\\hat{y} \\approx 44.3$.' },
          { type: 'paragraph', content: 'Change the height with the buttons and read off the prediction.' },
          { type: 'simulation', widget: PLOT, params: params.predict },
          { type: 'insight', id: 'average', revealAfterEachValue: { of: 'predictX', k: 3, min: 1 }, paragraphs: [
            'For 185 cm the line predicts about shoe size 44.3. That means: people of 185 cm wear about shoe size 44 on average – not each of them.',
            'How far individuals deviate from it is shown by the points\' deviations from the line. How large this spread around the line is, the next lesson measures.',
          ] },
        ],
      },
      {
        title: 'Where the line misleads',
        blocks: [
          { type: 'paragraph', content: 'The line is only as good as the data it comes from. Load the datasets “Outlier” and “U shape”, move single points and push the prediction to the edge of the chart – beyond the people measured.' },
          { type: 'simulation', widget: PLOT, params: params.pitfalls },
          { type: 'insight', id: 'pitfalls', revealAfterEachValue: { of: 'pitfall', k: 3, min: 1 }, paragraphs: [
            'A single outlier pulls the line towards itself: its square is huge, and least squares does a lot to shrink it. The slope drops from 0.271 to 0.202.',
            'With the U shape the line lies almost flat, although the points follow a curve closely. A straight line does not fit every relation – always look at the scatter plot.',
            'Outside the data the line becomes a guess. We measured people between 158 and 192 cm. A child of 100 cm would get shoe size 21.2 from the line – real children of that height wear about shoe size 25 to 26.',
          ] },
        ],
      },
      {
        title: 'The other way round is another line',
        blocks: [
          { type: 'paragraph', content: 'So far we predicted shoe size from height. What if someone asks the other way round: how tall is a person with shoe size 44?' },
          { type: 'paragraph', content: 'Switch on the second line. It minimises the horizontal deviations – the errors in height – and is drawn in the same picture. Compare the datasets “Steep line” and “Cloud”.' },
          { type: 'simulation', widget: PLOT, params: params.reverse },
          { type: 'insight', id: 'two-lines', revealAfterEachValue: { of: 'reverse', k: 2, min: 1 }, paragraphs: [
            'If all points lie exactly on a line, both lines coincide. The weaker the relation, the further they diverge – for the cloud they are almost perpendicular.',
            'Each line answers its own question: to estimate shoe size, take one; to estimate height, take the other. Both pass through the centre $(\\bar{x}, \\bar{y})$. Unlike $r$, the regression line is not symmetric.',
          ] },
          { type: 'note', content: 'Outlook: the line fits well – but how well exactly? How much of the spread in shoe sizes does it explain, and what is left over? The next lesson looks at that with $R^2$ and the residuals.' },
        ],
      },
      {
        title: 'Quiz',
        blocks: [
          { type: 'quiz', id: 'q-sum', question: 'Why is the plain sum of deviations no measure for the best line?', options: [
            { text: 'Because it gets too large.', correct: false, feedback: 'It does not get large: positive and negative deviations cancel.' },
            { text: 'Because it is 0 for every line through the centre – plus and minus cancel.', correct: true, feedback: 'Right: many different lines have the sum 0. That is why the deviations are squared.' },
            { text: 'Because deviations must not be added.', correct: false, feedback: 'They may be added – the sum just says nothing about how well the line fits.' },
          ] },
          { type: 'quiz', id: 'q-mean', question: 'Through which point does the least-squares line always pass?', options: [
            { text: 'Through the origin $(0, 0)$', correct: false, feedback: 'Here $a \\approx -5.85$, so the line does not pass through the origin.' },
            { text: 'Through the first and the last point', correct: false, feedback: 'It need not pass through any of the data points.' },
            { text: 'Through the centre $(\\bar{x}, \\bar{y})$', correct: true, feedback: 'Right: $a = \\bar{y} - b\\,\\bar{x}$ makes sure of that. You discovered it in step 5.' },
          ] },
          { type: 'quiz', id: 'q-slope', question: 'For the 17 people $r = 0.91$. What is the slope of the regression line?', options: [
            { text: '0.91 – the slope is $r$.', correct: false, feedback: '$r$ has no unit, the slope does: shoe sizes per cm. It is $r \\cdot s_y / s_x$.' },
            { text: 'about 0.27 shoe sizes per cm', correct: true, feedback: 'Right: $b = r \\cdot s_y / s_x = 0.91 \\cdot 2.89 \\div 9.71 \\approx 0.271$.' },
            { text: 'It cannot be computed from $r$, not even with the standard deviations.', correct: false, feedback: 'With the two standard deviations it can: $b = r \\cdot s_y / s_x$.' },
          ] },
          { type: 'quiz', id: 'q-predict', question: 'For 185 cm the line predicts shoe size 44.3. What does that mean?', options: [
            { text: 'People of 185 cm wear about shoe size 44 on average.', correct: true, feedback: 'Right: the line describes the mean for a given height.' },
            { text: 'Everyone of 185 cm wears shoe size 44.3.', correct: false, feedback: 'The points scatter around the line – individuals deviate from it.' },
            { text: 'For 120 cm the prediction is just as reliable.', correct: false, feedback: '120 cm lies far outside the measured 158 to 192 cm. There the line is only a guess.' },
          ] },
        ],
      },
    ],
  },
};
