/**
 * Startseite Sekretariat: Stunden und Mitarbeitende — das, was ins Lohn-Excel geht.
 * Das Sekretariat tippt die Stunden ab, prüft, wer gemeldet hat und was der Bauführer freigegeben
 * hat, und holt sich den Export (Entscheid 17.09.). Zeigt nur Zahlen und Stände, nie Urteile (CLAUDE.md #1).
 *
 * Firmen-Schalter `MODUS_SEKRETARIAT` (02.10.2026):
 *   stunden — nur das. Gerüst GmbH (Arbnor) arbeitet so.
 *   voll    — zusätzlich unten die Regie: was liegt beim Kunden, was wurde je Monat verschickt.
 * Die Stunden bleiben in beiden Fällen oben — die Lohnabrechnung ist die Hauptarbeit.
 *
 * Stil seit T-53 (Amir 06.12.2026: «komplette Breite und im Stil vom Bauführer»): am PC `Shell breitAmPc` wie der
 * Leitstand, Kopf `LeitKopf` («Sekretariat · Woche N»), Kennzahl-Karten aus `ui/Kennzahl.tsx` (Texte in
 * `lib/sekretariat.ts`), Tabelle in der Karte des Leitstands mit den Tabellenregeln von Regierapporte/Auswertung.
 * Ab xl rechts eine schmale Spalte: noch nicht freigegeben, Temporärbüros, mit Regie «Beim Kunden» und «Regie je Monat».
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlarmClock, Check, CheckCircle2, ChevronLeft, ChevronRight, Clock, Hourglass, Search, type LucideIcon } from 'lucide-react';
import { Shell, navFuer } from '../ui/Shell';
import { NavKarte } from '../ui/Karten';
import { Kennzahl, LEISTE_KZ } from '../ui/Kennzahl';
import { KARTE, LBL, LNK, TITEL } from '../ui/leitstil';
import { LeitKopf } from './StartLeitstand';
import { nameTrifft, seiteBegrenzen, seitenAnzahl, seitenAusschnitt, seitenNummern, seitenText, sekretariatKarten, standPille, tabellenSatz, type SekKarteId } from '../lib/sekretariat';
import { Segment } from '../ui/Segment';
import { OHNE_BUERO } from '../lib/lohn';
import { Fristen, RegieMonate } from '../ui/Diagramm';
import { fristen, regieMonate, type FristEintrag, type RegieMonat } from '../lib/kennzahlen';
import { einstellungen } from '../lib/einstellungen';
import { supabase } from '../lib/supabase';
import { alle } from '../lib/abfrage';
import { useAuffrischen, useNeuesteAnfrage } from '../lib/auffrischen';
import { addTage, iso, kurz, kw, montag, stunden } from '../lib/datum';
import { Daten } from '../ui/Daten';

interface Zeile {
  normal_min: number;
  ueber_min: number;
  status: string;
  mitarbeiter: { id: string; name: string; typ: string; temporaerbuero: string | null } | null;
  tagesmeldung: { datum: string; team: { bezeichnung: string } | null } | null;
}

interface Person {
  id: string;
  name: string;
  typ: string;
  buero: string | null;
  tage: Set<string>;
  normal: number;
  ueber: number;
  frei: number;
  offen: number;
  teams: Set<string>;
}

type Zeitraum = 'diese' | 'vorwoche' | 'monat';

/** Symbol je Kennzahl-Karte — dieselben wie vorher auf den Kacheln */
const SYMBOL: Record<SekKarteId, LucideIcon> = { stunden: Clock, ueber: AlarmClock, frei: CheckCircle2, offen: Hourglass };

/** Ein Satz pro Bereich fürs Handy-Menü — die Reihenfolge kommt aus der Seitenleiste. */
const SEKRETARIAT_TEXT: Record<string, string> = {
  '/export': 'Lohn-Excel, Überstunden, Temporärbüro, Stundenraster',
  '/verwaltung': 'Mitarbeitende, Teams, Kunden, Baustellen',
  '/zusatzauftrag': 'Kundenbestellung festhalten, bevor gearbeitet wird',
  '/heute': 'Wer hat heute gemeldet, wer nicht',
  '/cockpit': 'Die Woche je Team — freigegeben oder offen',
  '/regie': 'Versand, Zustellnachweis und Fristen',
  '/auswertung': 'Regie pro Baustelle und Kunde, pro Monat',
  '/board': 'Jahresplan — welches Team wann wo',
  '/material': 'Materiallisten der Teams, offen und erledigt',
  '/chat': 'Nachrichten, Fotos und Pläne mit den Chefmonteuren',
};

export function StartSekretariat() {
  const heute = new Date();
  const e = einstellungen();
  // Regie unten nur, wenn die Firma sie überhaupt führt und das Sekretariat sie sehen soll
  const mitRegie = e.sekretariat === 'voll' && e.erfassung === 'regie';
  const [zeitraum, setZeitraum] = useState<Zeitraum>(() => (heute.getDay() === 1 || heute.getDay() === 2 ? 'vorwoche' : 'diese'));
  const [zeilen, setZeilen] = useState<Zeile[]>([]);
  const [aktive, setAktive] = useState(0);
  const [laedt, setLaedt] = useState(true);
  /** Die Zahlen oben stammen aus einer gelungenen Ladung — sonst keine Kacheln (lieber nichts als falsche Stunden) */
  const [geladen, setGeladen] = useState(false);
  const [fehler, setFehler] = useState('');
  const [beimKunden, setBeimKunden] = useState<FristEintrag[] | null>(null);
  const [monate, setMonate] = useState<RegieMonat[] | null>(null);
  const anfrage = useNeuesteAnfrage();
  /** Seite der Tabelle (20 Zeilen) und «Name suchen» — beim Wechsel Woche/Monat zurück auf Seite 1 (T-53) */
  const [seite, setSeite] = useState(1);
  const [suche, setSuche] = useState('');
  useEffect(() => { setSeite(1); }, [zeitraum]);

  // Nicht bei jedem Zeitraumwechsel — die Regie hängt nicht an der gewählten Woche. Stolpert sie, bleibt der Rest stehen.
  const regieLaden = useCallback(async () => {
    if (!supabase || !mitRegie) return;
    const c = supabase;
    try {
      const [f, m] = await Promise.all([fristen(c), regieMonate(c)]);
      setBeimKunden(f);
      setMonate(m);
    } catch {
      /* Regie-Karten bleiben, wie sie waren */
    }
  }, [mitRegie]);
  useEffect(() => { void regieLaden(); }, [regieLaden]);

  // Zeitraum → von/bis (ISO) und Titel
  const { von, bis, titel, exportLink } = useMemo(() => {
    if (zeitraum === 'monat') {
      const start = new Date(heute.getFullYear(), heute.getMonth(), 1, 12);
      const ende = new Date(heute.getFullYear(), heute.getMonth() + 1, 0, 12);
      // Der Export liest im Monat den 1. (13.10.2026 — mit montag(1.) öffnete er den Vormonat)
      return { von: iso(start), bis: iso(ende), titel: `${start.toLocaleDateString('de-CH', { month: 'long' })} ${start.getFullYear()}`, exportLink: `/export?zeitraum=monat&woche=${iso(start)}` };
    }
    const start = zeitraum === 'vorwoche' ? montag(addTage(heute, -7)) : montag(heute);
    return { von: iso(start), bis: iso(addTage(start, 6)), titel: `KW ${kw(start)} · ${kurz(start)} – ${kurz(addTage(start, 6))}`, exportLink: `/export?woche=${iso(start)}` };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zeitraum]);

  /**
   * Stunden des Zeitraums — seitenweise (ein Monat hat mehr als die 1000 Zeilen, die eine Antwort höchstens bringt;
   * vorher fehlte der Rest still, und unten stand «alles freigegeben»). Nur die jüngste Anfrage zeigt ihr Ergebnis.
   * `still`: beim Auffrischen kein «Lädt …», und scheitert es, bleiben die Zahlen stehen (mit Hinweis).
   */
  const laden = useCallback(async (still = false) => {
    if (!supabase) return;
    const c = supabase;
    const aktuell = anfrage();
    if (!still) setLaedt(true);
    try {
      const [z, m] = await Promise.all([
        alle<Zeile>((a, b) => c.from('zeiteintrag')
          .select('normal_min,ueber_min,status,mitarbeiter:mitarbeiter_id(id,name,typ,temporaerbuero),tagesmeldung:tagesmeldung_id!inner(datum,team:team_id(bezeichnung))')
          .gte('tagesmeldung.datum', von)
          .lte('tagesmeldung.datum', bis)
          .order('id')
          .range(a, b)),
        c.from('mitarbeiter').select('id', { count: 'exact', head: true }).eq('aktiv', true),
      ]);
      if (m.error) throw new Error(m.error.message);
      if (!aktuell()) return;
      setZeilen(z);
      setAktive(m.count ?? 0);
      setGeladen(true);
      setFehler('');
    } catch (e) {
      if (!aktuell()) return;
      setFehler(e instanceof Error ? e.message : String(e));
      if (!still) { setZeilen([]); setGeladen(false); }
    }
    setLaedt(false);
  }, [von, bis, anfrage]);
  useEffect(() => { void laden(); }, [laden]);
  // Die Seite bleibt im Büro stundenlang offen — wieder sichtbar oder alle 5 Minuten neu laden
  useAuffrischen(() => Promise.all([laden(true), regieLaden()]));

  // Pro Person: Tage, Normal, Überstunden, freigegeben, offen
  const personen = useMemo(() => {
    const m = new Map<string, Person>();
    for (const z of zeilen) {
      if (!z.mitarbeiter || !z.tagesmeldung) continue;
      const p = m.get(z.mitarbeiter.id) ?? { id: z.mitarbeiter.id, name: z.mitarbeiter.name, typ: z.mitarbeiter.typ, buero: z.mitarbeiter.temporaerbuero, tage: new Set<string>(), normal: 0, ueber: 0, frei: 0, offen: 0, teams: new Set<string>() };
      const min = z.normal_min + z.ueber_min;
      p.tage.add(z.tagesmeldung.datum);
      p.normal += z.normal_min;
      p.ueber += z.ueber_min;
      if (z.status === 'freigegeben') p.frei += min; else p.offen += min;
      if (z.tagesmeldung.team) p.teams.add(z.tagesmeldung.team.bezeichnung);
      m.set(p.id, p);
    }
    return [...m.values()].sort((a, b) => a.name.localeCompare(b.name, 'de'));
  }, [zeilen]);

  const summe = (f: (p: Person) => number) => personen.reduce((s, p) => s + f(p), 0);
  const total = summe((p) => p.normal + p.ueber);
  const ueber = summe((p) => p.ueber);
  const frei = summe((p) => p.frei);
  const offen = summe((p) => p.offen);
  const temporaer = personen.filter((p) => p.typ === 'temporaer');
  const bueros = useMemo(() => {
    const m = new Map<string, { min: number; leute: number }>();
    for (const p of temporaer) {
      const b = p.buero?.trim() || OHNE_BUERO;
      const e = m.get(b) ?? { min: 0, leute: 0 };
      e.min += p.normal + p.ueber;
      e.leute += 1;
      m.set(b, e);
    }
    return [...m.entries()].sort((a, b) => b[1].min - a[1].min);
  }, [temporaer]);

  const zeitraeume: { key: Zeitraum; label: string }[] = [
    { key: 'vorwoche', label: 'Vorwoche' },
    { key: 'diese', label: 'Diese Woche' },
    { key: 'monat', label: 'Monat' },
  ];

  // Seiten: die Total-Zeile rechnet weiter über alle, gezeigt werden 20 Zeilen der (gesuchten) Liste
  const gefunden = suche.trim() ? personen.filter((p) => nameTrifft(p.name, suche)) : personen;
  const seiten = seitenAnzahl(gefunden.length);
  const aktSeite = seiteBegrenzen(seite, gefunden.length);
  const sichtbar = seitenAusschnitt(gefunden, aktSeite);

  const karten = sekretariatKarten({ total, ueber, frei, offen, personen: personen.length, aktive, monat: zeitraum === 'monat' });
  const regieDa = mitRegie && (beimKunden || monate);

  /* Hinweis «noch nicht freigegeben»: wie bisher über der Tabelle, ab 2xl oben in der rechten Spalte */
  const offenKarte = offen > 0 && (
    <section className={KARTE + ' min-w-0 px-5 py-[18px]'}>
      <h2 className={TITEL + ' min-h-6'}>
        Noch nicht freigegeben
        <span className="inline-flex h-5 items-center rounded-full bg-amber-soft px-2 text-[11.5px] font-semibold tabular-nums text-amber-deep">{stunden(offen)} h</span>
      </h2>
      <p className="mt-2 flex gap-3 text-[13px] leading-[1.45] text-ink2">
        <i className="mt-[6px] inline-block h-2 w-2 flex-none rounded-full bg-amber" aria-hidden="true" />
        <span className="min-w-0">
          {stunden(offen)} h sind noch nicht freigegeben. Sie stehen im Lohn-Excel als «offen» — erst nach der Freigabe des Bauführers sind sie definitiv.
        </span>
      </p>
    </section>
  );

  // Tabelle «Stunden je Mitarbeiter» — Regeln wie Regierapporte/Auswertung (T-35): Kopf normal geschrieben, ohne Fläche
  const px = 'px-3 first:pl-5 last:pr-5 lg:first:pl-6 lg:last:pr-6';
  const TH = px + ' py-[11px] text-left text-[12px] font-medium text-ink3';
  const TD = px + ' py-3 align-middle';
  const ZAHL = TD + ' whitespace-nowrap text-right font-mono tabular-nums';
  const tabelle = (
    <section className={KARTE + ' min-w-0 self-start overflow-hidden'} aria-label="Stunden je Mitarbeiter">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-5 pt-5 lg:px-6">
        <div className="min-w-0">
          <p className={LBL}>Stunden je Mitarbeiter · {personen.length}</p>
          <p className="mt-1 text-[15px] font-semibold text-ink">{tabellenSatz(frei, total)}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {personen.length > 0 && (
            <label className="relative block w-full sm:w-[220px]">
              <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink3" aria-hidden="true" />
              <input type="search" value={suche} onChange={(e) => { setSuche(e.target.value); setSeite(1); }}
                placeholder="Name suchen" aria-label="Name suchen"
                className="h-9 w-full rounded-mittel border border-transparent bg-surface-2 pl-[34px] pr-3 text-[13px] text-ink outline-none transition placeholder:text-ink3 focus:border-line-strong focus:bg-surface" />
            </label>
          )}
          <Link to={exportLink} className={LNK + ' shrink-0'}>Lohn-Excel herunterladen ›</Link>
        </div>
      </div>
      {personen.length === 0 ? (
        <p className="px-5 pb-5 pt-4 text-[13px] text-ink3 lg:px-6">Noch keine Stunden in diesem Zeitraum.</p>
      ) : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] table-auto border-collapse lg:table-fixed text-[14px]">
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className={TH}>Mitarbeiter</th>
                <th scope="col" className={TH + ' lg:w-[16%]'}>Team</th>
                <th scope="col" className={TH + ' text-right lg:w-[64px]'}>Tage</th>
                <th scope="col" className={TH + ' text-right lg:w-[84px]'}>Normal</th>
                <th scope="col" className={TH + ' text-right lg:w-[116px]'}>Überstunden</th>
                <th scope="col" className={TH + ' text-right lg:w-[84px]'}>Total</th>
                <th scope="col" className={TH + ' text-right lg:w-[136px]'}>Stand</th>
              </tr>
            </thead>
            <tbody>
              {sichtbar.length === 0 && (
                <tr><td colSpan={7} className={TD + ' py-5 text-[13px] text-ink3'}>Niemand mit «{suche.trim()}» in diesem Zeitraum.</td></tr>
              )}
              {sichtbar.map((p) => {
                const st = standPille(p);
                return (
                  <tr key={p.id} className="border-b border-[#f1efea] last:border-0">
                    <td className={TD}>
                      <span className="flex items-center gap-1.5 lg:min-w-0">
                        <span className="whitespace-nowrap font-semibold text-ink lg:min-w-0 lg:truncate" title={p.name}><Daten>{p.name}</Daten></span>
                        {p.typ === 'temporaer' && <span className="flex-none whitespace-nowrap rounded-md bg-surface-2 px-1.5 py-0.5 text-[11px] text-ink3">temp{p.buero ? ` · ${p.buero}` : ''}</span>}
                      </span>
                    </td>
                    <td className={TD + ' whitespace-nowrap text-ink2 lg:truncate'}>{[...p.teams].join(', ')}</td>
                    <td className={ZAHL + ' text-ink2'}>{p.tage.size}</td>
                    <td className={ZAHL}>{stunden(p.normal)}</td>
                    <td className={ZAHL + (p.ueber > 0 ? ' font-semibold text-amber-deep' : ' text-[#bdb8af]')}>{p.ueber > 0 ? stunden(p.ueber) : '–'}</td>
                    <td className={ZAHL + ' font-semibold'}>{stunden(p.normal + p.ueber)}</td>
                    <td className={TD + ' whitespace-nowrap text-right'}>
                      {st.art === 'frei'
                        ? <span className="inline-flex items-center gap-[5px] rounded-full bg-good-soft px-2.5 py-1 text-[12.5px] font-semibold text-good-deep"><Check size={13} strokeWidth={2.2} aria-hidden="true" />{st.text}</span>
                        : st.art === 'teil'
                          ? <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-soft px-2.5 py-1 text-[12.5px] font-semibold text-amber-deep"><i className="inline-block h-1.5 w-1.5 rounded-full bg-amber" aria-hidden="true" />{st.text}</span>
                          : <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 px-2.5 py-1 text-[12.5px] font-medium text-ink3">{st.text}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              {/* Total-Zeile weiss, mit kräftigerer Linie darüber (wie Auswertung) */}
              <tr className="border-t border-line-strong font-semibold">
                <td className={TD + ' py-3.5'} colSpan={3}>Total</td>
                <td className={ZAHL + ' py-3.5'}>{stunden(summe((p) => p.normal))}</td>
                <td className={ZAHL + ' py-3.5 text-amber-deep'}>{stunden(ueber)}</td>
                <td className={ZAHL + ' py-3.5'}>{stunden(total)}</td>
                <td className={TD + ' py-3.5 text-right text-[12.5px] font-medium leading-[1.35] text-ink3'}>{stunden(frei)} h frei · {stunden(offen)} h offen</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      {/* Seitenleiste (T-53): ruhig, Pfeile als Zweitknopf (Z_B), Seitenzahlen wie der Umschalter — kein Rot */}
      {gefunden.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line px-5 py-3 lg:px-6">
          <span className="text-[12.5px] tabular-nums text-ink3" aria-live="polite">{seitenText(aktSeite, gefunden.length)}</span>
          {seiten > 1 && (
            <nav className="flex items-center gap-2" aria-label="Seiten der Tabelle">
              <button type="button" className="btn-ghost min-h-0 h-8 w-8 px-0" aria-label="Vorherige Seite" disabled={aktSeite <= 1} onClick={() => setSeite(aktSeite - 1)}>
                <ChevronLeft size={15} strokeWidth={2} aria-hidden="true" />
              </button>
              <Segment label="Seite" klein wert={aktSeite} aendern={setSeite}
                optionen={seitenNummern(aktSeite, seiten).map((n, i) => n === '…'
                  ? { wert: -(i + 1), text: '…', gesperrt: true }
                  : { wert: n, text: <span className="tabular-nums" aria-label={`Seite ${n}`}>{n}</span> })} />
              <button type="button" className="btn-ghost min-h-0 h-8 w-8 px-0" aria-label="Nächste Seite" disabled={aktSeite >= seiten} onClick={() => setSeite(aktSeite + 1)}>
                <ChevronRight size={15} strokeWidth={2} aria-hidden="true" />
              </button>
            </nav>
          )}
        </div>
      )}
    </section>
  );

  const buerosKarte = bueros.length > 0 && (
    <section className={KARTE + ' min-w-0 px-5 py-[18px]'}>
      <h2 className={TITEL + ' min-h-6'}>Temporärbüros · für deren Rechnung</h2>
      <ul className="mt-2">
        {bueros.map(([b, e], i) => (
          <li key={b} className={'flex items-baseline justify-between gap-3 py-2.5 text-[13.5px] last:pb-0 ' + (i > 0 ? 'border-t border-line' : '')}>
            {b === OHNE_BUERO
              ? <span className="min-w-0 text-amber-deep">Temporär, Büro fehlt <span className="text-[12.5px]">· {e.leute} {e.leute === 1 ? 'Person' : 'Personen'} · </span><Link to="/verwaltung" className={LNK}>eintragen ›</Link></span>
              : <span className="min-w-0"><b className="font-semibold text-ink">{b}</b> <span className="text-[12.5px] text-ink3">· {e.leute} {e.leute === 1 ? 'Person' : 'Personen'}</span></span>}
            <span className="whitespace-nowrap font-mono tabular-nums text-ink">{stunden(e.min)} h</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 border-t border-line pt-3 text-[12px] leading-[1.45] text-ink3">
        Im Export gibt es je Temporärbüro ein eigenes Excel — nur deren Leute, Person × Tag × Konto-Nr., zum Weiterschicken.{' '}
        <Link to={exportLink} className={LNK + ' text-[12px]'}>Zum Export ›</Link>
      </p>
    </section>
  );

  const regieKarten = regieDa && (
    <>
      {beimKunden && (
        <section className={KARTE + ' min-w-0 px-5 py-[18px]'}>
          <div className="flex min-h-6 items-center justify-between gap-3">
            <h2 className={TITEL}>Beim Kunden</h2>
            <Link to="/regie" className={LNK + ' shrink-0 whitespace-nowrap'}>Regierapporte ›</Link>
          </div>
          <p className="mt-0.5 text-[12.5px] text-ink3">Ältestes zuerst — das ist die Nachfassliste</p>
          <div className="mt-4"><Fristen eintraege={beimKunden} /></div>
        </section>
      )}
      {monate && (
        <section className={KARTE + ' min-w-0 px-5 py-[18px]'}>
          <div className="flex min-h-6 items-center justify-between gap-3">
            <h2 className={TITEL}>Regie je Monat</h2>
            <Link to="/auswertung" className={LNK + ' shrink-0 whitespace-nowrap'}>Auswertung ›</Link>
          </div>
          <p className="mt-0.5 text-[12.5px] text-ink3">Verschickt, davon bestätigt — nach Versanddatum</p>
          <div className="mt-4"><RegieMonate monate={monate} /></div>
        </section>
      )}
    </>
  );

  return (
    // Am PC so breit wie die Übersicht des Bauführers (T-49 `breitAmPc`, ab 2xl höchstens 1760 px); Handy und iPad wie bisher
    <Shell breitAmPc>
      <div className="space-y-5">
        <LeitKopf heute={heute} rolle="Sekretariat" titel={`Stunden ${titel}`}
          rechts={<Segment label="Zeitraum" wert={zeitraum} aendern={setZeitraum} optionen={zeitraeume.map((z) => ({ wert: z.key, text: z.label }))} />} />

        {fehler && (
          <p className="rounded-mittel border border-accent/40 bg-accent-soft px-4 py-3 text-sm text-accent-deep">
            {geladen ? 'Konnte nicht neu laden — die Zahlen unten sind vom letzten Mal' : 'Stunden konnten nicht geladen werden'}: {fehler}{' '}
            <button type="button" className="ml-1 font-semibold underline" onClick={() => void laden()}>Nochmals</button>
          </p>
        )}
        {laedt ? (
          <div className={KARTE + ' px-5 py-4 text-sm text-ink3'}>Lädt …</div>
        ) : !geladen ? null : (
          <>
            {/* Kennzahl-Karten wie im Leitstand (gemeinsamer Baustein, T-53) */}
            <div className={LEISTE_KZ + ' grid-cols-2 lg:grid-cols-4'}>
              {karten.map((c) => <Kennzahl key={c.id} karte={c} symbol={SYMBOL[c.id]} zu={exportLink} />)}
            </div>

            {/* Am Handy untereinander wie bisher; ab 2xl (1536 px) die Tabelle links, rechts eine schmale Spalte — darunter
                stehen die Karten unter der Tabelle (ab lg zwei nebeneinander), damit die Namen ganz Platz haben */}
            {offenKarte && <div className="2xl:hidden">{offenKarte}</div>}
            {offenKarte || buerosKarte || regieDa ? (
              <div className="grid grid-cols-1 gap-5 2xl:grid-cols-[minmax(0,1fr)_340px] 3xl:grid-cols-[minmax(0,1fr)_400px]">
                {tabelle}
                <div className="grid min-w-0 grid-cols-1 content-start gap-5 lg:max-2xl:grid-cols-2 lg:max-2xl:items-start">
                  {offenKarte && <div className="hidden 2xl:block">{offenKarte}</div>}
                  {buerosKarte && <div className="min-w-0">{buerosKarte}</div>}
                  {regieKarten}
                </div>
              </div>
            ) : tabelle}
          </>
        )}

        {/* Regie ohne geladene Stunden: wie bisher unten (sonst steht sie rechts neben der Tabelle) */}
        {(laedt || !geladen) && regieDa && <div className="grid gap-5 lg:grid-cols-2">{regieKarten}</div>}

        {/* Handy: Karten je Bereich. Welche es gibt, sagen die Firmen-Schalter (navFuer). */}
        <nav className="grid gap-3 md:hidden">
          {navFuer('sekretariat').flatMap((g) => g.eintraege).filter((x) => x.zu !== '/').map((x) => (
            <NavKarte key={x.zu} zu={x.zu} titel={x.label} text={SEKRETARIAT_TEXT[x.zu] ?? ''} />
          ))}
        </nav>
      </div>
    </Shell>
  );
}
