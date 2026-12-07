/**
 * Regierapporte: drei Spalten nebeneinander — der Weg des Geldes von links nach rechts.
 * Entwürfe (Bernstein) · Beim Kunden (Stahlblau) · Bestätigt (Grün). Jede Spalte: farbiger Kopf mit Summe,
 * darunter eine ruhige Zeile pro Rapport. Überfällige Rapporte sind rot hinterlegt. Keine Urteile, nur Stände (#1).
 */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, ChevronDown, FileText, Send, CheckCircle2, X, Check, Search, MessageCircleQuestion, MapPin, Plus } from 'lucide-react';
import { Shell } from '../ui/Shell';
import { supabase } from '../lib/supabase';
import { alle, stuecke } from '../lib/abfrage';
import { iso } from '../lib/datum';
import { formatChf, tarifHinweis } from '../lib/tarif';
import { baustellenSuchen } from '../lib/suche';
import { GRUPPE_VON, erstelltVersand, fristSpalte, fristTeile, kurz, zeile2, type Gruppe } from '../lib/regie_liste';
import { PC, SEHR_BREIT, XL, useBreite } from '../lib/breite';
import { geldTeileJetzt } from '../lib/land';
import { Kennzahl, LEISTE_KZ, type KennzahlDaten, type KennzahlTon } from '../ui/Kennzahl';
import { Daten } from '../ui/Daten';

interface Zeile {
  id: string;
  nummer: string | null;
  status: string;
  betrag_rappen: number | null;
  frist_bis: string | null;
  erstellt_am: string;
  versendet_am: string | null;
  bestaetigt_am: string | null;
  baustelle: { bezeichnung: string | null; konto_nr: string; kunde?: { name: string | null } | null } | null;
}

/** Bestätigte Rapporte: nur die jüngsten — offene (Entwurf, beim Kunden, Rückfrage, Frist) kommen immer alle. */
const BESTAETIGT_ANZAHL = 100;
const SPALTEN = 'id,nummer,status,betrag_rappen,frist_bis,erstellt_am,versendet_am,bestaetigt_am,baustelle:baustelle_id(bezeichnung,konto_nr,kunde:kunde_id(name))';

/** Rückfrage der Bauleitung, die noch nicht beantwortet ist: jüngster Eintrag «rueckfrage» nach dem letzten Versand. */
interface OffeneRueckfrage { regierapport_id: string; zeitpunkt: string; kommentar: string | null }
interface LogZeile { regierapport_id: string; ereignis: string; zeitpunkt: string; detail: { kommentar?: string } | null }
export function offeneRueckfragen(logs: LogZeile[], statusVon: (id: string) => string | undefined): Map<string, OffeneRueckfrage> {
  const letzteSendung = new Map<string, string>();
  const rueckfrage = new Map<string, OffeneRueckfrage>();
  for (const l of logs) {
    if (l.ereignis === 'gesendet' && (letzteSendung.get(l.regierapport_id) ?? '') < l.zeitpunkt) letzteSendung.set(l.regierapport_id, l.zeitpunkt);
  }
  for (const l of logs) {
    if (l.ereignis !== 'rueckfrage') continue;
    // Eine Rückfrage vor dem letzten Versand ist erledigt: der Rapport wurde korrigiert und nochmals geschickt
    if ((letzteSendung.get(l.regierapport_id) ?? '') > l.zeitpunkt) continue;
    if (statusVon(l.regierapport_id) === 'bestaetigt') continue;
    const bisher = rueckfrage.get(l.regierapport_id);
    if (!bisher || bisher.zeitpunkt < l.zeitpunkt) rueckfrage.set(l.regierapport_id, { regierapport_id: l.regierapport_id, zeitpunkt: l.zeitpunkt, kommentar: l.detail?.kommentar ?? null });
  }
  return rueckfrage;
}

const GRUPPEN: { key: Gruppe; titel: string; text: string; icon: typeof FileText; kopf: string; leer: string }[] = [
  { key: 'entwurf', titel: 'Entwürfe', text: 'noch nicht verschickt', icon: FileText, kopf: 'bg-amber', leer: 'Keine Entwürfe — Regierapporte entstehen aus der Wochenübersicht.' },
  { key: 'kunde', titel: 'Beim Kunden', text: 'warten auf die Unterschrift', icon: Send, kopf: 'bg-steel', leer: 'Nichts beim Kunden.' },
  { key: 'bestaetigt', titel: 'Bestätigt', text: 'bereit zum Verrechnen', icon: CheckCircle2, kopf: 'bg-good', leer: 'Noch nichts bestätigt.' },
];

/**
 * Baustellen-Filter als eigenes Auswahlfenster (kein Browser-Select): Suche, Anzahl je Baustelle, Haken bei der gewählten.
 * T-47 (Konzept K_C): ruhiger Chip im Zweitknopf-Stil mit Symbol und Chevron — am PC in der Leiste der Tabellenkarte,
 * das Fenster klappt dort nach links auf (`links`).
 */
function BaustellenWahl({ baustellen, wert, setzen, links = false }: { baustellen: { konto_nr: string; bezeichnung: string; n: number }[]; wert: string; setzen: (knr: string) => void; links?: boolean }) {
  const [offen, setOffen] = useState(false);
  const [suche, setSuche] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const feld = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!offen) return;
    setSuche('');
    setTimeout(() => feld.current?.focus(), 0);
    const zu = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOffen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOffen(false); };
    document.addEventListener('mousedown', zu);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', zu); document.removeEventListener('keydown', esc); };
  }, [offen]);
  const gewaehlt = baustellen.find((b) => b.konto_nr === wert);
  const q = suche.trim();
  const treffer = q ? baustellenSuchen(baustellen, q, baustellen.length) : baustellen;
  return (
    <div ref={box} className="relative">
      <span className="flex items-center gap-1">
        <button type="button" onClick={() => setOffen((o) => !o)} aria-expanded={offen} aria-haspopup="listbox"
          className={'btn-ghost max-w-[300px] justify-start pl-3 pr-2.5 ' + (offen ? 'btn-ghost-offen' : '')}>
          <MapPin size={15} aria-hidden="true" />
          <span className="truncate">{gewaehlt ? <><span className="font-mono">{gewaehlt.konto_nr}</span> <Daten>{gewaehlt.bezeichnung}</Daten></> : 'Alle Baustellen'}</span>
          <ChevronDown size={14} className={'transition-transform ' + (offen ? 'rotate-180' : '')} aria-hidden="true" />
        </button>
        {wert && (
          <button type="button" onClick={() => setzen('')} aria-label="Baustellen-Filter aufheben" className="grid h-8 w-8 place-items-center rounded-full text-ink3 hover:bg-surface-2 hover:text-ink"><X size={15} /></button>
        )}
      </span>
      {offen && (
        <div className={'absolute z-30 mt-2 w-[320px]  max-w-[calc(100vw-2rem)] overflow-hidden rounded-[14px] border border-line bg-surface shadow-[0_1px_2px_rgb(17_17_19/0.05),0_16px_40px_-8px_rgb(17_17_19/0.18)] ' + (links ? 'left-0' : 'right-0')}>
          <div className="flex items-center gap-2 border-b border-line px-3 py-2">
            <Search size={15} className="shrink-0 text-ink3" aria-hidden="true" />
            <input ref={feld} value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Baustelle oder Nummer …" className="w-full bg-transparent text-sm outline-none placeholder:text-ink3" />
          </div>
          <div className="max-h-[320px] overflow-y-auto py-1">
            <button type="button" onClick={() => { setzen(''); setOffen(false); }} className={'flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-ground ' + (!wert ? 'font-medium text-ink' : 'text-ink2')}>
              <span>Alle Baustellen</span>
              {!wert && <Check size={15} className="text-accent" aria-hidden="true" />}
            </button>
            {treffer.map((b) => {
              const aktiv = b.konto_nr === wert;
              return (
                <button key={b.konto_nr} type="button" onClick={() => { setzen(b.konto_nr); setOffen(false); }} className={'flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-ground ' + (aktiv ? 'bg-accent-soft/60' : '')}>
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="knr">{b.konto_nr}</span>
                    <span className={'truncate ' + (aktiv ? 'font-medium text-ink' : 'text-ink2')}><Daten>{b.bezeichnung || 'Baustelle'}</Daten></span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-xs text-ink3">
                    {b.n}
                    {aktiv && <Check size={15} className="text-accent" aria-hidden="true" />}
                  </span>
                </button>
              );
            })}
            {treffer.length === 0 && <p className="px-3 py-3 text-sm text-ink3">Nichts gefunden.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

export function RegieListe() {
  /** SGUV-Liste läuft ab? (Prüfung 28.11.2026) */
  const tarifWarnung = useMemo(() => tarifHinweis(iso(new Date())), []);
  const [zeilen, setZeilen] = useState<Zeile[]>([]);
  const [logs, setLogs] = useState<LogZeile[]>([]);
  const [laedt, setLaedt] = useState(true);
  const [fehler, setFehler] = useState('');
  /** Es gibt mehr bestätigte Rapporte als die gezeigten */
  const [gekuerzt, setGekuerzt] = useState(false);
  // Baustellen-Filter in der URL (?baustelle=903091), damit man einen Link darauf setzen kann
  const [params, setParams] = useSearchParams();
  const baustelleFilter = params.get('baustelle') ?? '';
  const baustelleSetzen = (knr: string) => paramSetzen('baustelle', knr);
  /** PC (T-30): Klick auf einen farbigen Kopf = nur dieser Stand (?stand=kunde) */
  const standFilter = (['entwurf', 'kunde', 'bestaetigt'] as const).find((g) => g === params.get('stand')) ?? null;
  function paramSetzen(name: string, wert: string) {
    const neu = new URLSearchParams(params);
    if (wert) neu.set(name, wert); else neu.delete(name);
    setParams(neu, { replace: true });
  }
  /** Ab lg die Tabelle (Konzept A «Einfach breiter», T-30) — Handy und iPad behalten die Karten */
  const pc = useBreite(PC);

  /**
   * Vorher die jüngsten 100 Rapporte überhaupt — ein alter Rapport beim Kunden oder mit Rückfrage fiel so still aus der
   * Liste und aus der Summe «unterwegs» (13.10.2026). Jetzt: alles Offene seitenweise, nur bei den bestätigten die jüngsten.
   */
  useEffect(() => {
    if (!supabase) return;
    const c = supabase;
    void (async () => {
      try {
        const [offen, bestaetigt] = await Promise.all([
          alle<Zeile>((von, bis) => c.from('regierapport').select(SPALTEN).neq('status', 'bestaetigt').order('erstellt_am', { ascending: false }).order('id').range(von, bis)),
          c.from('regierapport').select(SPALTEN).eq('status', 'bestaetigt').order('bestaetigt_am', { ascending: false, nullsFirst: false }).order('id').limit(BESTAETIGT_ANZAHL + 1),
        ]);
        if (bestaetigt.error) throw new Error(bestaetigt.error.message);
        const zu = (bestaetigt.data ?? []) as unknown as Zeile[];
        const alleZeilen = [...offen, ...zu.slice(0, BESTAETIGT_ANZAHL)];
        // Rückfragen und Versände dieser Rapporte — daraus ergibt sich, welche Rückfrage noch offen ist. In Stücken: jede id
        // steht in der Adresse der Anfrage.
        const l = await Promise.all(stuecke(alleZeilen.map((r) => r.id)).map((ids) => alle<LogZeile>((von, bis) =>
          c.from('zustellung_log').select('regierapport_id,ereignis,zeitpunkt,detail').in('regierapport_id', ids).in('ereignis', ['rueckfrage', 'gesendet']).order('id').range(von, bis))));
        setZeilen(alleZeilen);
        setGekuerzt(zu.length > BESTAETIGT_ANZAHL);
        setLogs(l.flat());
        setFehler('');
      } catch (e) {
        setFehler(e instanceof Error ? e.message : String(e));
      }
      setLaedt(false);
    })();
  }, []);

  // Heute nach Ortszeit — toISOString() wäre UTC, und zwischen Mitternacht und 2 Uhr stünde «Frist heute» einen Tag falsch
  const heuteIso = iso(new Date());
  const rueckfragenOffen = useMemo(() => offeneRueckfragen(logs, (id) => zeilen.find((z) => z.id === id)?.status), [logs, zeilen]);
  // Alle Baustellen mit Rapporten, für den Filter — nach Anzahl, dann Name
  const baustellen = useMemo(() => {
    const m = new Map<string, { konto_nr: string; bezeichnung: string; n: number }>();
    for (const z of zeilen) {
      if (!z.baustelle) continue;
      const e = m.get(z.baustelle.konto_nr) ?? { konto_nr: z.baustelle.konto_nr, bezeichnung: z.baustelle.bezeichnung ?? '', n: 0 };
      e.n += 1;
      m.set(z.baustelle.konto_nr, e);
    }
    return [...m.values()].sort((a, b) => b.n - a.n || a.bezeichnung.localeCompare(b.bezeichnung, 'de'));
  }, [zeilen]);
  const gefiltert = useMemo(() => (baustelleFilter ? zeilen.filter((z) => z.baustelle?.konto_nr === baustelleFilter) : zeilen), [zeilen, baustelleFilter]);
  const proGruppe = useMemo(() => {
    const m: Record<Gruppe, Zeile[]> = { entwurf: [], kunde: [], bestaetigt: [] };
    for (const z of gefiltert) m[GRUPPE_VON[z.status] ?? 'kunde'].push(z);
    // Beim Kunden: das Dringende zuoberst (Frist abgelaufen, Rückfrage), dann nach Frist
    m.kunde.sort((a, b) => {
      const r = (z: Zeile) => (z.status === 'frist_abgelaufen' ? 0 : z.status === 'rueckfrage' ? 1 : 2);
      return r(a) - r(b) || (a.frist_bis ?? '').localeCompare(b.frist_bis ?? '');
    });
    return m;
  }, [gefiltert]);
  const summe = (l: Zeile[]) => l.reduce((s, z) => s + (z.betrag_rappen ?? 0), 0);
  /** Leiste über der Tabelle (T-47, K_C): Baustellen-Filter als ruhiger Chip, daneben die Anzahl */
  const leiste = (
    <div className="flex min-h-[57px] flex-wrap items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2.5">
      {baustellen.length > 1 && <BaustellenWahl baustellen={baustellen} wert={baustelleFilter} setzen={baustelleSetzen} links />}
      <span className="text-[13px] text-ink3">
        {gefiltert.length} {gefiltert.length === 1 ? 'Rapport' : 'Rapporte'}
        {baustelleFilter && <> · {formatChf(summe(gefiltert))}</>}
      </span>
    </div>
  );
  const dringend = proGruppe.kunde.filter((z) => z.status === 'frist_abgelaufen' || z.status === 'rueckfrage').length;

  const ueberfaellig = proGruppe.kunde.filter((z) => zeile2(z, 'kunde', heuteIso).warn === 'rot').length;
  const rueckfragen = proGruppe.kunde.filter((z) => rueckfragenOffen.has(z.id)).length;
  /** Unterzeile im farbigen Kopf: Anzahl, beim Kunden dazu überfällig und Rückfragen */
  function unter(g: Gruppe): string {
    const liste = proGruppe[g];
    const text = GRUPPEN.find((x) => x.key === g)?.text ?? '';
    return g === 'kunde'
      ? [`${liste.length} ${liste.length === 1 ? 'Rapport' : 'Rapporte'}`, ueberfaellig > 0 ? `${ueberfaellig} überfällig` : '', rueckfragen > 0 ? `${rueckfragen} Rückfrage${rueckfragen === 1 ? '' : 'n'}` : ''].filter(Boolean).join(' · ')
      : g === 'bestaetigt' && gekuerzt
        ? `die letzten ${liste.length} Rapporte · ${text}`
        : `${liste.length} ${liste.length === 1 ? 'Rapport' : 'Rapporte'} · ${text}`;
  }
  /** Dieselbe Zeile für die Kennzahl-Karte am PC — «N überfällig» rot (Konzept A); jeder Teil ein eigener Textknoten (Englisch) */
  function unterKarte(g: Gruppe): ReactNode {
    if (g !== 'kunde') return unter(g);
    const n = proGruppe.kunde.length;
    return (
      <>
        {/* Zahl und Wort bleiben zusammen (nie «1 / Rückfrage» bei 1024) */}
        <span className="whitespace-nowrap">{`${n} ${n === 1 ? 'Rapport' : 'Rapporte'}`}</span>
        {ueberfaellig > 0 && <><span className="text-ink3"> · </span><span className="whitespace-nowrap font-medium text-accent-deep">{`${ueberfaellig} überfällig`}</span></>}
        {rueckfragen > 0 && <><span className="text-ink3"> · </span><span className="whitespace-nowrap">{`${rueckfragen} Rückfrage${rueckfragen === 1 ? '' : 'n'}`}</span></>}
      </>
    );
  }

  return (
    <Shell zurueck breitAmPc>
      {tarifWarnung && (
        <p className={'mb-4 rounded-xl px-4 py-3 text-sm ' + (tarifWarnung.art === 'abgelaufen' ? 'bg-accent-soft text-accent-deep' : 'bg-amber-soft text-ink')} role="status">
          {tarifWarnung.text}
        </p>
      )}
      <div className="space-y-5">
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div>
            <h1 className="text-[26px] font-semibold tracking-tight lg:text-[28px]">Regierapporte</h1>
            <p className="mt-1 text-sm text-ink3">
              {laedt ? 'lädt …' : (
                <>
                  <span className="font-medium text-ink">{formatChf(summe(proGruppe.entwurf) + summe(proGruppe.kunde))}</span> unterwegs
                  {' · '}
                  <span className="font-medium text-ink">{formatChf(summe(proGruppe.bestaetigt))}</span> bestätigt{gekuerzt ? ` (die letzten ${BESTAETIGT_ANZAHL})` : ''}
                  {dringend > 0 && <> · <span className="font-medium text-accent-deep">{dringend} zum Nachfassen</span></>}
                </>
              )}
            </p>
          </div>
          {/* T-31: «Regierapport erstellen» — auch ohne Regie-Meldung des Teams, Baustelle und Tag wählen.
              T-47 (K_C, Amir): im Kopf nur noch dieser eine Hauptknopf; die Wochenübersicht ist über die Seitenleiste da,
              der Baustellen-Filter steht in der Leiste der Tabelle (Handy: über den Karten). */}
          <Link to="/regie/erstellen" className="cta inline-flex w-auto items-center gap-1.5 px-4 py-2 text-sm">
            <Plus size={16} strokeWidth={2.4} aria-hidden="true" /> Regierapport erstellen
          </Link>
        </header>

        {!pc && baustellen.length > 1 && (
          <div className="flex items-center gap-3">
            <BaustellenWahl baustellen={baustellen} wert={baustelleFilter} setzen={baustelleSetzen} links />
            <span className="text-[13px] text-ink3">{gefiltert.length} {gefiltert.length === 1 ? 'Rapport' : 'Rapporte'}</span>
          </div>
        )}
        {!pc && baustelleFilter && (
          <p className="-mt-3 text-xs text-ink3">
            Nur <span className="knr">{baustelleFilter}</span> <Daten>{baustellen.find((b) => b.konto_nr === baustelleFilter)?.bezeichnung}</Daten> · {gefiltert.length} {gefiltert.length === 1 ? 'Rapport' : 'Rapporte'} · {formatChf(summe(gefiltert))}
          </p>
        )}

        {fehler && (
          <p className="rounded-[12px] border border-accent/40 bg-accent-soft px-4 py-3 text-sm text-accent-deep">Regierapporte konnten nicht geladen werden: {fehler}</p>
        )}
        {!laedt && zeilen.length > 0 && gefiltert.length === 0 && (
          pc ? (
            <section className="card p-0">
              {leiste}
              <p className="px-4 py-4 text-sm text-ink3">Keine Regierapporte für diese Baustelle.</p>
            </section>
          ) : <div className="card text-sm text-ink3">Keine Regierapporte für diese Baustelle.</div>
        )}
        {!laedt && !fehler && zeilen.length === 0 && (
          <div className="card text-sm text-ink3">
            Noch keine Regierapporte. Der Weg: <Link to="/cockpit" className="link">Wochenübersicht</Link> → gelbe Karte «Regieverdacht» → «Regierapport vorrechnen ›».
          </div>
        )}

        {/* Rückfragen der Bauleitung — die eine Sache, die eine Antwort braucht, darum zuoberst */}
        {pc && !laedt && gefiltert.length > 0 && (
          <RegieTabelle proGruppe={proGruppe} rueckfragenOffen={rueckfragenOffen} zeilen={zeilen} heuteIso={heuteIso} gekuerzt={gekuerzt}
            standFilter={standFilter} setStandFilter={(g) => paramSetzen('stand', g ?? '')} unter={unter}
            unterKarte={unterKarte} ueberfaellig={ueberfaellig} rueckfragen={rueckfragen} leiste={leiste} />
        )}

        {!pc && !laedt && rueckfragenOffen.size > 0 && (
          <section className="rounded-[16px] border border-amber/40 bg-amber-soft/50 p-4">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-amber-deep">
              <MessageCircleQuestion size={16} strokeWidth={2} aria-hidden="true" />
              Rückfragen der Bauleitung · {rueckfragenOffen.size}
            </h2>
            <div className="mt-2 space-y-2">
              {[...rueckfragenOffen.values()].sort((a, b) => b.zeitpunkt.localeCompare(a.zeitpunkt)).map((rf) => {
                const z = zeilen.find((x) => x.id === rf.regierapport_id);
                if (!z) return null;
                return (
                  <Link key={rf.regierapport_id} to={`/regie/${z.id}`} className="block rounded-[12px] bg-surface px-3.5 py-2.5 transition-colors hover:bg-ground">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <span className="text-sm font-semibold"><span data-daten="">{z.baustelle?.bezeichnung ?? 'Baustelle'}</span> <span className="font-mono text-xs font-normal text-ink3">{z.nummer ?? ''}</span></span>
                      <span className="text-xs text-ink3">{kurz(rf.zeitpunkt)} · {z.status === 'entwurf' ? 'zurück auf Entwurf — nochmals senden' : 'wartet auf deine Antwort'}</span>
                    </div>
                    {rf.kommentar && <p className="mt-1 text-sm italic text-ink2">«<Daten>{rf.kommentar}</Daten>»</p>}
                  </Link>
                );
              })}
            </div>
          </section>
        )}

        {!pc && !laedt && gefiltert.length > 0 && (
          <div className="grid gap-4 lg:grid-cols-3">
            {GRUPPEN.map((g) => {
              const liste = proGruppe[g.key];
              const I = g.icon;
              return (
                <section key={g.key} className="overflow-hidden rounded-[16px] bg-surface shadow-[0_1px_2px_rgb(17_17_19/0.04),0_8px_24px_rgb(17_17_19/0.04)]">
                  {/* Farbiger Kopf: Stand, Summe, Anzahl — das ist die Zahl, die zählt */}
                  <div className={'px-4 py-3 text-white ' + g.kopf}>
                    <p className="flex items-center gap-1.5 text-xs font-medium opacity-90"><I size={14} strokeWidth={2} aria-hidden="true" />{g.titel}</p>
                    <p className="mt-0.5 font-mono text-[22px] font-semibold tabular-nums leading-tight">{formatChf(summe(liste))}</p>
                    <p className="mt-0.5 text-[11px] opacity-80">{unter(g.key)}</p>
                  </div>
                  {liste.length === 0 ? (
                    <p className="px-4 py-4 text-xs text-ink3">{g.leer}</p>
                  ) : (
                    <div className="divide-y divide-line">
                      {liste.map((z) => {
                        const rf = rueckfragenOffen.get(z.id);
                        const v = rf ? { text: `Rückfrage · ${kurz(rf.zeitpunkt)}`, warn: 'gelb' as const } : zeile2(z, g.key, heuteIso);
                        return (
                          <Link key={z.id} to={`/regie/${z.id}`} className={'block px-4 py-2.5 transition-colors hover:bg-ground ' + (v.warn === 'rot' ? 'bg-accent-soft/60 hover:bg-accent-soft' : v.warn === 'gelb' ? 'bg-amber-soft/50 hover:bg-amber-soft' : '')}>
                            <div className="flex items-start justify-between gap-3">
                              <p data-daten="" className="min-w-0 truncate text-[14px] font-semibold leading-tight">{z.baustelle?.bezeichnung ?? 'Baustelle'}</p>
                              <span className="shrink-0 font-mono text-[14px] font-semibold tabular-nums">{z.betrag_rappen != null ? formatChf(z.betrag_rappen) : '—'}</span>
                            </div>
                            <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[11px] text-ink3">
                              {z.baustelle && <span className="knr">{z.baustelle.konto_nr}</span>}
                              <span className={v.warn === 'rot' ? 'font-semibold text-accent-deep' : v.warn === 'gelb' ? 'font-semibold text-amber-deep' : ''}>{v.text}</span>
                              {z.nummer && <span className="font-mono">{z.nummer}</span>}
                            </p>
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </Shell>
  );
}

/**
 * Regierapporte am PC (T-30, Konzept A «Einfach breiter», Amir 05.12.2026): oben je Stand eine Kennzahl-Karte wie im
 * Leitstand (seit T-35; Klick = nur dieser Stand), die Rückfrage schrumpft auf eine Zeile, darunter eine nach Stand gruppierte
 * Tabelle. Stil seit T-35 nach Konzept A der Tabellen-Runde: Gruppen als leichte Überschrift mit farbigem Strich, Köpfe
 * normal geschrieben, «Frist verstrichen» mit Hauch Rosa und rotem Rand links, «Frist heute» nur im Text. Unter 1280 px stehen Nummer und Kunde unter der Baustelle, Erstellt · Versand unter der Frist. Eine Spalte «Stand» gibt es nicht: die Tabelle wird
 * nie breiter als 1124 px (Shell), und mit ihr wurden bei 1440 px die Baustellen abgeschnitten — der Stand steht schon in
 * der Gruppenzeile, Frist und Rückfrage in der Spalte «Frist».
 */
function RegieTabelle({ proGruppe, rueckfragenOffen, zeilen, heuteIso, gekuerzt, standFilter, setStandFilter, unter, unterKarte, ueberfaellig, rueckfragen, leiste }: {
  proGruppe: Record<Gruppe, Zeile[]>;
  rueckfragenOffen: Map<string, OffeneRueckfrage>;
  zeilen: Zeile[];
  heuteIso: string;
  gekuerzt: boolean;
  standFilter: Gruppe | null;
  setStandFilter: (g: Gruppe | null) => void;
  unter: (g: Gruppe) => string;
  unterKarte: (g: Gruppe) => ReactNode;
  ueberfaellig: number;
  rueckfragen: number;
  /** Leiste über der Tabelle (T-47): Baustellen-Filter und Anzahl */
  leiste: ReactNode;
}) {
  const navigate = useNavigate();
  const xl = useBreite(XL);
  /** Spalte «Nummer» erst ab 1400 px — darunter steht sie unter der Baustelle (E-34) */
  const mitNummer = useBreite(SEHR_BREIT);
  const summe = (l: Zeile[]) => l.reduce((s, z) => s + (z.betrag_rappen ?? 0), 0);
  const spalten = 3 + (xl ? 2 : 0) + (mitNummer ? 1 : 0);
  const gezeigt = GRUPPEN.filter((g) => !standFilter || g.key === standFilter);
  const rf = [...rueckfragenOffen.values()].sort((a, b) => b.zeitpunkt.localeCompare(a.zeitpunkt));
  // Ab 1280 px schlanke feste Spalten (px-3), damit Baustelle und Kunde bei 1440 ganz stehen (Skeptiker E-34)
  const px = xl ? 'px-3 first:pl-4 last:pr-4' : 'px-4';
  // Konzept A (T-35): Spaltenköpfe normal geschrieben, grau, ohne Fläche
  const TH = px + ' py-[11px] text-left text-[12px] font-medium text-ink3';
  const TD = px + ' py-3 align-middle';
  /** Rand links bei verstrichener Frist (an der ersten Zelle der Zeile) */
  const RAND_ROT = ' shadow-[inset_2px_0_0_var(--color-accent)]';
  /** Kurzer farbiger Strich vor dem Stand in der Gruppenzeile */
  const STRICH: Record<Gruppe, string> = { entwurf: 'bg-amber', kunde: 'bg-steel', bestaetigt: 'bg-good' };
  /** Kennzahl-Karte je Stand: Quadrat in der Farbe des Standes, Pille nur mit Aussage — «Frist!» rot nur bei verstrichener Frist */
  function standKarte(g: Gruppe, liste: Zeile[], an: boolean): KennzahlDaten {

    const n = liste.length;
    const pille: [string, KennzahlTon] | null = g === 'entwurf' ? (n > 0 ? ['offen', 'bernstein'] : null)
      : g === 'kunde' ? (ueberfaellig > 0 ? ['Frist!', 'rot'] : rueckfragen > 0 ? ['Rückfrage', 'bernstein'] : null)
        : n > 0 ? ['bereit', 'gruen'] : null;
    return {
      titel: GRUPPEN.find((x) => x.key === g)?.titel ?? '',
      wert: geldTeileJetzt(summe(liste)),
      kontext: unterKarte(g),
      zusatz: null,
      ton: g === 'entwurf' ? 'bernstein' : g === 'kunde' ? 'blau' : 'gruen',
      pille: pille?.[0] ?? null, pilleTon: pille?.[1] ?? null,
      aktion: an ? 'alle zeigen' : 'nur diese', aktionFarbe: 'grau', zustand: 'ok',
    };
  }

  return (
    <>
      {/* Kennzahl-Karten wie im Leitstand (T-35, Konzept A der Tabellen-Runde): Stand, Summe, Anzahl — Klick zeigt nur
          diesen Stand, nochmals Klick alle (?stand=…, wie die Filter-Bänder aus T-30) */}
      <div className={LEISTE_KZ + ' grid-cols-3'}>
        {GRUPPEN.map((g) => {
          const an = standFilter === g.key;
          return (
            <Kennzahl key={g.key} karte={standKarte(g.key, proGruppe[g.key], an)} symbol={g.icon}
              beiKlick={() => setStandFilter(an ? null : g.key)} gedrueckt={an} gedimmt={!!standFilter && !an} aktionSymbol={an ? X : ArrowRight} />
          );
        })}
      </div>

      {/* Rückfragen der Bauleitung — je eine Zeile, Text gekürzt; ganz zu lesen im Rapport */}
      {rf.length > 0 && (
        <section className="flex items-start gap-4 rounded-[16px] border border-amber/40 bg-amber-soft/50 px-4 py-3">
          <h2 className="flex shrink-0 items-center gap-2 py-2 text-sm font-semibold text-amber-deep">
            <MessageCircleQuestion size={16} strokeWidth={2} aria-hidden="true" />
            Rückfrage{rf.length === 1 ? '' : 'n'} · {rf.length}
          </h2>
          <div className="min-w-0 flex-1 space-y-1.5">
            {rf.map((r) => {
              const z = zeilen.find((x) => x.id === r.regierapport_id);
              if (!z) return null;
              return (
                <Link key={r.regierapport_id} to={`/regie/${z.id}`} className="block rounded-[12px] bg-surface px-3.5 py-2 transition-colors hover:bg-ground">
                  {/* Ab 1280 px eine Zeile, der Kommentar behält mindestens 220 px; darunter steht er in einer eigenen Zeile
                      (bis zwei Zeilen) — vorher verschwand er bei 1024 ganz (Skeptiker E-35) */}
                  <span className="flex min-w-0 items-baseline gap-3">
                    <span data-daten="" className="min-w-0 truncate text-sm font-semibold">{z.baustelle?.bezeichnung ?? 'Baustelle'}</span>
                    {z.nummer && <span className="shrink-0 font-mono text-xs text-ink3">{z.nummer}</span>}
                    {xl && r.kommentar && <span data-daten="" className="min-w-[220px] flex-1 truncate text-sm italic text-ink2" title={r.kommentar}>«{r.kommentar}»</span>}
                    <span className={'shrink-0 text-xs text-ink3' + (xl && r.kommentar ? '' : ' ml-auto')}>{kurz(r.zeitpunkt)} · {z.status === 'entwurf' ? 'zurück auf Entwurf — nochmals senden' : 'wartet auf deine Antwort'} ›</span>
                  </span>
                  {!xl && r.kommentar && <span data-daten="" className="mt-0.5 line-clamp-2 text-sm italic text-ink2" title={r.kommentar}>«{r.kommentar}»</span>}
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Ohne overflow-hidden an der Karte: das Fenster des Baustellen-Filters in der Leiste ragt über die Karte hinaus.
          Die Tabelle schneidet ihre Ecken selbst (rosa Zeilen unten). */}
      <section className="card p-0" aria-label="Regierapporte nach Stand">
        {leiste}
        <div className="overflow-hidden rounded-b-[15px]">
        <table className="w-full table-fixed border-collapse text-[14px]">
          <thead>
            <tr className="border-b border-line">
              {mitNummer && <th scope="col" className={TH + ' w-[124px]'}>Nummer</th>}
              <th scope="col" className={TH}>Baustelle</th>
              {xl && <th scope="col" className={TH + (mitNummer ? ' w-[17%]' : ' w-[21%]')}>Kunde</th>}
              {xl && <th scope="col" className={TH + ' w-[132px]'}>Erstellt · Versand</th>}
              <th scope="col" className={TH + (xl ? ' w-[192px]' : ' w-[200px]')}>Frist</th>
              {/* Betrag nie umbrechen (E-36): «Fr. 99'999.95» = 118 px Text + Polster (xl 12+16, sonst 16+16) */}
              <th scope="col" className={TH + (xl ? ' w-[148px]' : ' w-[152px]') + ' text-right'}>Betrag</th>
            </tr>
          </thead>
          <tbody>
            {gezeigt.map((g, i) => {
              const liste = proGruppe[g.key];
              return (
                <Fragment key={g.key}>
                  {/* Gruppe als leichte Überschrift (Konzept A): kurzer farbiger Strich, Stand, Zusatz grau, Summe rechts schwarz */}
                  <tr className="border-b border-line">
                    <td colSpan={spalten - 1} className={'px-4 pb-2.5 text-[13px] ' + (i === 0 ? 'pt-4' : 'pt-[22px]')}>
                      <span className="flex min-w-0 items-center gap-2.5">
                        <span className={'h-4 w-[3px] shrink-0 rounded-[2px] ' + STRICH[g.key]} aria-hidden="true" />
                        <span className="whitespace-nowrap text-[14px] font-semibold text-ink">{g.titel}</span>
                        <span className="truncate text-ink3">{unter(g.key)}</span>
                      </span>
                    </td>
                    <td className={'whitespace-nowrap px-4 pb-2.5 text-right font-mono text-[14px] font-semibold tabular-nums text-ink ' + (i === 0 ? 'pt-4' : 'pt-[22px]')}>{formatChf(summe(liste))}</td>
                  </tr>
                  {liste.length === 0 && (
                    <tr><td colSpan={spalten} className="px-4 py-3.5 text-[13px] text-ink3">{g.leer}</td></tr>
                  )}
                  {liste.map((z, j) => {
                    const v = fristSpalte(z, g.key, heuteIso, rueckfragenOffen.get(z.id)?.zeitpunkt);
                    const kunde = z.baustelle?.kunde?.name ?? null;
                    return (
                      // «Frist verstrichen»: Hauch Rosa und roter Rand links; «Frist heute» und Rückfrage nur im Text (Konzept A)
                      <tr key={z.id} onClick={() => navigate(`/regie/${z.id}`)}
                        className={'cursor-pointer transition-colors ' + (j < liste.length - 1 ? 'border-b border-[#f1efea] ' : '')
                          + (v.warn === 'rot' ? 'bg-[#fdf6f5] hover:bg-[#fbeeec]' : 'hover:bg-ground')}>
                        {mitNummer && <td className={TD + ' whitespace-nowrap font-mono text-[13px] text-ink2' + (v.warn === 'rot' ? RAND_ROT : '')}>{z.nummer ?? '—'}</td>}
                        <td className={TD + (v.warn === 'rot' && !mitNummer ? RAND_ROT : '')}>
                          {/* Konto-Nr. (und unter 1400 px die Nummer, unter 1280 px der Kunde) unter dem Namen — so bleibt der
                              Platz für die Bezeichnung (E-34) */}
                          <Link to={`/regie/${z.id}`} onClick={(e) => e.stopPropagation()} data-daten="" className="block truncate font-semibold text-ink" title={z.baustelle?.bezeichnung ?? undefined}>
                            {z.baustelle?.bezeichnung ?? 'Baustelle'}
                          </Link>
                          <span className="mt-0.5 block truncate text-[12.5px] text-ink3">
                            {z.baustelle && <span className="knr">{z.baustelle.konto_nr}</span>}
                            <Daten>{[!mitNummer ? z.nummer : null, !xl ? kunde : null].filter(Boolean).map((t) => ` · ${t}`).join('')}</Daten>
                          </span>
                        </td>
                        {xl && <td className={TD + ' truncate text-ink2'} title={kunde ?? undefined}><Daten>{kunde ?? <span className="text-ink3">—</span>}</Daten></td>}
                        {xl && <td className={TD + ' whitespace-nowrap text-[13px] tabular-nums text-ink3'}>{erstelltVersand(z)}</td>}
                        <td className={TD + ' text-[13px]'}>
                          {v.warn ? (
                            <span className={'flex min-w-0 items-center gap-[5px] font-semibold ' + (v.warn === 'rot' ? 'text-accent-deep' : 'text-amber-deep')}>
                              <span className={'h-1.5 w-1.5 shrink-0 rounded-full ' + (v.warn === 'rot' ? 'bg-accent' : 'bg-amber')} aria-hidden="true" />
                              {/* Wort darf gekürzt werden, das Datum nie (E-44: auf Englisch fehlte «22.11.») */}
                              <span className="flex min-w-0" title={v.text}>
                                <span className="truncate">{fristTeile(v.text).wort}</span>
                                {/* geschütztes Leerzeichen vorne: bleibt am Zeilenanfang des Teils stehen, ohne Extra-Abstand */}
                                {fristTeile(v.text).datum && <span className="shrink-0 whitespace-nowrap">{`${String.fromCharCode(0xa0)}· ${fristTeile(v.text).datum}`}</span>}
                              </span>
                            </span>
                          ) : <span className="block truncate text-ink3" title={v.text}>{v.text}</span>}
                          {!xl && <span className="mt-0.5 block whitespace-nowrap text-[12px] tabular-nums text-ink3" title="Erstellt · Versand">{erstelltVersand(z)}</span>}
                        </td>
                        <td className={TD + ' whitespace-nowrap text-right font-mono font-semibold tabular-nums'}>{z.betrag_rappen != null ? formatChf(z.betrag_rappen) : '—'}</td>
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        </div>
      </section>
      {gekuerzt && (!standFilter || standFilter === 'bestaetigt') && (
        <p className="-mt-2 text-xs text-ink3">Bestätigt: die letzten {proGruppe.bestaetigt.length} Rapporte.</p>
      )}
    </>
  );
}
