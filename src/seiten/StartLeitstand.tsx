/**
 * Startseite des Bauführers am PC als «Leitstand» (T-27, Konzept B, Amir 04.12.2026) — nur mit der Zusatzfunktion
 * `funk_leitstand` (0070) und nur ab lg. Handy und iPad zeigen weiter die Kacheln (Start.tsx).
 *
 * Oben eine weisse Zahlenleiste statt vier bunter Kacheln, in der Mitte die Freigabe-Woche als Tabelle (je Team und Tag
 * die Stunden mit Stand), rechts nur, was den Bauführer braucht. «N Tage freigeben» gibt genau die Tage frei, die in der
 * Wochenübersicht «ohne Hinweis» sind — dieselbe Regel und dieselbe Funktion (lib/freigabe.ts). Masse aus der Vorlage
 * «Konzept B» (Render-Cache/Rapporto Konzepte Startseite).
 *
 * Keine doppelten Zahlen: das Team-Board und die Diagramm-Karten gibt es am PC nicht mehr — die Tabelle zeigt die Woche,
 * «Heute im Einsatz» den Tag.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { addTage, ausIso, iso, kurz, kw, montag, stunden } from '../lib/datum';
import { zeitFreigeben, type FreigabeEintrag } from '../lib/freigabe';
import { kennzahlKarten, leitstand as leitstandRechnen, type KartenTon, type KennzahlKarte, type LeitTeam, type LeitZelle, type ZellArt } from '../lib/leitstand';
import type { TeamStand } from '../lib/kennzahlen';
import type { BrauchtDich, RegieKachel, ZusatzUebersicht } from '../lib/zusatzuebersicht';

const WOCHENTAG = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];
const MONAT = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const wt = (d: Date) => WOCHENTAG[d.getDay()].slice(0, 2);

/** Karte der Vorlage: weiss, 18 px Radius, weicher Schatten — ohne den Innenabstand von `.card` */
const KARTE = 'rounded-[18px] bg-white shadow-[0_1px_2px_rgb(17_17_19/0.04),0_10px_30px_-12px_rgb(17_17_19/0.10)]';
/** Kleine Überschrift der Vorlage (.lbl): 11 px, Versalien, gesperrt */
const LBL = 'text-[11px] font-semibold uppercase tracking-[0.08em] text-ink3';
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
  einsaetze: { teamId: string; team: string; baustelle: string | null }[];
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

const TON_LINIE: Record<Exclude<KartenTon, null>, string> = { blau: 'before:bg-steel', bernstein: 'before:bg-amber', rot: 'before:bg-accent' };
const TON_AKTION: Record<Exclude<KartenTon, null>, string> = { blau: 'text-steel', bernstein: 'text-amber-deep', rot: 'text-accent-deep' };
/** Karte der Vorlage K_B: weiss, 16 px Radius, schwebt; oben bei Bedarf eine 2 px-Linie (Farbe = Ton). */
const KARTE_KZ = 'relative row-span-4 grid min-w-0 grid-rows-subgrid gap-y-0 overflow-hidden rounded-[16px] bg-white px-4 pb-4 pt-[18px] text-left xl:px-[22px] xl:pb-[18px] xl:pt-5 ' +
  'shadow-[0_1px_2px_rgb(17_17_19/0.04),0_8px_24px_-14px_rgb(17_17_19/0.12)] ' +
  'before:absolute before:inset-x-0 before:top-0 before:h-[2px]';

/**
 * Eine Kennzahl-Karte (T-32, Konzept B): Label, grosse Zahl, eine Zeile Kontext (bricht um, nie abgeschnitten), unten
 * die Handlung nur bei Handlungsbedarf. Die ganze Karte ist ein Link. Die vier Zeilen liegen im Raster der Leiste
 * (subgrid) — so stehen die Zahlen auf einer Linie, auch wenn ein Label bei 1024 px umbricht.
 */
function Kennzahl({ karte: c, neuLaden }: { karte: KennzahlKarte; neuLaden: () => void }) {
  const lang = (c.wert?.zahl.length ?? 0) > 5;
  const inhalt = (
    <>
      <p className="text-[12.5px] font-medium leading-[1.35] text-ink3 xl:text-[13px]">{c.titel}</p>
      <p className={'mb-2 mt-3.5 self-end whitespace-nowrap font-semibold leading-none tracking-[-0.03em] tabular-nums text-ink ' + (lang ? 'text-[23px] xl:text-[28px]' : 'text-[27px] xl:text-[32px]')}>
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
      {c.aktion && c.ton ? (
        <p className={'flex items-center gap-1.5 pt-4 text-[13px] font-semibold ' + TON_AKTION[c.ton]}>
          {c.aktion}<ArrowRight size={14} strokeWidth={2} className="transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
        </p>
      ) : <span aria-hidden="true" />}
    </>
  );
  const klasse = KARTE_KZ + ' ' + (c.ton ? TON_LINIE[c.ton] : 'before:hidden');
  // Ladefehler: keine Link-Karte, damit «Erneut» ein eigener Knopf bleibt (kein Knopf im Link)
  if (c.zustand === 'fehler') return <div className={klasse}>{inhalt}</div>;
  return (
    <Link to={c.zu} className={'group ' + klasse + ' transition duration-150 hover:-translate-y-px hover:shadow-[0_1px_2px_rgb(17_17_19/0.05),0_14px_30px_-14px_rgb(17_17_19/0.22)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-steel'}>
      {inhalt}
    </Link>
  );
}

/** Zelle der Wochentabelle (.c der Vorlage) */
const ZELLE: Record<ZellArt, string> = {
  frei: 'bg-good-soft text-good-deep',
  wartet: 'bg-white text-steel shadow-[inset_0_0_0_1.5px_#9fbfe6]',
  notiz: 'bg-amber-soft text-amber-deep',
  abends: 'border-[1.5px] border-dashed border-line-strong text-[12px] font-medium text-ink3',
  spaeter: 'border-[1.5px] border-dashed border-line text-[12px] font-medium text-ink3/60',
  leer: 'bg-surface-2 font-medium text-[#bdb8ae]',
};
const ZELL_WORT: Record<ZellArt, string> = { frei: '✓ frei', wartet: 'wartet', notiz: 'Notiz', abends: 'abends', spaeter: '', leer: '–' };

function Zelle({ z, team, tag }: { z: LeitZelle; team: string; tag: string }) {
  const mitZahl = z.art === 'frei' || z.art === 'wartet' || z.art === 'notiz';
  const titel = `${team}, ${tag}: ` + (mitZahl
    ? `${stunden(z.min)} h · ${z.art === 'frei' ? 'freigegeben' : z.art === 'notiz' ? 'Team meldet einen Hinweis — Notiz lesen' : 'wartet auf Freigabe'}`
    : z.art === 'abends' ? 'meldet am Abend' : z.art === 'spaeter' ? 'noch nicht' : 'kein Einsatz');
  return (
    <Link to={z.zu} title={titel} aria-label={titel}
      className={'flex h-[46px] flex-col items-center justify-center rounded-[11px] text-[14px] font-semibold tabular-nums transition hover:-translate-y-px hover:shadow-[0_6px_14px_-8px_rgb(17_17_19/0.35)] ' + ZELLE[z.art]}>
      {mitZahl ? (
        <>
          <span className="leading-tight">{stunden(z.min)}</span>
          <small className="mt-px text-[10.5px] font-medium leading-tight opacity-85">{ZELL_WORT[z.art]}</small>
        </>
      ) : ZELL_WORT[z.art]}
    </Link>
  );
}

function Knopf({ children, onClick, gesperrt, dunkel }: { children: ReactNode; onClick: () => void; gesperrt: boolean; dunkel?: boolean }) {
  return (
    <button type="button" onClick={onClick} disabled={gesperrt}
      className={'inline-flex items-center gap-2 whitespace-nowrap rounded-[11px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 ' +
        (dunkel ? 'bg-ink px-[15px] py-[9px] text-[13.5px] text-white hover:bg-ink2' : 'border border-line-strong bg-white px-[11px] py-[6px] text-[12.5px] text-ink hover:bg-ground')}>
      {children}
    </button>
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

  /* ── Wochentabelle ── */
  const mo = freigabeMo;
  const tabelle = (
    <section className={KARTE + ' min-w-0 self-start px-6 pt-5'}>
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className={LBL}>Woche {kw(mo)} · Stunden je Team</p>
          <p className="mt-1 text-[15px] font-semibold text-ink">
            {!l ? ' ' : l.gesamtTage === 0 ? 'In dieser Woche hat noch kein Team gemeldet' : `${l.freiTage} von ${l.gesamtTage} ${l.gesamtTage === 1 ? 'Tag' : 'Tagen'} freigegeben`}
          </p>
        </div>
        <Link to={`/cockpit?woche=${iso(mo)}`} className={LNK + ' shrink-0'}>Wochenübersicht ›</Link>
      </div>
      {leitFehler && !l && (
        <p className="my-6 text-center text-sm text-ink3">
          Konnte nicht laden: {leitFehler}{' '}
          <button type="button" className="font-semibold text-steel underline" onClick={() => void neuLaden()}>Nochmals</button>
        </p>
      )}
      {!l && !leitFehler && <div className="my-4 h-[280px] animate-pulse rounded-[12px] bg-surface-2" aria-busy="true" />}
      {l && (
        <table className="mt-2 w-full table-fixed border-separate border-spacing-x-0 border-spacing-y-[6px]">
          <colgroup>
            <col className="w-[120px] xl:w-[150px]" />
            {l.tage.map((d) => <col key={d} className={d === heuteIso ? 'w-[104px] xl:w-[130px]' : ''} />)}
            <col className="w-[104px] xl:w-[120px]" />
          </colgroup>
          <thead>
            <tr>
              <th className={LBL + ' px-0 py-1 text-left'}>Team</th>
              {l.tage.map((d) => {
                const dt = ausIso(d);
                return <th key={d} className={LBL + ' px-0 py-1 text-center ' + (d === heuteIso ? '!text-ink' : '')}>{wt(dt)} {dt.getDate()}.{d === heuteIso ? ' · heute' : ''}</th>;
              })}
              <th />
            </tr>
          </thead>
          <tbody>
            {l.zeilen.map((z) => {
              const offenOhne = z.freigebbarTage;
              const ersteNotiz = z.zellen.find((c) => c.art === 'notiz');
              const nichts = z.zellen.every((c) => c.art !== 'frei' && c.art !== 'wartet' && c.art !== 'notiz');
              return (
                <tr key={z.teamId || 'ohne'}>
                  <td className="pr-2.5 text-left align-middle">
                    <b className="block truncate text-[14px] font-semibold text-ink">{z.team}</b>
                    <small className="block truncate text-[12px] text-ink3">{z.chef ?? ' '}</small>
                  </td>
                  {z.zellen.map((c) => (
                    <td key={c.datum} className="px-[3px] text-center"><Zelle z={c} team={z.team} tag={`${wt(ausIso(c.datum))} ${kurz(ausIso(c.datum))}`} /></td>
                  ))}
                  <td className="whitespace-nowrap pl-3 text-right">
                    {darfFreigeben && offenOhne > 0 ? (
                      <Knopf gesperrt={!userId || speichert !== null} onClick={() => void freigeben(z.freigebbar, z.teamId || 'ohne', `${z.team}: ${offenOhne} ${offenOhne === 1 ? 'Tag' : 'Tage'}`)}>
                        {speichert === (z.teamId || 'ohne') ? 'Speichert …' : `${offenOhne} freigeben`}
                      </Knopf>
                    ) : z.hinweisTage > 0 && ersteNotiz ? (
                      <Link to={ersteNotiz.zu} className="text-[12.5px] font-semibold text-amber-deep hover:underline">{z.hinweisTage === 1 ? 'Notiz lesen' : `${z.hinweisTage} Notizen`} ›</Link>
                    ) : offenOhne > 0 ? (
                      <span className="text-[12.5px] text-ink3">{offenOhne} offen</span>
                    ) : (
                      <span className="text-[12.5px] text-ink3">{nichts ? '' : 'alles frei'}</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <div className="mt-2 flex items-center justify-between gap-4 border-t border-line pb-4 pt-3.5">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-ink3">
          <span className="flex items-center gap-1.5"><i className="block h-3 w-3 rounded-[4px] border border-[#b9e2c8] bg-good-soft" />freigegeben</span>
          <span className="flex items-center gap-1.5"><i className="block h-3 w-3 rounded-[4px] border-[1.5px] border-[#9fbfe6]" />wartet auf dich</span>
          <span className="flex items-center gap-1.5"><i className="block h-3 w-3 rounded-[4px] bg-amber-soft" />Überstunden</span>
          <span className="flex items-center gap-1.5"><i className="block h-3 w-3 rounded-[4px] bg-surface-2" />kein Einsatz</span>
        </div>
        {darfFreigeben && l && l.freigebbarTage > 0 && (
          <Knopf dunkel gesperrt={!userId || speichert !== null} onClick={() => void freigeben(l.freigebbar, 'alle', `${l.freigebbarTage} ${l.freigebbarTage === 1 ? 'Tag' : 'Tage'}`)}>
            {speichert === 'alle' ? 'Speichert …' : `${l.freigebbarTage} ${l.freigebbarTage === 1 ? 'Tag' : 'Tage'} freigeben`}
          </Knopf>
        )}
      </div>
      {meldung && (
        <p role="status" className={'-mt-1 pb-4 text-right text-[13px] font-semibold ' + (meldung.art === 'ok' ? 'text-good-deep' : 'text-accent-deep')}>{meldung.text}</p>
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
      <p className={LBL + ' mb-1.5'}>Braucht dich{braucht.length > 0 && <span className={braucht.some((b) => b.dringend) ? 'text-accent' : 'text-amber-deep'}> · {braucht.length}</span>}</p>
      {braucht.length === 0 ? (
        <p className="py-3 text-[13px] text-ink3">Nichts offen.</p>
      ) : (
        <ul>
          {braucht.slice(0, MAX).map((b, i) => (
            <li key={b.id} className={'flex gap-3 py-3 ' + (i > 0 ? 'border-t border-line' : '')}>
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

  const stufen = rz?.zusatz.stufen;
  const regieKarte = regie && (
    <section className={KARTE + ' min-w-0 px-5 py-[18px]'}>
      <div className="flex items-center justify-between">
        <p className={LBL}>Regie und Zusatz</p>
        <Link to="/regie" className={LNK}>Alle ›</Link>
      </div>
      {stufen ? (
        <>
          {regieFehler && <p className="mt-2 text-[12px] text-ink3">Stand von vorhin — konnte nicht neu laden. <button type="button" className="font-semibold text-steel underline" onClick={() => void neuLaden()}>Erneut</button></p>}
          <div className="mt-3.5 grid grid-cols-3 gap-2">
            <Link to={stufen.offenAuftraege === 0 && stufen.offen > 0 ? '/regie' : '/zusatzauftrag'} className="rounded-[12px] bg-amber-soft p-3 text-amber-deep transition hover:shadow-[inset_0_0_0_1.5px_var(--color-amber)]">
              <b className="block text-[24px] font-semibold tabular-nums">{stufen.offen}</b><small className="text-[12px]">offen</small>
            </Link>
            <Link to="/regie" className="rounded-[12px] bg-steel-soft p-3 text-steel transition hover:shadow-[inset_0_0_0_1.5px_var(--color-steel)]">
              <b className="block text-[24px] font-semibold tabular-nums">{stufen.beim_kunden}</b><small className="text-[12px]">beim Kunden</small>
            </Link>
            <Link to="/regie" className="rounded-[12px] bg-good-soft p-3 text-good-deep transition hover:shadow-[inset_0_0_0_1.5px_var(--color-good)]">
              <b className="block text-[24px] font-semibold tabular-nums">{stufen.bestaetigt}</b><small className="text-[12px]">bestätigt</small>
            </Link>
          </div>
          {(stufen.wartetUnterschrift ?? 0) > 0 && (
            <Link to="/zusatzauftrag" className="mt-3 block text-[12.5px] text-ink3 hover:text-ink2">
              {stufen.wartetUnterschrift === 1 ? '1 Nachtrag wartet' : `${stufen.wartetUnterschrift} Nachträge warten`} auf die Unterschrift ›
            </Link>
          )}
        </>
      ) : regieFehler ? (
        <p className="mt-3 text-[13px] text-ink3">Konnte nicht laden: {regieFehler} <button type="button" className="font-semibold text-steel underline" onClick={() => void neuLaden()}>Erneut</button></p>
      ) : (
        <div className="mt-3.5 h-[74px] animate-pulse rounded-[12px] bg-surface-2" aria-busy="true" />
      )}
    </section>
  );

  // Heute im Einsatz: gemeldete Baustelle, sonst die geplante. Freier Tag: der nächste Arbeitstag.
  const einsatzZeilen: { id: string; team: string; ort: string | null }[] = frei
    ? [...new Map(frei.einsaetze.map((e) => [e.teamId, e])).values()].map((e) => ({
      id: e.teamId, team: e.team, ort: frei.einsaetze.filter((x) => x.teamId === e.teamId).map((x) => x.baustelle ?? 'Baustelle').join(' · '),
    }))
    : (stand ?? []).map((t) => ({
      id: t.id,
      team: t.bezeichnung,
      ort: t.gemeldetUm && t.baustelle ? (t.anzahlBaustellen > 1 ? `${t.anzahlBaustellen} Baustellen` : t.baustelle) : (einsatz?.[t.id]?.join(' · ') ?? null),
    }));
  const einsatzKarte = (
    <section className={KARTE + ' min-w-0 px-5 py-[18px]'}>
      <p className={LBL + ' mb-1.5'}>{frei ? `Nächster Einsatz · ${wt(frei.naechster)} ${kurz(frei.naechster)}` : 'Heute im Einsatz'}</p>
      {einsatzZeilen.length === 0 ? (
        <p className="py-3 text-[13px] text-ink3">{frei ? 'Noch nichts geplant.' : stand ? 'Keine aktiven Teams.' : ' '}</p>
      ) : (
        <ul>
          {einsatzZeilen.map((e, i) => (
            <li key={e.id} className={'flex items-baseline gap-3 py-3 ' + (i > 0 ? 'border-t border-line' : '')}>
              <b className="min-w-[56px] shrink-0 whitespace-nowrap text-[13.5px] font-semibold text-ink">{e.team}</b>
              <small className={'min-w-0 truncate text-[12.5px] ' + (e.ort ? 'text-ink3' : 'text-ink3/60')} title={e.ort ?? undefined}>{e.ort ?? 'nicht eingeplant'}</small>
            </li>
          ))}
        </ul>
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
          {regieKarte}
          {einsatzKarte}
        </div>
      </div>
    </div>
  );
}
