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
import { Check, Moon } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { addTage, ausIso, iso, kurz, kw, montag, stunden } from '../lib/datum';
import { zeitFreigeben, type FreigabeEintrag } from '../lib/freigabe';
import { freigabeUnter, leitstand as leitstandRechnen, type LeitTeam, type LeitZelle, type ZellArt } from '../lib/leitstand';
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

/** Eine Zelle der Zahlenleiste: Titel, grosse Zahl, Untertitel, dünner Balken, «›» oben rechts. Die ganze Zelle ist ein Link. */
function Zahl({ zu, titel, wert, unter, balken, erste }: {
  zu: string; titel: string; wert: ReactNode; unter: ReactNode; balken: { anteil: number; farbe: string } | null; erste?: boolean;
}) {
  return (
    <Link to={zu} className={'group relative block min-w-0 px-5 py-5 xl:px-6 transition-colors first:rounded-l-[18px] last:rounded-r-[18px] hover:bg-ground/60 ' + (erste ? '' : 'border-l border-line')}>
      <p className={LBL + ' pr-4'}>{titel}</p>
      <p className="mb-1 mt-2 whitespace-nowrap text-[32px] font-semibold leading-none tracking-[-0.035em] tabular-nums text-ink xl:text-[40px]">{wert}</p>
      <div className="flex min-h-[20px] items-center gap-1.5 text-[13px] text-ink3">{unter}</div>
      <div className="mt-3.5 h-1 overflow-hidden rounded-[3px] bg-line" aria-hidden="true">
        {balken && <i className={'block h-full ' + balken.farbe} style={{ width: `${Math.max(0, Math.min(1, balken.anteil)) * 100}%` }} />}
      </div>
      <span className="absolute right-5 top-5 text-ink3 transition-transform group-hover:translate-x-0.5" aria-hidden="true">›</span>
    </Link>
  );
}

const KLEIN = 'text-[18px] font-medium tracking-normal text-ink3';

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

  /* ── Zahlenleiste ── */
  const frank = rz ? Math.floor(rz.kachel.rappen / 100) : 0;
  const rappen = rz ? String(rz.kachel.rappen % 100).padStart(2, '0') : '00';
  const stufenSumme = rz ? rz.zusatz.stufen.offen + rz.zusatz.stufen.beim_kunden + rz.zusatz.stufen.bestaetigt : 0;
  const teamsNaechster = frei ? new Set(frei.einsaetze.map((e) => e.teamId)).size : 0;
  const freigabeHinweis = !!l && l.hinweisTage > 0 && l.offenTage === k.zuPruefen;
  const leiste = (
    <div className={KARTE + ' grid ' + (regie ? 'grid-cols-4' : 'grid-cols-3')}>
      {frei ? (
        <Zahl erste zu="/planung" titel="Teams heute" wert={<span className="text-[26px] xl:text-[30px]">Kein Einsatz</span>}
          unter={<span className="truncate">{frei.grund} · {WOCHENTAG[frei.naechster.getDay()]}: {teamsNaechster === 0 ? 'noch nichts geplant' : `${teamsNaechster} ${teamsNaechster === 1 ? 'Team' : 'Teams'} geplant`}</span>}
          balken={null} />
      ) : (
        <Zahl erste zu="/heute" titel="Teams heute"
          wert={<>{k.teamsGemeldet}<small className={KLEIN}> / {k.teams}</small></>}
          unter={k.teamsGemeldet === 0
            ? <><Moon size={14} strokeWidth={1.8} aria-hidden="true" />melden am Abend</>
            : k.teamsGemeldet >= k.teams
              ? <span className="flex items-center gap-1.5 text-good-deep"><Check size={14} strokeWidth={2} aria-hidden="true" />alle haben gemeldet</span>
              : 'haben gemeldet'}
          balken={{ anteil: k.teams > 0 ? k.teamsGemeldet / k.teams : 0, farbe: 'bg-steel' }} />
      )}
      <Zahl zu={`/cockpit?woche=${k.aelterOffen > 0 ? iso(freigabeMo) : iso(montag(heute))}`} titel="Zur Freigabe"
        wert={<>{k.zuPruefen}<small className={KLEIN}> {k.zuPruefen === 1 ? 'Tag' : 'Tage'}</small></>}
        unter={<span className={freigabeHinweis ? 'text-amber-deep' : ''}>{freigabeUnter(k, l)}</span>}
        balken={l && l.gesamtTage > 0 ? { anteil: l.freiTage / l.gesamtTage, farbe: 'bg-good' } : null} />
      <Zahl zu={`/cockpit?woche=${vorwoche}`} titel="Überstunden Vorwoche" wert={k.ueberOffen}
        unter={k.ueberOffen === 0
          ? <span className="flex items-center gap-1.5 text-good-deep"><Check size={14} strokeWidth={2} aria-hidden="true" />alles erledigt</span>
          : <span className="text-amber-deep">{k.ueberOffen === 1 ? 'Tag' : 'Tage'} — Notiz lesen</span>}
        balken={{ anteil: 1, farbe: k.ueberOffen === 0 ? 'bg-good' : 'bg-amber' }} />
      {regie && (
        <Zahl zu="/regie" titel="Regie beim Kunden"
          wert={rz
            ? <><small className="text-[16px] font-medium tracking-normal text-ink3">Fr.&nbsp;</small>{frank.toString().replace(/\B(?=(\d{3})+(?!\d))/g, "'")}<small className={KLEIN}>.{rappen}</small></>
            : regieFehler ? '–' : <span className="inline-block h-[32px] w-32 animate-pulse rounded-lg bg-surface-2 align-middle" />}
          unter={!rz
            ? (regieFehler ? 'Konnte nicht laden' : '')
            : rz.kachel.fristAbgelaufen > 0
              ? <span className="flex items-center gap-1.5 text-accent"><i className="inline-block h-2 w-2 rounded-full bg-accent" aria-hidden="true" />{rz.kachel.fristAbgelaufen} {rz.kachel.fristAbgelaufen === 1 ? 'Frist' : 'Fristen'} abgelaufen</span>
              : `${rz.kachel.anzahl} ${rz.kachel.anzahl === 1 ? 'Rapport' : 'Rapporte'} beim Kunden`}
          balken={rz && stufenSumme > 0 ? { anteil: rz.zusatz.stufen.beim_kunden / stufenSumme, farbe: 'bg-steel' } : null} />
      )}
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
