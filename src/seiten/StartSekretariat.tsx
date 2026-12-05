/**
 * Startseite Sekretariat: Stunden und Mitarbeitende — das, was ins Lohn-Excel geht.
 * Das Sekretariat tippt die Stunden ab, prüft, wer gemeldet hat und was der Bauführer freigegeben
 * hat, und holt sich den Export (Entscheid 17.09.). Zeigt nur Zahlen und Stände, nie Urteile (CLAUDE.md #1).
 *
 * Firmen-Schalter `MODUS_SEKRETARIAT` (02.10.2026):
 *   stunden — nur das. Gerüst GmbH (Arbnor) arbeitet so.
 *   voll    — zusätzlich unten die Regie: was liegt beim Kunden, was wurde je Monat verschickt.
 * Die Stunden bleiben in beiden Fällen oben — die Lohnabrechnung ist die Hauptarbeit.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlarmClock, CheckCircle2, Clock, Hourglass } from 'lucide-react';
import { Shell, navFuer } from '../ui/Shell';
import { NavKarte } from '../ui/Karten';
import { Kennzahl, LEISTE_KZ, type KennzahlDaten } from '../ui/Kennzahl';
import { Hinweis } from '../ui/Hinweis';
import { Segment } from '../ui/Segment';
import { OHNE_BUERO } from '../lib/lohn';
import { DiagrammKarte, Fristen, RegieMonate } from '../ui/Diagramm';
import { fristen, regieMonate, type FristEintrag, type RegieMonat } from '../lib/kennzahlen';
import { einstellungen } from '../lib/einstellungen';
import { supabase } from '../lib/supabase';
import { alle } from '../lib/abfrage';
import { useAuffrischen, useNeuesteAnfrage } from '../lib/auffrischen';
import { addTage, iso, kurz, kw, lang, montag, stunden } from '../lib/datum';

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

  return (
    <Shell>
      <div className="space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div>
            <p className="lbl mb-0.5">Sekretariat · {lang(heute)}</p>
            <h1 className="font-display text-2xl font-semibold md:text-3xl">Stunden {titel}</h1>
          </div>
          <Segment label="Zeitraum" wert={zeitraum} aendern={setZeitraum} optionen={zeitraeume.map((z) => ({ wert: z.key, text: z.label }))} />
        </header>

        {fehler && (
          <p className="rounded-mittel border border-accent/40 bg-accent-soft px-4 py-3 text-sm text-accent-deep">
            {geladen ? 'Konnte nicht neu laden — die Zahlen unten sind vom letzten Mal' : 'Stunden konnten nicht geladen werden'}: {fehler}{' '}
            <button type="button" className="ml-1 font-semibold underline" onClick={() => void laden()}>Nochmals</button>
          </p>
        )}
        {laedt ? (
          <div className="card text-sm text-ink3">Lädt …</div>
        ) : !geladen ? null : (
          <>
            {/* Kennzahl-Karten wie im Leitstand (T-37, gemeinsamer Baustein ui/Kennzahl.tsx) statt der Kacheln mit Verlauf */}
            <div className={LEISTE_KZ + ' grid-cols-2 md:grid-cols-4'}>
              <Kennzahl zu={exportLink} symbol={Clock} karte={sekKarte('Stunden', total, `${zeitraum === 'monat' ? 'im Monat' : 'in der Woche'} · ${personen.length} von ${aktive} Mitarbeitenden`, 'blau', null)} />
              <Kennzahl zu={exportLink} symbol={AlarmClock} karte={sekKarte('Überstunden', ueber, zeitraum === 'monat' ? 'im Monat' : 'in der Woche', ueber > 0 ? 'bernstein' : null, null)} />
              <Kennzahl zu={exportLink} symbol={CheckCircle2} karte={sekKarte('Freigegeben', frei, 'vom Bauführer — bereit für den Lohn', frei > 0 ? 'gruen' : null, null)} />
              <Kennzahl zu={exportLink} symbol={Hourglass} karte={sekKarte('Offen', offen, offen > 0 ? 'der Bauführer prüft noch' : total === 0 ? 'noch keine Stunden gemeldet' : 'alles freigegeben',
                offen > 0 ? 'bernstein' : total > 0 ? 'gruen' : null, offen > 0 ? 'offen' : total > 0 ? 'erledigt' : null)} />
            </div>

            {offen > 0 && (
              <Hinweis art="achtung">
                {stunden(offen)} h sind noch nicht freigegeben. Sie stehen im Lohn-Excel als «offen» — erst nach der Freigabe des Bauführers sind sie definitiv.
              </Hinweis>
            )}

            <section className="card p-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2 px-4 pt-4 pb-2">
                <h2 className="lbl mb-0">Stunden je Mitarbeiter · {personen.length}</h2>
                <Link to={exportLink} className="text-xs link">Lohn-Excel herunterladen ›</Link>
              </div>
              {personen.length === 0 ? (
                <p className="px-4 pb-4 text-sm text-ink3">Noch keine Stunden in diesem Zeitraum.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead>
                      <tr className="text-[10px] font-semibold uppercase tracking-wide text-ink3">
                        <th className="px-4 pb-2 text-left font-semibold">Mitarbeiter</th>
                        <th className="px-2 pb-2 text-left font-semibold">Team</th>
                        <th className="px-2 pb-2 text-right font-semibold">Tage</th>
                        <th className="px-2 pb-2 text-right font-semibold">Normal</th>
                        <th className="px-2 pb-2 text-right font-semibold">Überstunden</th>
                        <th className="px-2 pb-2 text-right font-semibold">Total</th>
                        <th className="px-4 pb-2 text-right font-semibold">Stand</th>
                      </tr>
                    </thead>
                    <tbody>
                      {personen.map((p) => (
                        <tr key={p.id} className="border-t border-line">
                          <td className="px-4 py-2">
                            <span className="font-medium">{p.name}</span>
                            {p.typ === 'temporaer' && <span className="ml-1.5 rounded-md bg-surface-2 px-1.5 py-0.5 text-[10px] text-ink3">temp{p.buero ? ` · ${p.buero}` : ''}</span>}
                          </td>
                          <td className="px-2 py-2 text-ink3">{[...p.teams].join(', ')}</td>
                          <td className="px-2 py-2 text-right font-mono tabular-nums">{p.tage.size}</td>
                          <td className="px-2 py-2 text-right font-mono tabular-nums">{stunden(p.normal)}</td>
                          <td className={'px-2 py-2 text-right font-mono tabular-nums ' + (p.ueber > 0 ? 'font-semibold text-amber-deep' : 'text-ink3')}>{p.ueber > 0 ? stunden(p.ueber) : '–'}</td>
                          <td className="px-2 py-2 text-right font-mono font-semibold tabular-nums">{stunden(p.normal + p.ueber)}</td>
                          <td className="px-4 py-2 text-right text-xs">
                            {p.offen === 0
                              ? <span className="font-semibold text-good-deep">✓ freigegeben</span>
                              : p.frei === 0
                                ? <span className="text-ink3">offen</span>
                                : <span className="text-amber-deep">{stunden(p.offen)} h offen</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-line-strong font-semibold">
                        <td className="px-4 py-2" colSpan={3}>Total</td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums">{stunden(summe((p) => p.normal))}</td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums text-amber-deep">{stunden(ueber)}</td>
                        <td className="px-2 py-2 text-right font-mono tabular-nums">{stunden(total)}</td>
                        <td className="px-4 py-2 text-right text-xs text-ink3">{stunden(frei)} h frei · {stunden(offen)} h offen</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              )}
            </section>

            {bueros.length > 0 && (
              <section className="card">
                <h2 className="lbl">Temporärbüros · für deren Rechnung</h2>
                <div className="divide-y divide-line">
                  {bueros.map(([b, e]) => (
                    <div key={b} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
                      {b === OHNE_BUERO
                        ? <span className="text-amber-deep">Temporär, Büro fehlt <span className="text-xs">· {e.leute} {e.leute === 1 ? 'Person' : 'Personen'} · </span><Link to="/verwaltung" className="text-xs link">eintragen ›</Link></span>
                        : <span>{b} <span className="text-xs text-ink3">· {e.leute} {e.leute === 1 ? 'Person' : 'Personen'}</span></span>}
                      <span className="font-mono tabular-nums">{stunden(e.min)} h</span>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-ink3">
                  Im Export gibt es je Temporärbüro ein eigenes Excel — nur deren Leute, Person × Tag × Konto-Nr., zum Weiterschicken.{' '}
                  <Link to={exportLink} className="link">Zum Export ›</Link>
                </p>
              </section>
            )}
          </>
        )}

        {mitRegie && (beimKunden || monate) && (
          <div className="grid gap-4 lg:grid-cols-2">
            {beimKunden && (
              <DiagrammKarte
                titel="Beim Kunden"
                unter="Ältestes zuerst — das ist die Nachfassliste"
                aktion={<Link to="/regie" className="shrink-0 text-xs link">Regierapporte ›</Link>}
              >
                <Fristen eintraege={beimKunden} />
              </DiagrammKarte>
            )}
            {monate && (
              <DiagrammKarte
                titel="Regie je Monat"
                unter="Verschickt, davon bestätigt — nach Versanddatum"
                aktion={<Link to="/auswertung" className="shrink-0 text-xs link">Auswertung ›</Link>}
              >
                <RegieMonate monate={monate} />
              </DiagrammKarte>
            )}
          </div>
        )}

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

/** Kennzahl-Karte des Sekretariats (T-37): Stunden mit kleinem «h», eine Zeile Kontext, keine Handlung. */
function sekKarte(titel: string, minuten: number, kontext: string, ton: KennzahlDaten['ton'], pille: string | null): KennzahlDaten {
  return { titel, wert: { zahl: stunden(minuten), nach: 'h' }, kontext, zusatz: null, ton, pille, aktion: null, aktionFarbe: 'grau', zustand: 'ok' };
}
