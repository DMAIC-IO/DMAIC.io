/**
 * D.Mike — Lesson "How the correlation coefficient comes about" (correlation.js)
 *
 * Twelve steps around one picture: height against shoe size of 17 people.
 * The correlation plot gains one layer per step — means and quadrants ->
 * deviations -> product rectangles -> sums -> unit switch -> standard units
 * and r -> presets and dragging — so the numerator and the denominator of r
 * are seen at work before the formula names them. Ends with the limits of r
 * and correlation versus causation.
 * Browser-free: the static handbook imports this in Node.
 */

const PLOT = 'correlation-plot';
const QUADRANTS = ['means', 'quadrants', 'quadrantCounts'];
const DEVIATIONS = [...QUADRANTS, 'deviations'];
const RECTS = [...DEVIATIONS, 'rects', 'signColors'];
const SUMS = [...RECTS, 'sums', 'sumsBar'];
const UNIT = [...SUMS, 'unitSwitch'];
const STANDARD = [...UNIT, 'standardUnits', 'r'];

const NUMERATOR = '\\sum (x_i-\\bar{x})(y_i-\\bar{y})';
const COVARIANCE = 's_{xy} = \\frac{\\sum (x_i-\\bar{x})(y_i-\\bar{y})}{n-1}';
const Z_SCORE = 'z_{x,i} = \\frac{x_i-\\bar{x}}{s_x}, \\quad z_{y,i} = \\frac{y_i-\\bar{y}}{s_y}';
const R_STANDARD = 'r = \\frac{1}{n-1}\\sum z_{x,i}\\, z_{y,i}';
const R_PRINTED = 'r = \\frac{\\sum (x_i-\\bar{x})(y_i-\\bar{y})}{\\sqrt{\\sum (x_i-\\bar{x})^2 \\, \\sum (y_i-\\bar{y})^2}}';

const params = {
  points: { layers: [] },
  quadrants: { layers: QUADRANTS },
  deviations: { layers: DEVIATIONS },
  rects: { layers: RECTS },
  sums: { layers: SUMS },
  unit: { layers: UNIT },
  standard: { layers: STANDARD },
  tryOut: { layers: STANDARD, presets: ['original', 'line-steep', 'line-flat', 'line-falling', 'cloud'], drag: true },
  deceptive: { layers: STANDARD, presets: ['original', 'outlier', 'u-shape'], drag: true },
};

export default {
  id: 'correlation',
  de: {
    title: 'Wie der Korrelationskoeffizient entsteht',
    summary: 'Aus einer Punktwolke Schritt für Schritt zur Zahl r.',
    steps: [
      {
        title: 'Die Ausgangsfrage',
        blocks: [
          { type: 'paragraph', content: 'Haben große Menschen große Füße? Die meisten würden sagen: ja, meistens. Aber „meistens“ ist keine Antwort, mit der man rechnen kann.' },
          { type: 'paragraph', content: 'Wir haben 17 Personen gemessen: ihre Körpergröße in cm und ihre Schuhgröße. Die Frage dieser Lektion: Wie misst man, wie sehr zwei Größen zusammenhängen – mit einer einzigen Zahl? Wir bauen sie Schritt für Schritt aus einem Bild.' },
        ],
      },
      {
        title: 'Die Punktwolke',
        blocks: [
          { type: 'paragraph', content: 'Jede Person ist ein Punkt: nach rechts ihre Körpergröße, nach oben ihre Schuhgröße. Ein solches Bild heißt {{term:streudiagramm|Streudiagramm}}.' },
          { type: 'paragraph', content: 'Wähle einige Punkte aus – per Klick oder mit „nächster Punkt“ – und lies ab, wer wie groß ist und welche Schuhgröße trägt.' },
          { type: 'simulation', widget: PLOT, params: params.points },
          { type: 'insight', id: 'trend', revealAfterChoices: 3, paragraphs: [
            'Mit der Größe steigt die Schuhgröße – die Punkte laufen von links unten nach rechts oben.',
            'Aber nicht streng: Manche Größere haben kleinere Füße. Die Person mit 181 cm trägt Schuhgröße 40, die mit 168 cm Größe 42. Der Zusammenhang ist deutlich, aber nicht perfekt.',
          ] },
        ],
      },
      {
        title: 'Die Mitte und vier Felder',
        blocks: [
          { type: 'paragraph', content: 'Was heißt „groß“? Größer als der Durchschnitt. Blende die {{term:mittelwert|Mittelwerte}} ein: $\\bar{x}$ für die Körpergröße, $\\bar{y}$ für die Schuhgröße.' },
          { type: 'paragraph', content: 'Die beiden Linien teilen das Bild in vier Felder. Die Tabelle zählt, wie viele Punkte in jedem Feld liegen.' },
          { type: 'simulation', widget: PLOT, params: params.quadrants },
          { type: 'insight', id: 'quadrants', revealAfterEachValue: { of: 'means', k: 1, min: 1 }, paragraphs: [
            'Der Durchschnitt liegt bei 175,5 cm und Schuhgröße 41,7. 13 der 17 Punkte liegen oben rechts oder unten links: Wer größer ist als der Durchschnitt, hat meist auch größere Füße als der Durchschnitt – und umgekehrt.',
            'Nur 4 Punkte liegen in den beiden anderen Feldern. Je mehr Punkte in den „passenden“ Feldern liegen, desto stärker hängen die beiden Größen zusammen.',
          ] },
        ],
      },
      {
        title: 'Abweichungen',
        blocks: [
          { type: 'paragraph', content: 'Zählen allein reicht nicht: Ein Punkt knapp neben der Mitte zählt genauso wie einer weit draußen. Darum messen wir, wie weit jeder Punkt von der Mitte entfernt ist.' },
          { type: 'paragraph', content: 'Wähle einen Punkt. Zwei Pfeile zeigen seine Abweichungen: waagrecht $x_i - \\bar{x}$, senkrecht $y_i - \\bar{y}$. Die Tabelle nennt beide mit Vorzeichen. Wähle Punkte in verschiedenen Feldern.' },
          { type: 'simulation', widget: PLOT, params: params.deviations },
          { type: 'insight', id: 'signs', revealAfterEachValue: { of: 'quadrant', k: 3, min: 1 }, paragraphs: [
            'Das Vorzeichen hängt am Feld: Rechts von $\\bar{x}$ ist $x_i - \\bar{x}$ positiv, links negativ. Über $\\bar{y}$ ist $y_i - \\bar{y}$ positiv, darunter negativ.',
            'Oben rechts sind also beide Abweichungen positiv, unten links beide negativ. In den anderen beiden Feldern haben sie verschiedene Vorzeichen.',
          ] },
        ],
      },
      {
        title: 'Das Produkt als Rechteck',
        blocks: [
          { type: 'paragraph', content: 'Jetzt multiplizieren wir die beiden Abweichungen: $(x_i - \\bar{x})(y_i - \\bar{y})$. Im Bild ist das ein Rechteck zwischen dem Punkt und der Mitte – seine Fläche ist das Produkt.' },
          { type: 'paragraph', content: 'Haben beide Abweichungen dasselbe Vorzeichen, ist das Produkt positiv und das Rechteck grün. Sind die Vorzeichen verschieden, ist es negativ und rot. Auch die Punkte selbst tragen jetzt diese Farbe. Wähle einige Punkte, dann „alle zeigen“.' },
          { type: 'simulation', widget: PLOT, params: params.rects },
          { type: 'insight', id: 'rectangles', revealAfterEachValue: { of: 'showAll', k: 1, min: 1 }, paragraphs: [
            'Punkte weit draußen liefern große Rechtecke – die kleinste und die größte Person allein je über 80. Punkte nahe einer der Mittelwertlinien liefern fast nichts, weil eine ihrer Abweichungen fast null ist.',
            'Und Grün überwiegt deutlich: Die vier roten Rechtecke sind klein. Darin steckt der Zusammenhang, den du in der Punktwolke gesehen hast.',
          ] },
        ],
      },
      {
        title: 'Der Zähler',
        blocks: [
          { type: 'paragraph', content: 'Aus dem Bild wird jetzt eine Zahl: Wir zählen alle Rechtecke zusammen, die grünen positiv, die roten negativ. Die Tabelle und die zwei Balken zeigen beide Teile.' },
          { type: 'simulation', widget: PLOT, params: params.sums },
          { type: 'paragraph', content: 'Grün ergibt etwa 420,98, Rot etwa −12,33. Zusammen sind das 408,65. Diese Summe aller Produkte schreibt man so:' },
          { type: 'definition', term: 'Summe der Produkte', formula: NUMERATOR },
          { type: 'paragraph', content: 'Sie wird der Zähler der Kennzahl, die wir suchen: positiv, wenn die Punkte von links unten nach rechts oben laufen, negativ, wenn sie fallen, und nahe null, wenn sich grüne und rote Rechtecke aufheben.' },
          { type: 'paragraph', content: 'Teilt man die Summe durch $n - 1$, erhält man das mittlere Rechteck. Es heißt {{term:kovarianz|Kovarianz}}:' },
          { type: 'definition', term: 'Kovarianz', formula: COVARIANCE, glossary: 'kovarianz' },
          { type: 'paragraph', content: 'Für unsere 17 Personen ist das $s_{xy} = 408{,}65 \\div 16 \\approx 25{,}5$.' },
        ],
      },
      {
        title: 'Das Problem mit dem Zähler',
        blocks: [
          { type: 'paragraph', content: 'Ist 408,6 viel oder wenig? Mach eine Probe: Miss die Körpergröße in mm statt in cm. An den Personen ändert sich nichts.' },
          { type: 'paragraph', content: 'Schalte die Einheit um und vergleiche Bild und Tabelle.' },
          { type: 'simulation', widget: PLOT, params: params.unit },
          { type: 'insight', id: 'unit', revealAfterEachValue: { of: 'unit', k: 2, min: 1 }, paragraphs: [
            'Das Bild sieht genau gleich aus, aber der Zähler wird zehnmal so groß: aus rund 408,6 werden rund 4086. Jede Abweichung in x ist in mm zehnmal so lang, also auch jedes Rechteck.',
            'Der Zähler hängt also an der Einheit – und an $n$: Mit mehr Personen kommen mehr Rechtecke dazu. Das Teilen durch $n - 1$ behebt nur das Zweite. Als Maß dafür, wie stark der Zusammenhang ist, taugt die Summe allein nicht.',
          ] },
        ],
      },
      {
        title: 'Der Nenner',
        blocks: [
          { type: 'paragraph', content: 'Wir brauchen einen Maßstab, der mit der Einheit mitwächst. Den kennst du aus der Lektion „Streuung und Verteilungen“: die {{term:standardabweichung|Standardabweichung}} $s$, die typische Abweichung vom Mittelwert. Hier ist $s_x \\approx 9{,}7$ cm und $s_y \\approx 2{,}9$ Schuhgrößen.' },
          { type: 'paragraph', content: 'Schalte „in Standardabweichungen messen“ ein: Jede Abweichung wird durch ihr $s$ geteilt. Aus den Achsen werden z-Werte – „so viele $s$ vom Mittelwert entfernt“. Wechsle dann die Einheit.' },
          { type: 'simulation', widget: PLOT, params: params.standard },
          { type: 'insight', id: 'standard', revealAfterEachValue: { of: 'standardUnit', k: 2, min: 1 }, paragraphs: [
            'In Standardabweichungen gemessen ist das Ergebnis in cm und in mm dasselbe: Die Einheit kürzt sich heraus, weil $s$ in derselben Einheit gemessen wird wie die Abweichung.',
            'Teilt man die Summe der Rechtecke in Standardeinheiten durch $n - 1$, erhält man das mittlere Rechteck in Standardeinheiten. Diese Zahl liegt immer zwischen $-1$ und $+1$ – hier bei 0,91.',
          ] },
          { type: 'paragraph', content: 'Als Formel: Jede Abweichung, geteilt durch ihre Standardabweichung, ergibt einen z-Wert.' },
          { type: 'definition', term: 'z-Wert', formula: Z_SCORE },
          { type: 'paragraph', content: 'Das mittlere Rechteck in Standardeinheiten ist der {{term:korrelation|Korrelationskoeffizient}} $r$ nach Pearson:' },
          { type: 'definition', term: 'Korrelationskoeffizient', formula: R_STANDARD, glossary: 'korrelation' },
          { type: 'paragraph', content: 'Setzt man die z-Werte ein, steht im Zähler wieder die Summe der Produkte aus Schritt 6. Der Nenner teilt durch beide Streuungen. So wird die Formel meist gedruckt:' },
          { type: 'definition', term: 'Korrelationskoeffizient (übliche Form)', formula: R_PRINTED, glossary: 'korrelation' },
        ],
      },
      {
        title: 'Selbst ausprobieren',
        blocks: [
          { type: 'paragraph', content: 'Jetzt kannst du die Daten verändern. Lade andere Datensätze oder zieh einzelne Punkte mit der Maus an eine andere Stelle – r rechnet sofort mit.' },
          { type: 'paragraph', content: 'Probiere alle vier anderen Datensätze aus. Achte darauf, wie steil die Punkte liegen und welchen Wert r hat.' },
          { type: 'simulation', widget: PLOT, params: params.tryOut },
          { type: 'insight', id: 'line-not-slope', revealAfterEachValue: { of: 'preset', k: 4, min: 1 }, paragraphs: [
            'Die steile und die flache Linie haben beide r = 1. r misst also nicht, wie steil die Punkte liegen, sondern wie gut sie auf einer Geraden liegen.',
            'Das Vorzeichen zeigt die Richtung: Bei der fallenden Linie ist $r = -1$. Bei der Wolke heben sich grüne und rote Rechtecke auf, und $r$ liegt nahe 0.',
          ] },
        ],
      },
      {
        title: 'Wo r täuscht',
        blocks: [
          { type: 'paragraph', content: 'Zwei Fallen zum Schluss. Lade „Ausreißer“: Eine Person liegt weit neben dem Trend. Lade dann „U-Form“. Zieh auch selbst einen Punkt weit vom Trend weg.' },
          { type: 'simulation', widget: PLOT, params: params.deceptive },
          { type: 'insight', id: 'deceptive', revealAfterEachValue: { of: 'preset', k: 2, min: 1 }, paragraphs: [
            'Ein einziger Punkt bewegt r stark: Mit dem Ausreißer fällt r von 0,91 auf etwa 0,67. Sein großes rotes Rechteck frisst einen guten Teil der grünen Fläche. Schau dir deshalb immer das Streudiagramm an, nicht nur die Zahl.',
            'Bei der U-Form hängen die Punkte eng zusammen – aber nicht entlang einer Geraden. Links und rechts heben sich die Rechtecke auf, und $r$ liegt nahe 0. r = 0 heißt also: kein linearer Zusammenhang, nicht: gar kein Zusammenhang.',
          ] },
        ],
      },
      {
        title: 'Korrelation ist nicht Kausalität',
        blocks: [
          { type: 'paragraph', content: '$r = 0{,}91$ sagt: Körpergröße und Schuhgröße hängen eng zusammen. Es sagt nicht, dass das eine das andere bewirkt. Wer größere Schuhe kauft, wächst nicht.' },
          { type: 'paragraph', content: 'Beide Größen haben eine gemeinsame Ursache: das Wachstum des Körpers. Eine solche dritte Größe im Hintergrund kann einen starken Zusammenhang erzeugen, ohne dass eine der beiden die andere beeinflusst. Ob eine Ursache dahintersteckt, klärt erst ein Versuch oder Wissen über die Sache – nicht $r$.' },
          { type: 'heading', content: 'Das Rätsel der Störche' },
          { type: 'paragraph', content: 'Das klassische Beispiel: Wo viele Störche brüten, werden viele Kinder geboren. Robert Matthews hat das im Jahr 2000 für 17 europäische Länder nachgerechnet – Zahl der Storchenpaare gegen Zahl der Geburten im Jahr. Er fand $r \\approx 0{,}62$, einen deutlichen Zusammenhang. Bringt also doch der Storch die Kinder?' },
          { type: 'paragraph', content: 'Die Auflösung ist eine dritte Größe: die Fläche des Landes. Ein großes Land wie Polen oder die Türkei bietet mehr Platz für Storchennester und hat zugleich mehr Einwohner – also mehr Geburten. Ein kleines Land wie die Niederlande hat von beidem weniger. Die Fläche schiebt beide Zahlen in dieselbe Richtung; zwischen Storch und Kind besteht keine Verbindung.' },
          { type: 'paragraph', content: 'Das Muster ist dasselbe wie bei Körper- und Schuhgröße: zwei Größen, eine gemeinsame Ursache im Hintergrund. Vergleicht man Störche und Geburten je Quadratkilometer statt als Gesamtzahl, ist die Fläche herausgerechnet – erst dann kann man fragen, ob noch ein Zusammenhang übrig bleibt.' },
          { type: 'note', content: 'Ausblick: Welche Schuhgröße hat jemand mit 185 cm vermutlich? $r$ sagt nur, wie gut eine Gerade passt, nicht welche. Die passende Gerade sucht die nächste Lektion.' },
        ],
      },
      {
        title: 'Quiz',
        blocks: [
          { type: 'quiz', id: 'q-sign', question: 'Ein Punkt liegt im Feld oben links: kleiner als der Durchschnitt, aber mit größeren Füßen. Welches Vorzeichen hat sein Produkt $(x_i - \\bar{x})(y_i - \\bar{y})$?', options: [
            { text: 'positiv', correct: false, feedback: 'Positiv wird das Produkt nur, wenn beide Abweichungen dasselbe Vorzeichen haben – oben rechts oder unten links.' },
            { text: 'negativ', correct: true, feedback: 'Genau: xᵢ − x̄ ist negativ, yᵢ − ȳ positiv. Das Produkt ist negativ, das Rechteck rot.' },
            { text: 'null', correct: false, feedback: 'Null wird es nur, wenn der Punkt auf einer der Mittelwertlinien liegt. Oben links sind beide Abweichungen ungleich null.' },
          ] },
          { type: 'quiz', id: 'q-unit', question: 'Du misst die Körpergröße in mm statt in cm. Was passiert mit r?', options: [
            { text: 'r wird zehnmal so groß.', correct: false, feedback: 'Das passiert mit dem Zähler. r teilt aber durch sₓ, und sₓ wird in mm ebenfalls zehnmal so groß.' },
            { text: 'r wird auf ein Zehntel verkleinert.', correct: false, feedback: 'Zähler und Nenner wachsen beide um den Faktor 10 – das Verhältnis bleibt gleich.' },
            { text: 'r bleibt gleich.', correct: true, feedback: 'Genau: In Standardabweichungen gemessen fällt die Einheit heraus. Das hast du in Schritt 8 gesehen.' },
          ] },
          { type: 'quiz', id: 'q-flat', question: 'Alle Punkte liegen genau auf einer flach ansteigenden Geraden. Welchen Wert hat r?', options: [
            { text: 'r = 1', correct: true, feedback: 'Genau: r misst, wie gut die Punkte auf einer Geraden liegen, nicht ihre Steigung. Die flache Linie hatte r = 1 wie die steile.' },
            { text: 'r nahe 0, weil die Gerade flach ist', correct: false, feedback: 'Eine flache Steigung macht r nicht klein. r nahe 0 bedeutet: Die Punkte folgen keiner Geraden.' },
            { text: 'r gleich der Steigung der Geraden', correct: false, feedback: 'r hat keine Einheit und hängt nicht davon ab, wie steil die Gerade ist – nur ihre Richtung bestimmt das Vorzeichen.' },
          ] },
          { type: 'quiz', id: 'q-cause', question: 'Zwischen Körpergröße und Schuhgröße ist r = 0,91. Was folgt daraus?', options: [
            { text: 'Große Füße machen Menschen groß.', correct: false, feedback: 'r sagt nichts über die Richtung einer Ursache. Hier haben beide eine gemeinsame Ursache: das Wachstum.' },
            { text: 'Die beiden Größen hängen eng linear zusammen; über die Ursache sagt r nichts.', correct: true, feedback: 'Genau: Korrelation ist nicht Kausalität. Ob und wie eine Ursache wirkt, zeigt erst ein Versuch oder Wissen über die Sache.' },
            { text: '91 % der Körpergröße werden von der Schuhgröße bestimmt.', correct: false, feedback: 'r ist kein Anteil und keine Ursache. Es misst nur, wie gut die Punkte auf einer Geraden liegen.' },
          ] },
        ],
      },
    ],
  },
  en: {
    title: 'How the correlation coefficient comes about',
    summary: 'From a scatter of points to the number r, step by step.',
    steps: [
      {
        title: 'The starting question',
        blocks: [
          { type: 'paragraph', content: 'Do tall people have big feet? Most would say: yes, mostly. But “mostly” is not an answer you can calculate with.' },
          { type: 'paragraph', content: 'We measured 17 people: their height in cm and their shoe size. The question of this lesson: how do you measure how strongly two quantities are related – with a single number? We build it step by step from one picture.' },
        ],
      },
      {
        title: 'The scatter of points',
        blocks: [
          { type: 'paragraph', content: 'Each person is a point: their height to the right, their shoe size upwards. Such a picture is called a {{term:streudiagramm|scatter plot}}.' },
          { type: 'paragraph', content: 'Select a few points – by clicking or with “next point” – and read off how tall each person is and which shoe size they wear.' },
          { type: 'simulation', widget: PLOT, params: params.points },
          { type: 'insight', id: 'trend', revealAfterChoices: 3, paragraphs: [
            'Shoe size rises with height – the points run from bottom left to top right.',
            'But not strictly: some taller people have smaller feet. The person at 181 cm wears shoe size 40, the one at 168 cm size 42. The relation is clear, but not perfect.',
          ] },
        ],
      },
      {
        title: 'The middle and four fields',
        blocks: [
          { type: 'paragraph', content: 'What does “tall” mean? Taller than average. Show the {{term:mittelwert|means}}: $\\bar{x}$ for height, $\\bar{y}$ for shoe size.' },
          { type: 'paragraph', content: 'The two lines split the picture into four fields. The table counts how many points lie in each field.' },
          { type: 'simulation', widget: PLOT, params: params.quadrants },
          { type: 'insight', id: 'quadrants', revealAfterEachValue: { of: 'means', k: 1, min: 1 }, paragraphs: [
            'The average is 175.5 cm and shoe size 41.7. 13 of the 17 points lie top right or bottom left: whoever is taller than average mostly has bigger feet than average too – and the other way round.',
            'Only 4 points lie in the other two fields. The more points lie in the “matching” fields, the more strongly the two quantities are related.',
          ] },
        ],
      },
      {
        title: 'Deviations',
        blocks: [
          { type: 'paragraph', content: 'Counting alone is not enough: a point just beside the middle counts as much as one far out. So we measure how far each point lies from the middle.' },
          { type: 'paragraph', content: 'Select a point. Two arrows show its deviations: horizontally $x_i - \\bar{x}$, vertically $y_i - \\bar{y}$. The table gives both with their sign. Select points in different fields.' },
          { type: 'simulation', widget: PLOT, params: params.deviations },
          { type: 'insight', id: 'signs', revealAfterEachValue: { of: 'quadrant', k: 3, min: 1 }, paragraphs: [
            'The sign depends on the field: right of $\\bar{x}$, $x_i - \\bar{x}$ is positive, left of it negative. Above $\\bar{y}$, $y_i - \\bar{y}$ is positive, below it negative.',
            'Top right, both deviations are positive; bottom left, both are negative. In the other two fields they have different signs.',
          ] },
        ],
      },
      {
        title: 'The product as a rectangle',
        blocks: [
          { type: 'paragraph', content: 'Now we multiply the two deviations: $(x_i - \\bar{x})(y_i - \\bar{y})$. In the picture this is a rectangle between the point and the middle – its area is the product.' },
          { type: 'paragraph', content: 'If both deviations have the same sign, the product is positive and the rectangle green. If the signs differ, it is negative and red. The points themselves now carry that colour too. Select a few points, then “show all”.' },
          { type: 'simulation', widget: PLOT, params: params.rects },
          { type: 'insight', id: 'rectangles', revealAfterEachValue: { of: 'showAll', k: 1, min: 1 }, paragraphs: [
            'Points far out give big rectangles – the shortest and the tallest person alone more than 80 each. Points close to one of the mean lines give almost nothing, because one of their deviations is almost zero.',
            'And green clearly dominates: the four red rectangles are small. This is where the relation you saw in the scatter lives.',
          ] },
        ],
      },
      {
        title: 'The numerator',
        blocks: [
          { type: 'paragraph', content: 'Now the picture becomes a number: we add up all rectangles, the green ones positive, the red ones negative. The table and the two bars show both parts.' },
          { type: 'simulation', widget: PLOT, params: params.sums },
          { type: 'paragraph', content: 'Green adds up to about 420.98, red to about −12.33. Together that is 408.65. This sum of all products is written like this:' },
          { type: 'definition', term: 'Sum of products', formula: NUMERATOR },
          { type: 'paragraph', content: 'It becomes the numerator of the figure we are looking for: positive when the points run from bottom left to top right, negative when they fall, and close to zero when green and red rectangles cancel out.' },
          { type: 'paragraph', content: 'Dividing the sum by $n - 1$ gives the average rectangle. It is called the {{term:kovarianz|covariance}}:' },
          { type: 'definition', term: 'Covariance', formula: COVARIANCE, glossary: 'kovarianz' },
          { type: 'paragraph', content: 'For our 17 people that is $s_{xy} = 408.65 \\div 16 \\approx 25.5$.' },
        ],
      },
      {
        title: 'The trouble with the numerator',
        blocks: [
          { type: 'paragraph', content: 'Is 408.6 a lot or a little? Try a test: measure height in mm instead of cm. Nothing about the people changes.' },
          { type: 'paragraph', content: 'Switch the unit and compare picture and table.' },
          { type: 'simulation', widget: PLOT, params: params.unit },
          { type: 'insight', id: 'unit', revealAfterEachValue: { of: 'unit', k: 2, min: 1 }, paragraphs: [
            'The picture looks exactly the same, but the numerator grows tenfold: about 408.6 becomes about 4086. Every deviation in x is ten times as long in mm, and so is every rectangle.',
            'So the numerator depends on the unit – and on $n$: more people add more rectangles. Dividing by $n - 1$ fixes only the second. On its own, the sum is no measure of how strong the relation is.',
          ] },
        ],
      },
      {
        title: 'The denominator',
        blocks: [
          { type: 'paragraph', content: 'We need a yardstick that grows with the unit. You know it from the lesson “Variation and distributions”: the {{term:standardabweichung|standard deviation}} $s$, the typical deviation from the mean. Here $s_x \\approx 9.7$ cm and $s_y \\approx 2.9$ shoe sizes.' },
          { type: 'paragraph', content: 'Switch on “measure in standard deviations”: every deviation is divided by its $s$. The axes turn into z values – “this many $s$ away from the mean”. Then switch the unit.' },
          { type: 'simulation', widget: PLOT, params: params.standard },
          { type: 'insight', id: 'standard', revealAfterEachValue: { of: 'standardUnit', k: 2, min: 1 }, paragraphs: [
            'Measured in standard deviations, the result is the same in cm and in mm: the unit cancels, because $s$ is measured in the same unit as the deviation.',
            'Dividing the sum of the rectangles in standard units by $n - 1$ gives the average rectangle in standard units. This number always lies between $-1$ and $+1$ – here at 0.91.',
          ] },
          { type: 'paragraph', content: 'As a formula: each deviation divided by its standard deviation gives a z value.' },
          { type: 'definition', term: 'z value', formula: Z_SCORE },
          { type: 'paragraph', content: 'The average rectangle in standard units is Pearson’s {{term:korrelation|correlation coefficient}} $r$:' },
          { type: 'definition', term: 'Correlation coefficient', formula: R_STANDARD, glossary: 'korrelation' },
          { type: 'paragraph', content: 'Insert the z values and the numerator is once more the sum of products from step 6, while the denominator divides by both spreads. This is how the formula is usually printed:' },
          { type: 'definition', term: 'Correlation coefficient (usual form)', formula: R_PRINTED, glossary: 'korrelation' },
        ],
      },
      {
        title: 'Try it yourself',
        blocks: [
          { type: 'paragraph', content: 'Now you can change the data. Load other datasets or drag single points somewhere else with the mouse – r updates at once.' },
          { type: 'paragraph', content: 'Try all four other datasets. Watch how steep the points lie and what value r takes.' },
          { type: 'simulation', widget: PLOT, params: params.tryOut },
          { type: 'insight', id: 'line-not-slope', revealAfterEachValue: { of: 'preset', k: 4, min: 1 }, paragraphs: [
            'The steep and the flat line both have r = 1. So r does not measure how steep the points lie, but how well they lie on a straight line.',
            'The sign shows the direction: the falling line has $r = -1$. In the cloud, green and red rectangles cancel out and $r$ is close to 0.',
          ] },
        ],
      },
      {
        title: 'Where r misleads',
        blocks: [
          { type: 'paragraph', content: 'Two traps to finish. Load “Outlier”: one person lies far off the trend. Then load “U shape”. Also drag a point far away from the trend yourself.' },
          { type: 'simulation', widget: PLOT, params: params.deceptive },
          { type: 'insight', id: 'deceptive', revealAfterEachValue: { of: 'preset', k: 2, min: 1 }, paragraphs: [
            'A single point moves r a lot: with the outlier, r drops from 0.91 to about 0.67. Its big red rectangle eats a good part of the green area. So always look at the scatter plot, not just the number.',
            'In the U shape the points are tightly related – but not along a straight line. Left and right, the rectangles cancel out and $r$ is close to 0. So r = 0 means: no linear relation, not: no relation at all.',
          ] },
        ],
      },
      {
        title: 'Correlation is not causation',
        blocks: [
          { type: 'paragraph', content: '$r = 0.91$ says: height and shoe size are closely related. It does not say that one causes the other. Buying bigger shoes does not make you grow.' },
          { type: 'paragraph', content: 'Both have a common cause: the growth of the body. Such a third quantity in the background can create a strong relation without either of the two influencing the other. Whether there is a cause behind it is settled by an experiment or by knowing the subject – not by $r$.' },
          { type: 'heading', content: 'The riddle of the storks' },
          { type: 'paragraph', content: 'The classic example: where many storks breed, many children are born. Robert Matthews checked this in 2000 for 17 European countries – number of stork pairs against number of births per year. He found $r \\approx 0.62$, a clear relation. So does the stork bring the babies after all?' },
          { type: 'paragraph', content: 'The answer is a third quantity: the area of the country. A large country such as Poland or Turkey offers more room for stork nests and also has more inhabitants – hence more births. A small country such as the Netherlands has less of both. Area pushes both numbers in the same direction; there is no link between stork and child.' },
          { type: 'paragraph', content: 'The pattern is the same as with height and shoe size: two quantities, one common cause in the background. Comparing storks and births per square kilometre instead of as totals takes the area out – only then can one ask whether any relation is left.' },
          { type: 'note', content: 'Outlook: what shoe size is someone of 185 cm likely to have? $r$ only says how well a straight line fits, not which one. The next lesson looks for that line.' },
        ],
      },
      {
        title: 'Quiz',
        blocks: [
          { type: 'quiz', id: 'q-sign', question: 'A point lies in the top-left field: shorter than average, but with bigger feet. Which sign does its product $(x_i - \\bar{x})(y_i - \\bar{y})$ have?', options: [
            { text: 'positive', correct: false, feedback: 'The product is positive only if both deviations have the same sign – top right or bottom left.' },
            { text: 'negative', correct: true, feedback: 'Right: xᵢ − x̄ is negative, yᵢ − ȳ positive. The product is negative, the rectangle red.' },
            { text: 'zero', correct: false, feedback: 'It is zero only if the point lies on one of the mean lines. Top left, both deviations are non-zero.' },
          ] },
          { type: 'quiz', id: 'q-unit', question: 'You measure height in mm instead of cm. What happens to r?', options: [
            { text: 'r becomes ten times as large.', correct: false, feedback: 'That happens to the numerator. But r divides by sₓ, and sₓ also becomes ten times as large in mm.' },
            { text: 'r shrinks to a tenth.', correct: false, feedback: 'Numerator and denominator both grow by a factor of 10 – the ratio stays the same.' },
            { text: 'r stays the same.', correct: true, feedback: 'Right: measured in standard deviations, the unit drops out. You saw that in step 8.' },
          ] },
          { type: 'quiz', id: 'q-flat', question: 'All points lie exactly on a gently rising straight line. What is r?', options: [
            { text: 'r = 1', correct: true, feedback: 'Right: r measures how well the points lie on a straight line, not its slope. The flat line had r = 1 just like the steep one.' },
            { text: 'r close to 0, because the line is flat', correct: false, feedback: 'A gentle slope does not make r small. r close to 0 means: the points follow no straight line.' },
            { text: 'r equals the slope of the line', correct: false, feedback: 'r has no unit and does not depend on how steep the line is – only its direction sets the sign.' },
          ] },
          { type: 'quiz', id: 'q-cause', question: 'Between height and shoe size, r = 0.91. What follows from that?', options: [
            { text: 'Big feet make people tall.', correct: false, feedback: 'r says nothing about the direction of a cause. Here both have a common cause: growth.' },
            { text: 'The two are closely related along a line; r says nothing about the cause.', correct: true, feedback: 'Right: correlation is not causation. Only an experiment or knowledge of the subject can show whether and how a cause acts.' },
            { text: '91 % of height is determined by shoe size.', correct: false, feedback: 'r is neither a share nor a cause. It only measures how well the points lie on a straight line.' },
          ] },
        ],
      },
    ],
  },
};
