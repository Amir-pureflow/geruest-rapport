/**
 * Deutschland-Fassung (T-54, Einwand E-50): findet Freitexte und Namen, die im Browser bei DE umgeschrieben würden,
 * weil sie nicht als Daten markiert sind. Läuft im Test (land_daten.test.ts) über alle .tsx in src.
 *
 * Nicht an einzelne Variablennamen gebunden, sondern an die Art des Werts: für jedes JSX-Kind `{…}` wird ermittelt,
 * welche Werte als Text auf der Seite landen können (bei `a && b` nur b, bei `a ? b : c` b und c, bei `f(x)` die
 * Argumente, bei `x.join()` x, verschachteltes JSX prüft der Besuch selbst). Endet einer davon auf einen Datenfeldnamen
 * (`kommentar`, `transkript`, `notiz`, `.hinweis`, `beschrieb`, `bezeichnung`, `kunde…`, `name`, `baustelle`, `adresse`,
 * `treffpunkt` …), muss das Kind in `<Daten>` stehen oder in einem Element mit `data-daten` / `data-bleibt-deutsch` /
 * `translate="no"`.
 *
 * `typescript` wird hereingereicht, damit diese Datei nichts importiert (läuft auch mit `node` direkt).
 */
import type * as TS from 'typescript';

/** Feldnamen, deren Wert Daten sind (Freitext von Menschen, Namen, Adressen) — als Eigenschaft oder Variable. */
export const DATEN_FELDER = new Set([
  'transkript', 'transkript_quelle', 'kommentar', 'notiz', 'beschrieb', 'bemerkung', 'nachricht',
  'bezeichnung', 'baustelle_bezeichnung', 'baustelle',
  'kunde', 'kunde_name', 'kunden_name', 'kundenname', 'kunde_email', 'ansprechperson',
  'name', 'namen', 'vorname', 'nachname', 'anzeigename', 'wer_name', 'unterschrieben_von',
  'adresse', 'strasse', 'ort', 'treffpunkt',
]);
/** Nur als Eigenschaft einer Zeile aus der Datenbank Daten (`p.hinweis`); als eigene Variable ein Hinweis der App. */
export const DATEN_FELDER_NUR_EIGENSCHAFT = new Set(['hinweis']);

/** Methoden, die den Text ihres Objekts weitergeben (`x.join(', ')`, `x.split(' ')[0]`). */
const DURCHREICHEN = new Set(['join', 'split', 'slice', 'replace', 'trim', 'toUpperCase', 'toLowerCase', 'filter', 'concat', 'get', 'at', 'pop', 'shift', 'substring', 'padStart', 'padEnd']);

const ZAHL_FUNKTION = /^(format\w*|summe\w*|geld\w*|stunden\w*|zahl\w*|anzahl\w*|chf\w*)$/;

const MARKEN = ['translate', 'data-daten', 'data-bleibt-deutsch'];

export interface Fund {
  start: number;
  ende: number;
  zeile: number;
  text: string;
  felder: string[];
}

export function ungeschuetzt(ts: typeof TS, datei: string, quelle: string): Fund[] {
  const sf = ts.createSourceFile(datei, quelle, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const funde: Fund[] = [];

  const markiert = (op: TS.JsxOpeningElement) =>
    op.tagName.getText(sf) === 'Daten' ||
    op.attributes.properties.some((a) => ts.isJsxAttribute(a) && MARKEN.includes(a.name.getText(sf))) ||
    // {...(bedingung ? { 'data-bleibt-deutsch': '' } : {})} bzw. {...bleibt}
    op.attributes.properties.some((a) => ts.isJsxSpreadAttribute(a) && /data-daten|data-bleibt-deutsch|bleibt|daten/i.test(a.getText(sf)));

  /** Welche Datenfelder können als Text herauskommen? */
  const felder = (e: TS.Expression): string[] => {
    if (ts.isParenthesizedExpression(e) || ts.isNonNullExpression(e) || ts.isAsExpression(e) || ts.isSatisfiesExpression(e)) return felder(e.expression);
    if (ts.isJsxElement(e) || ts.isJsxSelfClosingElement(e) || ts.isJsxFragment(e)) return [];
    if (ts.isArrowFunction(e) || ts.isFunctionExpression(e)) return [];
    if (ts.isIdentifier(e)) return DATEN_FELDER.has(e.text) ? [e.text] : [];
    if (ts.isPropertyAccessExpression(e)) {
      // Feste Tabellen der App (`PRUEF_TEXTE[sprache].name`, `ARTEN.find(…)?.hinweis`) sind Oberfläche
      if (tabelle(e)) return [];
      const n = e.name.text;
      return DATEN_FELDER.has(n) || DATEN_FELDER_NUR_EIGENSCHAFT.has(n) ? [n] : [];
    }
    if (ts.isElementAccessExpression(e)) {
      // `SPRACHE[code]` = Text aus einer Tabelle der App; `x.split(' ')[0]` = Teil von x
      return ts.isCallExpression(e.expression) ? felder(e.expression) : [];
    }
    if (ts.isCallExpression(e)) {
      const c = e.expression;
      if ((ts.isPropertyAccessExpression(c)) && DURCHREICHEN.has(c.name.text)) return felder(c.expression);
      if (ts.isPropertyAccessExpression(c) && c.name.text === 'map') {
        // `.map((t) => \`${t}\`)` ohne JSX: der Text kommt aus dem Objekt bzw. dem Rückgabewert
        const cb = e.arguments[0];
        if (cb && (ts.isArrowFunction(cb) || ts.isFunctionExpression(cb)) && !enthaeltJsx(cb)) {
          const rueck = ts.isArrowFunction(cb) && !ts.isBlock(cb.body) ? felder(cb.body) : [];
          return [...felder(c.expression), ...rueck];
        }
        return [];
      }
      if (enthaeltJsx(e)) return [];
      // Beträge und Zahlen (formatChf, summe, stunden …) sind keine Texte von Menschen
      if (ts.isIdentifier(c) && ZAHL_FUNKTION.test(c.text)) return [];
      return e.arguments.flatMap((a) => felder(a));
    }
    if (ts.isTemplateExpression(e)) return e.templateSpans.flatMap((s) => felder(s.expression));
    if (ts.isBinaryExpression(e)) {
      const op = e.operatorToken.kind;
      if (op === ts.SyntaxKind.AmpersandAmpersandToken) return felder(e.right);
      if (op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.PlusToken) return [...felder(e.left), ...felder(e.right)];
      return [];
    }
    if (ts.isConditionalExpression(e)) return [...felder(e.whenTrue), ...felder(e.whenFalse)];
    if (ts.isArrayLiteralExpression(e)) return e.elements.flatMap((x) => (ts.isSpreadElement(x) ? felder(x.expression) : felder(x)));
    return [];
  };
  /** Wurzel der Kette ist eine Konstante in GROSSBUCHSTABEN (Texttabelle der App). */
  const tabelle = (e: TS.Expression): boolean => {
    let x: TS.Expression = e;
    for (;;) {
      if (ts.isPropertyAccessExpression(x) || ts.isElementAccessExpression(x) || ts.isNonNullExpression(x) || ts.isParenthesizedExpression(x)) x = x.expression;
      else if (ts.isCallExpression(x)) x = x.expression;
      else break;
    }
    return ts.isIdentifier(x) && /^[A-Z][A-Z0-9_]+$/.test(x.text);
  };
  const enthaeltJsx = (n: TS.Node): boolean => {
    let ja = false;
    const such = (k: TS.Node) => { if (ja) return; if (ts.isJsxElement(k) || ts.isJsxSelfClosingElement(k) || ts.isJsxFragment(k)) { ja = true; return; } ts.forEachChild(k, such); };
    such(n);
    return ja;
  };

  const besuch = (node: TS.Node) => {
    if (ts.isJsxExpression(node) && node.expression && (ts.isJsxElement(node.parent) || ts.isJsxFragment(node.parent))) {
      const f = felder(node.expression);
      if (f.length) {
        let p: TS.Node | undefined = node.parent, ok = false;
        while (p) {
          if (ts.isJsxElement(p) && markiert(p.openingElement)) { ok = true; break; }
          p = p.parent;
        }
        if (!ok) {
          funde.push({
            start: node.getStart(sf), ende: node.getEnd(),
            zeile: sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1,
            text: node.getText(sf).slice(0, 120),
            felder: [...new Set(f)],
          });
        }
      }
    }
    ts.forEachChild(node, besuch);
  };
  besuch(sf);
  return funde;
}
