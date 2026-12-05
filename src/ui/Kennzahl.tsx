/**
 * Kennzahl-Karte im Stil des Leitstands (T-32/T-33, Konzept B; als gemeinsamer Baustein seit T-35): weisse Karte,
 * getöntes Symbol-Quadrat vor dem Titel, grosse Zahl (kleines «Fr.» davor, Rappen danach), eine Zeile Kontext, unten die
 * Handlung. Rechts neben der Zahl eine Status-Pille in der Zustandsfarbe — passt sie nicht daneben, steht sie in der
 * Titelzeile (E-39); unter xl (1280 px) gibt es keine Pille, das Quadrat trägt die Farbe. Nie abgeschnitten.
 *
 * Farben: Blau = Info / beim Kunden, Bernstein = offen / Entwurf, Grün = erledigt / bestätigt, Rot nur bei abgelaufener
 * Frist. Genutzt im Leitstand (StartLeitstand.tsx), in den Regierapporten und in der Auswertung. Die Karten stehen in
 * einem Raster mit `LEISTE_KZ` — die vier Zeilen jeder Karte liegen dort im subgrid, so stehen die Zahlen auf einer Linie.
 *
 * Nicht zu verwechseln mit `Kachel` (ui/Karten.tsx): die bleibt flach (seit T-37 ohne Farbe) für Start am Handy und Zusatzauftrag;
 * Export und Sekretariat nutzen seit T-37 diesen Baustein.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, type LucideIcon } from 'lucide-react';

export type KennzahlTon = 'blau' | 'bernstein' | 'gruen' | 'rot' | null;
export type KennzahlAktionFarbe = 'grau' | 'gruen' | 'rot';

export interface KennzahlDaten {
  titel: string;
  /** null = «–» (keine Zahl, z. B. konnte nicht laden) */
  wert: { vor?: string; zahl: string; nach?: string } | null;
  /** Eine Zeile Kontext — darf umbrechen, wird nie abgeschnitten */
  kontext: ReactNode;
  /** Zweiter Teil nach « · »; `leise` = grau, `rot` = rot (abgelaufene Frist) */
  zusatz: { text: ReactNode; leise: boolean; rot?: boolean } | null;
  /** Farbe des Symbol-Quadrats (und der Pille, wenn `pilleTon` fehlt); null = grau */
  ton: KennzahlTon;
  /** Status-Pille rechts neben der Zahl («offen», «bereit», «Frist!»); unter xl ausgeblendet */
  pille: string | null;
  /** Eigene Farbe der Pille, z. B. «Frist!» rot auf einer blauen Karte «Beim Kunden» */
  pilleTon?: KennzahlTon;
  /** Handlung unten, null = keine */
  aktion: string | null;
  aktionFarbe: KennzahlAktionFarbe;
  zustand: 'ok' | 'laedt' | 'fehler';
}

/** Raster der Karten-Leiste: vier Zeilen je Karte (Titel, Zahl, Kontext, Handlung). Spalten setzt die Seite. */
export const LEISTE_KZ = 'grid grid-rows-[auto_auto_auto_auto] gap-3 xl:gap-4';

const TON_FLAECHE: Record<Exclude<KennzahlTon, null> | 'leer', string> = {
  blau: 'bg-steel-soft text-steel', bernstein: 'bg-amber-soft text-amber-deep', gruen: 'bg-good-soft text-good-deep', rot: 'bg-accent-soft text-accent-deep', leer: 'bg-surface-2 text-ink3',
};
const AKTION_FARBE: Record<KennzahlAktionFarbe, string> = { grau: 'text-ink2', gruen: 'text-good-deep', rot: 'text-accent-deep' };
/** Karte der Vorlage K_B: weiss, 16 px Radius, schwebt — keine Linie oben (T-33). */
const KARTE_KZ = 'relative row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0 overflow-hidden rounded-[16px] bg-white px-4 pb-4 pt-[18px] text-left xl:px-[22px] xl:pb-[18px] xl:pt-5 ' +
  'shadow-[0_1px_2px_rgb(17_17_19/0.04),0_8px_24px_-14px_rgb(17_17_19/0.12)]';
const SCHWEBEN = ' transition duration-150 hover:-translate-y-px hover:shadow-[0_1px_2px_rgb(17_17_19/0.05),0_14px_30px_-14px_rgb(17_17_19/0.22)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-steel';

/**
 * Eine Kennzahl-Karte. Innen nur <span> (auch als <button> gültiges HTML). Die ganze Karte ist ein Link (`zu`) oder ein Knopf (`beiKlick`, z. B. Filter «nur diese»).
 * Beim Ladefehler (`zustand: 'fehler'`) keine Link-Karte, damit «Erneut» ein eigener Knopf bleibt.
 */
export function Kennzahl({ karte: c, symbol: Symbol, zu, beiKlick, gedrueckt, gedimmt, aktionSymbol: AktionSymbol = ArrowRight, neuLaden }: {
  karte: KennzahlDaten;
  symbol: LucideIcon;
  zu?: string;
  beiKlick?: () => void;
  /** Knopf-Karte: ist dieser Filter gewählt? (aria-pressed, Ring) */
  gedrueckt?: boolean;
  /** Knopf-Karte: ein anderer Filter ist gewählt — blasser */
  gedimmt?: boolean;
  aktionSymbol?: LucideIcon;
  neuLaden?: () => void;
}) {
  const lang = (c.wert?.zahl.length ?? 0) > 5;
  const flaeche = TON_FLAECHE[c.ton ?? 'leer'];
  const pilleFlaeche = c.pilleTon !== undefined ? TON_FLAECHE[c.pilleTon ?? 'leer'] : flaeche;
  const pille = c.pille && c.zustand === 'ok' ? c.pille : null;
  // Passt die Pille nicht neben die Zahl (langer Betrag, englischer Text, 1280 px), bricht sie in der Zeile um und wäre
  // abgeschnitten — dann steht sie rechts in der Titelzeile (E-39). Gemessen: ragt sie aus der Zeile, wandert sie hoch.
  const zeileRef = useRef<HTMLSpanElement>(null);
  const pilleRef = useRef<HTMLSpanElement>(null);
  const [oben, setOben] = useState(false);
  useLayoutEffect(() => {
    const zeile = zeileRef.current, pl = pilleRef.current;
    if (!zeile || !pl) { setOben(false); return; }
    const messen = () => setOben(pl.offsetParent === zeile && (pl.offsetTop + pl.offsetHeight > zeile.clientHeight + 0.5 || pl.offsetLeft + pl.offsetWidth > zeile.clientWidth + 0.5));
    messen();
    const ro = new ResizeObserver(messen);
    // auch die Zahl beobachten: kommt der Betrag später (oder länger), ändert sich nur ihre Breite
    ro.observe(zeile); ro.observe(pl);
    if (zeile.firstElementChild) ro.observe(zeile.firstElementChild);
    return () => ro.disconnect();
  }, [pille]);
  const pilleKlasse = 'hidden flex-none whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-semibold leading-[1.5] xl:inline-block ' + pilleFlaeche;
  const inhalt = (
    <>
      <span className="flex min-w-0 items-center gap-2 text-[12.5px] font-medium leading-[1.35] text-ink3 xl:text-[13px]">
        <span className={'grid h-6 w-6 flex-none place-items-center rounded-[7px] xl:h-7 xl:w-7 xl:rounded-[8px] ' + flaeche} aria-hidden="true">
          <Symbol strokeWidth={2} className="h-[13px] w-[13px] xl:h-[15px] xl:w-[15px]" />
        </span>
        <span className="min-w-0 flex-1">{c.titel}</span>
        {pille && oben && <span className={pilleKlasse}>{pille}</span>}
      </span>
      {/* Zahl und Pille in einer Zeile. Reicht der Platz nicht, bricht die Pille in die zweite Zeile und wird
          abgeschnitten — die Zahl nie. Unter xl (1024 px) gibt es keine Pille, das Quadrat trägt die Farbe. */}
      <span ref={zeileRef} className="relative mb-2 mt-3.5 flex h-[27px] min-w-0 flex-wrap items-center justify-between gap-x-2 self-end overflow-hidden xl:h-8">
        <span className={'block whitespace-nowrap font-semibold leading-none tracking-[-0.03em] tabular-nums text-ink ' + (lang ? 'text-[23px] xl:text-[28px]' : 'text-[27px] xl:text-[32px]')}>
          {c.zustand === 'laedt' ? <span className="inline-block h-[27px] w-28 animate-pulse rounded-lg bg-surface-2 align-middle xl:h-8" aria-busy="true" />
            : !c.wert ? '–'
              : (
                <>
                  {c.wert.vor && <small className="mr-1 text-[15px] font-medium tracking-normal text-ink3">{c.wert.vor}</small>}
                  {c.wert.zahl}
                  {c.wert.nach && <small className={(c.wert.nach.startsWith('.') ? '' : 'ml-1 ') + 'text-[15px] font-medium tracking-normal text-ink3'}>{c.wert.nach}</small>}
                </>
              )}
        </span>
        {pille && <span ref={pilleRef} aria-hidden={oben || undefined} className={pilleKlasse}>{pille}</span>}
      </span>
      <span className="block text-[13px] leading-[1.4] text-ink2 [overflow-wrap:anywhere]">
        {c.kontext}
        {c.zusatz && (
          <>
            {c.kontext && <span className="text-ink3"> · </span>}
            <span className={c.zusatz.rot ? 'font-medium text-accent-deep' : c.zusatz.leise ? 'text-ink3' : ''}>{c.zusatz.text}</span>
          </>
        )}
        {c.zustand === 'fehler' && neuLaden && (
          <>
            <span className="text-ink3"> · </span>
            <button type="button" className="link" onClick={neuLaden}>Erneut</button>
          </>
        )}
      </span>
      {c.aktion ? (
        <span className={'block pt-4 text-[12.5px] font-semibold leading-[1.35] xl:text-[13px] ' + AKTION_FARBE[c.aktionFarbe]}>
          {/* Pfeil im Textfluss: bricht die Handlung bei 1024 px um, bleibt er beim letzten Wort */}
          {c.aktion}<AktionSymbol size={14} strokeWidth={2} className="ml-1.5 inline-block align-[-2px] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </span>
      ) : <span aria-hidden="true" />}
    </>
  );
  if (c.zustand === 'fehler' || (!zu && !beiKlick)) return <div className={KARTE_KZ}>{inhalt}</div>;
  if (beiKlick) {
    return (
      <button type="button" onClick={beiKlick} aria-pressed={gedrueckt}
        className={'group ' + KARTE_KZ + SCHWEBEN + (gedrueckt ? ' ring-2 ring-ink/20 ring-offset-2 ring-offset-ground' : '') + (gedimmt ? ' opacity-55 hover:opacity-90' : '')}>
        {inhalt}
      </button>
    );
  }
  return <Link to={zu!} className={'group ' + KARTE_KZ + SCHWEBEN}>{inhalt}</Link>;
}
