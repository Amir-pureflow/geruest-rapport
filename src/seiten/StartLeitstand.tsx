/**
 * Startseite des Bauführers am PC als «Leitstand» (T-27, Konzept B, Amir 04.12.2026) — nur mit der Zusatzfunktion
 * `funk_leitstand` (0070) und nur ab lg. Handy und iPad zeigen weiter die Kacheln (Start.tsx).
 *
 * Oben die Kennzahl-Karten (T-32, Konzept B; Farben T-33: Symbol-Quadrat + Status-Pille), in der Mitte die Freigabe-Woche als Tabelle (je Team und Tag die Stunden,
 * Freigabe beim Überfahren der Zeile — T-32), rechts nur, was den Bauführer braucht. «N Tage freigeben» gibt genau die Tage frei, die in der
 * Wochenübersicht «ohne Hinweis» sind — dieselbe Regel und dieselbe Funktion (lib/freigabe.ts). Masse aus der Vorlage
 * «Konzept B» (Render-Cache/Rapporto Konzepte Startseite).
 *
 * Keine doppelten Zahlen: das Team-Board und die Diagramm-Karten gibt es am PC nicht mehr — die Tabelle zeigt die Woche,
 * «Heute im Einsatz» den Tag.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Calendar, Check, Clock, FileText, SquareCheckBig, Users, type LucideIcon } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { addTage, ausIso, iso, kurz, kw, montag, stunden } from '../lib/datum';
import { zeitFreigeben, type FreigabeEintrag } from '../lib/freigabe';
import { kennzahlKarten, leitstand as leitstandRechnen, sammelLeiste, zeilenMarke, zellStand, type AktionFarbe, type KartenTon, type KennzahlKarte, type LeitTeam, type LeitZelle, type ZellArt } from '../lib/leitstand';
import type { TeamStand } from '../lib/kennzahlen';
import type { BrauchtDich, RegieKachel, ZusatzUebersicht } from '../lib/zusatzuebersicht';

const WOCHENTAG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MONAT = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const wt = (d: Date) => WOCHENTAG[d.getDay()].slice(0, 2);

/** Karte der Vorlage: weiss, 18 px Radius, weicher Schatten — ohne den Innenabstand von `.card` */
const KARTE = 'rounded-[18px] bg-white shadow-[0_1px_2px_rgb(17_17_19/0.04),0_10px_30px_-12px_rgb(17_17_19/0.10)]';
/** Kleine Überschrift links (Seitenkopf, Wochentabelle): normale Schreibung wie die Titel rechts (T-46, Konzept R_C) */
const LBL = 'text-[13px] font-medium text-ink3';
/** Titel der Karten rechts (R_C): 14.5 px, halbfett, normale Schreibung */
const TITEL = 'flex min-w-0 items-center gap-2 text-[14.5px] font-semibold leading-[1.3] tracking-[-0.01em] text-ink';
const LNK = 'text-[13px] font-semibold text-steel hover:underline';

export interface LeitDaten {
  eintraege: FreigabeEintrag[];
  teams: LeitTeam[];
}

export interface LeitKennzahlen {
  teamsGemeldet: number;
  teams: number;
  zuPruefen: number;
  aelterOffen: number;
  wocheMeldungen: number;
  ueberOffen: number;
}

export interface LeitFreierTag {
  grund: string;
  naechster: Date;
  /** `chef` und `bis` (ISO) liefert Start.tsx mit — fehlt ein Wert, wird er weggelassen (T-46) */
  einsaetze: { teamId: string; team: string; chef?: string | null; baustelle: string | null; bis?: string | null }[];
  /** Aktive Teams ohne Einsatz am nächsten Arbeitstag (Fusszeile «Team 1 und 5 ohne Einsatz») */
  freieTeams?: { teamId: string; team: string }[];
}

/** «Team 1 und 5», «Team 1, 4 und 5»; andere Namen ausgeschrieben («Team 1 und Gerüst Süd») */
export function teamListe(namen: string[]): string {
  if (namen.length === 0) return '';
  const nr = namen.map((n) => /^Team (\S+)$/.exec(n)?.[1] ?? null);
  const teile = nr.every((x) => x !== null) ? nr.map((x, i) => (i === 0 ? `Team ${x}` : x as string)) : namen;
  return teile.length === 1 ? teile[0] : `${teile.slice(0, -1).join(', ')} und ${teile[teile.length - 1]}`;
}

/** Kopf am PC: «Bauführer · Woche 49», «Freitag, 4. Dezember». Ohne «+ Zusatzarbeit»/«Planung» (Amir 15.11.2026). */
export function LeitKopf({ heute, rechts }: { heute: Date; rechts?: ReactNode }) {
  return (
    <header className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className={LBL}>Bauführer · Woche {kw(heute)}</p>
        <h1 className="font-display text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink">
          {WOCHENTAG[heute.getDay()]}, {heute.getDate()}. {MONAT[heute.getMonth()]}
        </h1>
      </div>
      {rechts}
    </header>
  );
}

/**
 * Farben Konzept B (T-33, Amir 05.12.2026): getöntes Symbol-Quadrat vor dem Titel und Status-Pille neben der Zahl in
 * der Zustandsfarbe. Blau = Info, Bernstein = offen, Grün = erledigt, Rot nur bei abgelaufener Frist. Ohne Aussage
 * (Regie lädt / Ladefehler) bleibt das Quadrat grau.
 */
const TON_FLAECHE: Record<Exclude<KartenTon, null> | 'leer', string> = {
  blau: 'bg-steel-soft text-steel', bernstein: 'bg-amber-soft text-amber-deep', gruen: 'bg-good-soft text-good-deep', rot: 'bg-accent-soft text-accent-deep', leer: 'bg-surface-2 text-ink3',
};
const AKTION_FARBE: Record<AktionFarbe, string> = { grau: 'text-ink2', gruen: 'text-good-deep', rot: 'text-accent-deep' };
const SYMBOL: Record<KennzahlKarte['id'], LucideIcon> = { teams: Users, freigabe: SquareCheckBig, ueber: Clock, regie: FileText };
/** Karte der Vorlage K_B: weiss, 16 px Radius, schwebt — keine Linie oben mehr (T-33). */
const KARTE_KZ = 'relative row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0 overflow-hidden rounded-[16px] bg-white px-4 pb-4 pt-[18px] text-left xl:px-[22px] xl:pb-[18px] xl:pt-5 ' +
  'shadow-[0_1px_2px_rgb(17_17_19/0.04),0_8px_24px_-14px_rgb(17_17_19/0.12)]';

/**
 * Eine Kennzahl-Karte (T-32, Konzept B): Label, grosse Zahl, eine Zeile Kontext (bricht um, nie abgeschnitten), unten
 * die Handlung nur bei Handlungsbedarf. Die ganze Karte ist ein Link. Die vier Zeilen liegen im Raster der Leiste
 * (subgrid) — so stehen die Zahlen auf einer Linie, auch wenn ein Label bei 1024 px umbricht.
 */
function Kennzahl({ karte: c, neuLaden }: { karte: KennzahlKarte; neuLaden: () => void }) {
  const lang = (c.wert?.zahl.length ?? 0) > 5;
  // «Nächster Einsatz» zeigt den Kalender, «Teams heute» die Leute
  const Symbol = c.id === 'teams' && c.titel === 'Nächster Einsatz' ? Calendar : SYMBOL[c.id];
  const flaeche = TON_FLAECHE[c.ton ?? 'leer'];
  const pille = c.pille && c.zustand === 'ok' ? c.pille : null;
  // Passt die Pille nicht neben die Zahl (langer Betrag, englischer Text, 1280 px), bricht sie in der Zeile um und wäre
  // abgeschnitten — dann steht sie rechts in der Titelzeile (E-39). Gemessen: ragt sie aus der Zeile, wandert sie hoch.
  const zeileRef = useRef<HTMLDivElement>(null);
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
  const pilleKlasse = 'hidden flex-none whitespace-nowrap rounded-full px-2 py-0.5 text-[11.5px] font-semibold leading-[1.5] xl:inline-block ' + flaeche;
  const inhalt = (
    <>
      <p className="flex min-w-0 items-center gap-2 text-[12.5px] font-medium leading-[1.35] text-ink3 xl:text-[13px]">
        <span className={'grid h-6 w-6 flex-none place-items-center rounded-[7px] xl:h-7 xl:w-7 xl:rounded-[8px] ' + flaeche} aria-hidden="true">
          <Symbol strokeWidth={2} className="h-[13px] w-[13px] xl:h-[15px] xl:w-[15px]" />
        </span>
        <span className="min-w-0 flex-1">{c.titel}</span>
        {pille && oben && <span className={pilleKlasse}>{pille}</span>}
      </p>
      {/* Zahl und Pille in einer Zeile. Reicht der Platz nicht, bricht die Pille in die zweite Zeile und wird
          abgeschnitten — die Zahl nie. Unter xl (1024 px) gibt es keine Pille, das Quadrat trägt die Farbe. */}
      <div ref={zeileRef} className="relative mb-2 mt-3.5 flex h-[27px] min-w-0 flex-wrap items-center justify-between gap-x-2 self-end overflow-hidden xl:h-8">
        <p className={'whitespace-nowrap font-semibold leading-none tracking-[-0.03em] tabular-nums text-ink ' + (lang ? 'text-[23px] xl:text-[28px]' : 'text-[27px] xl:text-[32px]')}>
          {c.zustand === 'laedt' ? <span className="inline-block h-[27px] w-28 animate-pulse rounded-lg bg-surface-2 align-middle xl:h-8" aria-busy="true" />
            : !c.wert ? '–'
              : (
                <>
                  {c.wert.vor && <small className="mr-1 text-[15px] font-medium tracking-normal text-ink3">{c.wert.vor}</small>}
                  {c.wert.zahl}
                  {c.wert.nach && <small className={(c.wert.nach.startsWith('.') ? '' : 'ml-1 ') + 'text-[15px] font-medium tracking-normal text-ink3'}>{c.wert.nach}</small>}
                </>
              )}
        </p>
        {pille && <span ref={pilleRef} aria-hidden={oben || undefined} className={pilleKlasse}>{pille}</span>}
      </div>
      <p className="text-[13px] leading-[1.4] text-ink2 [overflow-wrap:anywhere]">
        {c.kontext}
        {c.zusatz && (
          <>
            {c.kontext && <span className="text-ink3"> · </span>}
            <span className={c.zusatz.leise ? 'text-ink3' : ''}>{c.zusatz.text}</span>
          </>
        )}
        {c.zustand === 'fehler' && (
          <>
            <span className="text-ink3"> · </span>
            <button type="button" className="font-semibold text-steel hover:underline" onClick={neuLaden}>Erneut</button>
          </>
        )}
      </p>
      {c.aktion ? (
        <p className={'pt-4 text-[12.5px] font-semibold leading-[1.35] xl:text-[13px] ' + AKTION_FARBE[c.aktionFarbe]}>
          {/* Pfeil im Textfluss: bricht die Handlung bei 1024 px um, bleibt er beim letzten Wort */}
          {c.aktion}<ArrowRight size={14} strokeWidth={2} className="ml-1.5 inline-block align-[-2px] transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </p>
      ) : <span aria-hidden="true" />}
    </>
  );
  const klasse = KARTE_KZ;
  // Ladefehler: keine Link-Karte, damit «Erneut» ein eigener Knopf bleibt (kein Knopf im Link)
  if (c.zustand === 'fehler') return <div className={klasse}>{inhalt}</div>;
  return (
    <Link to={c.zu} className={'group ' + klasse + ' transition duration-150 hover:-translate-y-px hover:shadow-[0_1px_2px_rgb(17_17_19/0.05),0_14px_30px_-14px_rgb(17_17_19/0.22)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-steel'}>
      {inhalt}
    </Link>
  );
}

/** Zelle der Wochentabelle, Vorlage W_B: nur die Stunden auf einer blassen Fläche, ohne Rahmen und ohne Wort. */
const ZELLE: Record<ZellArt, string> = {
  frei: 'bg-[#eef8f2] text-good-deep hover:bg-[#e2f3e8]',
  wartet: 'bg-[#f2f6fc] text-steel hover:bg-[#e6eefa]',
  notiz: 'bg-amber-soft text-amber-deep hover:bg-[#fdebc0] after:h-[5px] after:w-[5px] after:rounded-full after:bg-amber',
  abends: 'text-[12px] font-medium text-ink3 hover:bg-[#faf9f7]',
  spaeter: 'bg-[#fbfaf8]',
  leer: 'font-medium text-[#c5c0b6] hover:bg-[#faf9f7]',
};

/**
 * Eine Zelle: Link in die Wochenübersicht auf Tag und Team (wie bisher). Beim Überfahren oder mit der Tastatur
 * erscheint darunter eine kleine Infokarte (Team, Tag, Stunden, Stand) — W_B_hover.
 */
function Zelle({ z, team, tag }: { z: LeitZelle; team: string; tag: string }) {
  const mitZahl = z.art === 'frei' || z.art === 'wartet' || z.art === 'notiz';
  const stand = (mitZahl ? `${stunden(z.min)} h · ` : '') + zellStand(z.art);
  return (
    <Link to={z.zu} aria-label={`${team}, ${tag}: ${stand}`}
      className={'group/zelle relative flex h-[42px] items-center justify-center gap-1.5 rounded-[10px] text-[14px] font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-steel ' + ZELLE[z.art]}>
      {mitZahl ? stunden(z.min) : z.art === 'abends' ? 'abends' : z.art === 'leer' ? '–' : ''}
      {z.art !== 'spaeter' && (
        <span role="tooltip" className="pointer-events-none absolute left-1/2 top-[calc(100%+8px)] z-20 hidden -translate-x-1/2 whitespace-nowrap rounded-[10px] bg-white px-[11px] py-2 text-left text-[12px] font-normal leading-[1.4] text-ink2 shadow-[0_0_0_1px_rgb(17_17_19/0.06),0_12px_28px_-10px_rgb(17_17_19/0.28)] group-hover/zelle:block group-focus-visible/zelle:block">
          <b className="block text-[12.5px] font-semibold text-ink">{team} · {tag}</b>
          <span className="block">{stand}</span>
          <span className="block text-[12px] font-semibold text-steel">In der Wochenübersicht öffnen ›</span>
        </span>
      )}
    </Link>
  );
}

function Punkt({ farbe }: { farbe: string }) {
  return <i className={'mt-[6px] inline-block h-2 w-2 flex-none rounded-full ' + farbe} aria-hidden="true" />;
}

export function StartLeitstand({ k, regie, rz, regieFehler, leit, leitFehler, einsatz, stand, frei, freigabeMo, heute, darfFreigeben, neuLaden }: {
  k: LeitKennzahlen;
  regie: boolean;
  rz: { kachel: RegieKachel; zusatz: ZusatzUebersicht; braucht?: BrauchtDich[] } | null;
  regieFehler: string;
  leit: LeitDaten | null;
  leitFehler: string;
  einsatz: Record<string, string[]> | null;
  stand: TeamStand[] | null;
  frei: LeitFreierTag | null;
  freigabeMo: Date;
  heute: Date;
  darfFreigeben: boolean;
  neuLaden: () => Promise<void> | void;
}) {
  const heuteIso = iso(heute);
  const vorwoche = iso(addTage(montag(heute), -7));
  const l = leit ? leitstandRechnen(leit.eintraege, leit.teams, freigabeMo, heuteIso, regie) : null;
  const [userId, setUserId] = useState<string | null>(null);
  const [speichert, setSpeichert] = useState<string | null>(null);
  const [meldung, setMeldung] = useState<{ text: string; art: 'ok' | 'fehler' } | null>(null);
  useEffect(() => {
    if (!supabase) return;
    void supabase.auth.getUser().then(({ data }) => setUserId(data.user?.id ?? null));
  }, []);

  /** Freigeben wie in der Wochenübersicht — dieselbe Funktion, danach neu laden, Fehler sichtbar. */
  async function freigeben(liste: FreigabeEintrag[], wer: string, was: string) {
    if (!supabase || !userId || speichert || liste.length === 0) return;
    setSpeichert(wer);
    setMeldung(null);
    const fehler = await zeitFreigeben(supabase, liste, userId);
    setMeldung(fehler ? { text: 'Freigabe fehlgeschlagen: ' + fehler, art: 'fehler' } : { text: `${was} freigegeben ✓`, art: 'ok' });
    try { await neuLaden(); } finally { setSpeichert(null); }
  }

  /* ── Kennzahl-Karten (T-32, Konzept B) ── */
  const karten = kennzahlKarten({
    k, l, regie, darfFreigeben,
    fehlend: stand ? stand.filter((t) => !t.gemeldetUm).map((t) => t.bezeichnung) : null,
    frei: frei ? { grund: frei.grund, tag: WOCHENTAG[frei.naechster.getDay()], teams: new Set(frei.einsaetze.map((e) => e.teamId)).size } : null,
    regieKachel: rz ? rz.kachel : null,
    regieFehler: !!regieFehler,
    zu: {
      teams: '/heute', planung: '/planung',
      freigabe: `/cockpit?woche=${k.aelterOffen > 0 ? iso(freigabeMo) : iso(montag(heute))}`,
      ueber: `/cockpit?woche=${vorwoche}`, regie: '/regie',
    },
  });
  const leiste = (
    <div className={'grid grid-rows-[auto_auto_auto_auto] gap-3 xl:gap-4 ' + (karten.length === 4 ? 'grid-cols-4' : 'grid-cols-3')}>
      {karten.map((c) => <Kennzahl key={c.id} karte={c} neuLaden={() => void neuLaden()} />)}
    </div>
  );

  /* ── Wochentabelle (T-32, Konzept B der Wochen-Runde «Aktion beim Hover») ── */
  const mo = freigabeMo;
  const sammel = l ? sammelLeiste(l) : null;
  const gesperrt = !userId || speichert !== null;
  const tabelle = (
    <section className={KARTE + ' min-w-0 self-start px-6 pt-5'}>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className={LBL}>Woche {kw(mo)} · Stunden je Team</p>
          <p className="mt-1 text-[15px] font-semibold text-ink">
            {!l ? ' ' : l.gesamtTage === 0 ? 'In dieser Woche hat noch kein Team gemeldet' : `${l.freiTage} von ${l.gesamtTage} ${l.gesamtTage === 1 ? 'Tag' : 'Tagen'} freigegeben`}
          </p>
        </div>
        <Link to={`/cockpit?woche=${iso(mo)}`} className={LNK + ' shrink-0'}>Wochenübersicht ›</Link>
      </div>
      {sammel && (
        <div className="mt-4 flex items-center justify-between gap-4 rounded-[12px] border border-line bg-[#faf9f7] py-2.5 pl-4 pr-2.5">
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-ink2">
            <i className={'inline-block h-1.5 w-1.5 flex-none rounded-full ' + (sammel.knopf ? 'bg-steel' : 'bg-amber')} aria-hidden="true" />
            <b className="font-semibold text-ink">{sammel.fett}</b>
            <span>{sammel.text}</span>
            {sammel.rest && <span className="text-ink3">· {sammel.rest}</span>}
          </p>
          {darfFreigeben && sammel.knopf && l && (
            <button type="button" disabled={gesperrt} onClick={() => void freigeben(l.freigebbar, 'alle', `${l.freigebbarTage} ${l.freigebbarTage === 1 ? 'Tag' : 'Tage'}`)}
              className="inline-flex flex-none items-center gap-[7px] whitespace-nowrap rounded-[10px] bg-[linear-gradient(180deg,#25ad60,var(--color-good))] px-3.5 py-[9px] text-[13px] font-semibold leading-none text-white shadow-[0_1px_2px_rgb(21_115_61/0.35),0_6px_14px_-8px_rgb(31_157_85/0.55),inset_0_1px_0_rgb(255_255_255/0.22)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60">
              <Check size={14} strokeWidth={2.2} aria-hidden="true" />{speichert === 'alle' ? 'Speichert …' : sammel.knopf}
            </button>
          )}
        </div>
      )}
      {leitFehler && !l && (
        <p className="my-6 text-center text-sm text-ink3">
          Konnte nicht laden: {leitFehler}{' '}
          <button type="button" className="font-semibold text-steel underline" onClick={() => void neuLaden()}>Nochmals</button>
        </p>
      )}
      {!l && !leitFehler && <div className="my-4 h-[280px] animate-pulse rounded-[12px] bg-surface-2" aria-busy="true" />}
      {l && (
        <table className="mt-2.5 w-full table-fixed border-separate border-spacing-x-0 border-spacing-y-1">
          <colgroup>
            <col className="w-[118px] xl:w-[150px]" />
            {l.tage.map((d) => <col key={d} />)}
            <col className="w-[112px] xl:w-[128px]" />
          </colgroup>
          <thead>
            <tr>
              <th />
              {l.tage.map((d) => {
                const dt = ausIso(d);
                const heu = d === heuteIso;
                return (
                  <th key={d} className={'px-0 py-1 text-center text-[12px] ' + (heu ? 'font-semibold text-ink' : 'font-medium text-ink3')}>
                    {wt(dt)} {dt.getDate()}.{heu && <><i className="ml-[5px] inline-block h-[5px] w-[5px] -translate-y-0.5 rounded-full bg-accent" aria-hidden="true" /><span className="sr-only"> heute</span></>}
                  </th>
                );
              })}
              <th />
            </tr>
          </thead>
          <tbody>
            {l.zeilen.map((z) => {
              const id = z.teamId || 'ohne';
              const marke = zeilenMarke(z);
              const ersteNotiz = z.zellen.find((c) => c.art === 'notiz');
              const knopf = darfFreigeben && z.freigebbarTage > 0;
              const laeuft = speichert === id;
              const hell = 'transition-colors group-hover/zeile:bg-[#faf9f7] group-focus-within/zeile:bg-[#faf9f7]';
              return (
                <tr key={id} className="group/zeile">
                  <td className={'rounded-l-[12px] pl-2 pr-2.5 text-left align-middle ' + hell}>
                    <b className="block truncate text-[14px] font-semibold text-ink">{z.team}</b>
                    <small className="block truncate text-[12px] text-ink3">{z.chef ?? ' '}</small>
                  </td>
                  {z.zellen.map((c) => (
                    <td key={c.datum} className={'px-[3px] text-center ' + hell}><Zelle z={c} team={z.team} tag={`${wt(ausIso(c.datum))} ${kurz(ausIso(c.datum))}`} /></td>
                  ))}
                  <td className={'whitespace-nowrap rounded-r-[12px] pr-1.5 text-right ' + hell}>
                    {/* Ruhe: Marke. Überfahren, Tastatur-Fokus in der Zeile oder Touch (kein Hover): der Knopf «N freigeben». */}
                    {marke.art === 'offen' && (
                      <span className={'items-center gap-1.5 rounded-full bg-[#f2f6fc] px-2.5 py-1 text-[12.5px] font-semibold text-steel ' +
                        (knopf ? (laeuft ? 'hidden' : 'inline-flex group-hover/zeile:hidden group-focus-within/zeile:hidden [@media(hover:none)]:hidden') : 'inline-flex')}>
                        <i className="inline-block h-1.5 w-1.5 rounded-full bg-steel" aria-hidden="true" />{marke.text}
                      </span>
                    )}
                    {knopf && (
                      <button type="button" disabled={gesperrt}
                        aria-label={`${z.team}: ${z.freigebbarTage} ${z.freigebbarTage === 1 ? 'Tag' : 'Tage'} ohne Hinweis freigeben`}
                        onClick={() => void freigeben(z.freigebbar, id, `${z.team}: ${z.freigebbarTage} ${z.freigebbarTage === 1 ? 'Tag' : 'Tage'}`)}
                        className={'items-center whitespace-nowrap rounded-[10px] bg-good-soft px-[11px] py-[7px] text-[12.5px] font-semibold leading-none text-good-deep transition hover:bg-[#d3eedd] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-good disabled:cursor-not-allowed disabled:opacity-60 ' +
                          (laeuft ? 'inline-flex' : 'hidden group-hover/zeile:inline-flex group-focus-within/zeile:inline-flex [@media(hover:none)]:inline-flex')}>
                        {laeuft ? 'Speichert …' : `${z.freigebbarTage} freigeben`}
                      </button>
                    )}
                    {marke.art === 'notiz' && ersteNotiz && (
                      <Link to={ersteNotiz.zu} className="inline-flex items-center gap-1.5 rounded-full bg-amber-soft px-2.5 py-1 text-[12.5px] font-semibold text-amber-deep hover:underline">
                        <i className="inline-block h-1.5 w-1.5 rounded-full bg-amber" aria-hidden="true" />{marke.text}
                      </Link>
                    )}
                    {marke.art === 'frei' && (
                      <span className="inline-flex items-center gap-[5px] text-[12.5px] text-ink3"><Check size={13} strokeWidth={2} className="text-good" aria-hidden="true" />{marke.text}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 pb-[18px] pt-3 text-[12px] text-ink3">
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          <span className="flex items-center gap-1.5"><i className="block h-3 w-3 rounded-[4px] bg-[#e0f2e7]" />freigegeben</span>
          <span className="flex items-center gap-1.5"><i className="block h-3 w-3 rounded-[4px] bg-[#e3ecf8]" />wartet auf dich</span>
          <span className="flex items-center gap-1.5"><i className="block h-3 w-3 rounded-[4px] bg-[#fbe6b5]" />Überstunden · Notiz</span>
        </div>
        {darfFreigeben && l && l.freigebbarTage > 0 && (
          <>
            <span className="[@media(hover:none)]:hidden">Zeile überfahren zum Freigeben</span>
            <span className="hidden [@media(hover:none)]:inline">Knopf rechts gibt die Zeile frei</span>
          </>
        )}
      </div>
      {meldung && (
        <p role="status" className={'-mt-2 pb-4 text-right text-[13px] font-semibold ' + (meldung.art === 'ok' ? 'text-good-deep' : 'text-accent-deep')}>{meldung.text}</p>
      )}
    </section>
  );

  /* ── Rechte Spalte ── */
  // Braucht dich: Regie (Fristen, Rückfragen, Nachträge) und die Tage mit Hinweis der Freigabe-Woche — gibt es auch ohne Regie
  const hinweise: BrauchtDich[] = (l?.zeilen ?? []).flatMap((z) => z.zellen.filter((c) => c.art === 'notiz').map((c) => ({
    id: `notiz-${z.teamId}-${c.datum}`,
    dringend: false,
    titel: `${z.team} · ${wt(ausIso(c.datum))} ${kurz(ausIso(c.datum))}`,
    unter: `Team meldet ${stunden(c.min)} h mit Hinweis`,
    aktion: 'Notiz lesen',
    zu: c.zu,
  })));
  const braucht = [...(regie ? rz?.braucht ?? [] : []), ...hinweise];
  const MAX = 5;
  const brauchtKarte = (
    <section className={KARTE + ' min-w-0 px-5 py-[18px]'}>
      <h2 className={TITEL + ' min-h-6'}>
        Braucht dich
        {braucht.length > 0 && (
          <span className={'inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-[11.5px] font-semibold tabular-nums ' +
            (braucht.some((b) => b.dringend) ? 'bg-accent-soft text-accent-deep' : 'bg-amber-soft text-amber-deep')}>{braucht.length}</span>
        )}
      </h2>
      {braucht.length === 0 ? (
        <p className="pt-3 text-[13px] text-ink3">Nichts offen.</p>
      ) : (
        <ul className="mt-2">
          {braucht.slice(0, MAX).map((b, i) => (
            <li key={b.id} className={'flex gap-3 py-3 last:pb-0 ' + (i > 0 ? 'border-t border-line' : '')}>
              <Punkt farbe={b.dringend ? 'bg-accent' : 'bg-amber'} />
              <div className="min-w-0 flex-1">
                <b className="block [overflow-wrap:anywhere] text-[13.5px] font-semibold text-ink">{b.titel}</b>
                <small className="mt-0.5 block [overflow-wrap:anywhere] text-[12.5px] text-ink3">{b.unter}</small>
                <Link to={b.zu} className={LNK + ' mt-1.5 inline-block'}>{b.aktion} ›</Link>
              </div>
            </li>
          ))}
          {braucht.length > MAX && (
            <li className="border-t border-line pt-3 text-[12.5px] text-ink3">
              und {braucht.length - MAX} weitere — <Link to={`/cockpit?woche=${iso(freigabeMo)}`} className={LNK}>Wochenübersicht ›</Link>
            </li>
          )}
        </ul>
      )}
    </section>
  );

  /* ── Gemeinsame Karte «Regie und Zusatz» + Einsatz (T-46, Konzept R_C) ── */
  const stufen = rz?.zusatz.stufen;
  const STUFE = [
    { key: 'offen' as const, text: 'offen', balken: 'bg-amber', zu: stufen && stufen.offenAuftraege === 0 && stufen.offen > 0 ? '/regie?stand=entwurf' : '/zusatzauftrag', breite: 'minmax(0,.8fr)' },
    { key: 'beim_kunden' as const, text: 'beim Kunden', balken: 'bg-steel', zu: '/regie?stand=kunde', breite: 'minmax(0,1.3fr)' },
    { key: 'bestaetigt' as const, text: 'bestätigt', balken: 'bg-good', zu: '/regie?stand=bestaetigt', breite: 'minmax(0,1fr)' },
  ];
  const summe = stufen ? stufen.offen + stufen.beim_kunden + stufen.bestaetigt : 0;
  const nachtraege = stufen?.wartetUnterschrift ?? 0;
  const regieAbschnitt = regie && (
    <div className="px-5 py-[18px]">
      <div className="flex min-h-6 items-center justify-between gap-3">
        <h2 className={TITEL}>Regie und Zusatz</h2>
        <Link to="/regie" className={LNK + ' whitespace-nowrap'}>Alle ›</Link>
      </div>
      {stufen ? (
        <>
          {regieFehler && <p className="mt-2 text-[12px] text-ink3">Stand von vorhin — konnte nicht neu laden. <button type="button" className="font-semibold text-steel underline" onClick={() => void neuLaden()}>Erneut</button></p>}
          {/* Dreiteiliger Balken im Verhältnis der Anzahlen; leere Teile fallen weg, ganz leer bleibt eine graue Linie */}
          <div className="mt-4 flex h-1.5 gap-[3px]" aria-hidden="true">
            {summe === 0 ? <i className="block h-full flex-1 rounded-[3px] bg-surface-2" />
              : STUFE.filter((x) => stufen[x.key] > 0).map((x) => <i key={x.key} className={'block h-full rounded-[3px] ' + x.balken} style={{ flex: stufen[x.key] }} />)}
          </div>
          <div className="mt-1.5 grid" style={{ gridTemplateColumns: STUFE.map((x) => x.breite).join(' ') }}>
            {STUFE.map((x, i) => (
              <Link key={x.key} to={x.zu}
                className={'group/stufe block min-h-11 min-w-0 py-1.5 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-steel ' + (i === 0 ? 'pr-2' : 'border-l border-line pl-3.5 pr-1')}>
                <b className="block text-[24px] font-semibold leading-[1.2] tracking-[-0.03em] tabular-nums text-ink group-hover/stufe:text-steel">{stufen[x.key]}</b>
                <span className="mt-0.5 flex items-baseline gap-1.5 text-[12.5px] leading-[1.35] text-ink3">
                  <i className={'inline-block h-1.5 w-1.5 flex-none -translate-y-px rounded-full ' + x.balken} aria-hidden="true" />
                  <span className="min-w-0">{x.text}</span>
                </span>
              </Link>
            ))}
          </div>
          {nachtraege > 0 && (
            <Link to="/zusatzauftrag" className="group/nt -mb-2.5 mt-0.5 flex min-h-11 items-center gap-2 text-[12.5px] text-ink2">
              <i className="inline-block h-1.5 w-1.5 flex-none rounded-full bg-amber" aria-hidden="true" />
              <span className="min-w-0 flex-1">{nachtraege === 1 ? '1 Nachtrag ohne Unterschrift' : `${nachtraege} Nachträge ohne Unterschrift`}</span>
              <span className={LNK + ' flex-none whitespace-nowrap group-hover/nt:underline'}>Öffnen ›</span>
            </Link>
          )}
        </>
      ) : regieFehler ? (
        <p className="mt-3 text-[13px] text-ink3">Konnte nicht laden: {regieFehler} <button type="button" className="font-semibold text-steel underline" onClick={() => void neuLaden()}>Erneut</button></p>
      ) : (
        <div className="mt-4 h-[74px] animate-pulse rounded-[12px] bg-surface-2" aria-busy="true" />
      )}
    </div>
  );

  // Einsatz: gemeldete Baustelle, sonst die geplante. Freier Tag: der nächste Arbeitstag (Zahlen und Abfragen wie bisher).
  type EinsatzZeile = { id: string; team: string; chef: string | null; ort: string | null; rechts: ReactNode };
  const einsatzZeilen: EinsatzZeile[] = frei
    ? [...new Map(frei.einsaetze.map((e) => [e.teamId, e])).values()].map((e) => {
      const alle = frei.einsaetze.filter((x) => x.teamId === e.teamId);
      // «bis» nur, wenn es eindeutig ist (mehrere Einsätze mit verschiedenem Ende: weglassen statt raten)
      const bis = new Set(alle.map((x) => x.bis ?? null));
      const ende = bis.size === 1 ? [...bis][0] : null;
      return {
        id: e.teamId, team: e.team, chef: e.chef ?? null,
        ort: alle.map((x) => x.baustelle ?? 'Baustelle').join(' · '),
        rechts: ende ? <span className="whitespace-nowrap text-[12.5px] tabular-nums text-ink3">{`bis ${kurz(ausIso(ende))}`}</span> : null,
      };
    })
    : (stand ?? []).map((t) => ({
      id: t.id,
      team: t.bezeichnung,
      chef: t.chefmonteur,
      ort: t.gemeldetUm && t.baustelle ? (t.anzahlBaustellen > 1 ? `${t.anzahlBaustellen} Baustellen` : t.baustelle) : (einsatz?.[t.id]?.join(' · ') ?? null),
      rechts: t.gemeldetUm
        ? <span className="inline-flex items-center gap-[5px] whitespace-nowrap text-[12.5px] tabular-nums text-ink2"><Check size={14} strokeWidth={2.2} className="text-good" aria-hidden="true" /><span className="sr-only">gemeldet um </span>{t.gemeldetUm}</span>
        : null,
    }));
  // Werktag: wer fehlt. Hat noch kein Team gemeldet (morgens), bleibt es ruhig — die Teams melden am Abend.
  const gemeldet = stand ? stand.filter((t) => t.gemeldetUm).length : 0;
  const fehlend = stand && gemeldet > 0 ? stand.filter((t) => !t.gemeldetUm).map((t) => t.bezeichnung) : [];
  const fehltPille = <span className="whitespace-nowrap rounded-full bg-amber-soft px-2 py-px text-[11.5px] font-semibold leading-[1.6] text-amber-deep">fehlt</span>;
  const freieTeams = frei && frei.einsaetze.length > 0 ? (frei.freieTeams ?? []).map((t) => t.team) : [];
  const fuss: { text: string; link: string; zu: string } | null = frei
    ? (freieTeams.length > 0 ? { text: `${teamListe(freieTeams)} ohne Einsatz`, link: 'Planung ›', zu: '/planung' } : null)
    : fehlend.length > 0 ? { text: `${teamListe(fehlend)} ${fehlend.length === 1 ? 'fehlt' : 'fehlen'} noch`, link: 'Tagesübersicht ›', zu: '/heute' } : null;
  const einsatzTeams = frei ? new Set(frei.einsaetze.map((e) => e.teamId)).size : 0;
  const einsatzMeta = frei
    ? `${wt(frei.naechster)} ${kurz(frei.naechster)}` + (einsatzTeams > 0 ? ` · ${einsatzTeams} ${einsatzTeams === 1 ? 'Team' : 'Teams'}` : '')
    : stand && stand.length > 0 ? (gemeldet === 0 ? 'melden am Abend' : `${gemeldet} von ${stand.length} gemeldet`) : '';

  const einsatzAbschnitt = (
    <div className={'px-5 py-[18px] ' + (regie ? 'border-t border-line' : '')}>
      <div className="flex min-h-6 items-center justify-between gap-3">
        <h2 className={TITEL}>{frei ? 'Nächster Einsatz' : 'Heute im Einsatz'}</h2>
        {einsatzMeta && <span className="whitespace-nowrap text-[12.5px] font-medium tabular-nums text-ink3">{einsatzMeta}</span>}
      </div>
      {einsatzZeilen.length === 0 ? (
        <p className="pt-3 text-[13px] text-ink3">{frei ? 'Noch nichts geplant.' : stand ? 'Keine aktiven Teams.' : ' '}</p>
      ) : (
        <ul className="mt-2">
          {einsatzZeilen.map((e, i) => {
            const rechts = e.rechts ?? (!frei && gemeldet > 0 ? fehltPille : null);
            return (
              <li key={e.id} className={'py-2.5 last:pb-0 ' + (i > 0 ? 'border-t border-line' : 'pt-1.5')}>
                <b className={'block text-[13.5px] font-semibold leading-[1.4] [overflow-wrap:anywhere] ' + (e.ort ? 'text-ink' : 'font-medium text-ink3')}>{e.ort ?? 'nicht eingeplant'}</b>
                <span className="mt-px flex items-center justify-between gap-3 text-[12.5px] text-ink3">
                  <span className="min-w-0 [overflow-wrap:anywhere]">{e.chef ? `${e.team} · ${e.chef}` : e.team}</span>
                  {rechts}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  const regieEinsatzKarte = (
    <section className={KARTE + ' min-w-0 overflow-hidden'}>
      {regieAbschnitt}
      {einsatzAbschnitt}
      {fuss && (
        <div className="flex items-center justify-between gap-3 border-t border-line bg-[#faf9f7] px-5 py-3 text-[12.5px] text-ink3">
          <span className="min-w-0 [overflow-wrap:anywhere]">{fuss.text}</span>
          <Link to={fuss.zu} className={LNK + ' flex-none whitespace-nowrap'}>{fuss.link}</Link>
        </div>
      )}
    </section>
  );

  return (
    <div>
      {leiste}
      <div className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_330px]">
        {tabelle}
        <div className="grid min-w-0 grid-cols-1 content-start items-start gap-5 lg:max-xl:grid-cols-2">
          {brauchtKarte}
          {regieEinsatzKarte}
        </div>
      </div>
    </div>
  );
}
