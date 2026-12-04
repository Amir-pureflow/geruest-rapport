/**
 * Tageskarte (24.10.2026, Amir: «so etwas wäre auch krass — mit Karte und wo Einsätze geplant sind», Screenshot Caturix):
 * links der Tag mit allen Einsätzen, rechts die Landkarte mit einem Punkt je Baustelle (Teams, Leute) und dem Werkhof.
 *
 * Daten wie in der Planung: Einsätze (`jahresplan`), Leute des Tages (`besetzung` aus festen Teams und `einsatz_person`,
 * ohne Abwesende). Orte aus Verwaltung → Baustellen («Adresse prüfen», 0050) — ohne geprüften Ort steht die Baustelle in
 * einer eigenen Liste mit Link zum Nachtragen.
 *
 * Live-Standort (T-20, 0067, Entscheid Amir 03.12.2026): Nur mit dem Schalter `funk_standort` und nur für heute kommen
 * die Teams als runde Punkte dazu («Team 2 · vor 3 Min.», pausiert ohne Ort). Es sind Teams, nicht Personen — gesendet
 * vom Teamgerät während der Arbeitszeit, ohne Verlauf. Ohne Schalter fragt diese Seite nichts davon ab.
 */
import { gemerkt, merken } from '../lib/merker';
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CalendarX2, ChevronLeft, ChevronRight, Clock, Flag, MapPinOff, MessageSquareText, Search, Users } from 'lucide-react';
import { Shell } from '../ui/Shell';
import { Avatar } from '../ui/Dialog';
import { supabase } from '../lib/supabase';
import { alleOderFehler } from '../lib/abfrage';
import { useAuffrischen, useNeuesteAnfrage } from '../lib/auffrischen';
import { addTage, ausIso, iso, kurz, montag } from '../lib/datum';
import { besetzung, type Versetzung } from '../lib/planung';
import { leuteAm, type KartenPerson } from '../lib/tageskarte';
import { feiertag } from '../lib/feiertage';
import { adresseText } from '../lib/adresse';
import { beginnText, liveStatus, punktPasst, punkteAm, teamKarten, wegeAm, type KartenPunkt, type LiveStatus, type PunktBaustelle, type TeamKarte } from '../lib/karte';
import { teamKurz, teamTon } from '../lib/teamStil';
import { arbeitstag, eigeneFirma, funktion } from '../lib/einstellungen';
import { sichtbareStandorte, veraltet, vorText, type TeamStandort } from '../lib/standort';
import { standortDemo, standorteLaden } from '../lib/standort_dienst';
import { istDemoFirma } from '../lib/demo';
import type { TeamPunkt } from '../ui/Landkarte';
import { FUNKTION_BUERO } from '../lib/benutzername';
import { uhrzeit } from '../lib/zeiten';

// Die Landkarte (MapLibre) nur hier laden — die anderen Seiten (und das Teamgerät beim Start) brauchen sie nicht
// Gleich beim Öffnen der Seite holen, parallel zu den Daten — und die Verbindung zu swisstopo schon aufbauen
const landkarteLaden = () => import('../ui/Landkarte');
void landkarteLaden().catch(() => undefined);
const Landkarte = lazy(() => landkarteLaden().then((m) => ({ default: m.Landkarte })));
if (!document.querySelector('link[rel="preconnect"][href="https://vectortiles.geo.admin.ch"]')) {
  const l = Object.assign(document.createElement('link'), { rel: 'preconnect', href: 'https://vectortiles.geo.admin.ch', crossOrigin: 'anonymous' });
  document.head.appendChild(l);
}

const TAGE_KURZ = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

interface Daten {
  punkte: { mitOrt: KartenPunkt[]; ohneOrt: KartenPunkt[] };
  werkhof: { lat: number; lon: number; adresse: string | null } | null;
  /** Namen der Teams (für den Live-Standort) — fehlt in Zwischenständen von vorher */
  teamNamen?: [string, string][];
}

/** Live-Standort (0067) neu lesen: jede Minute, solange die Seite sichtbar ist. */
const STANDORT_TAKT_MS = 60_000;
/** Älter als das: Punkt blasser (veraltet wird er erst nach 15 Min.). */
const STANDORT_ALT_MS = 5 * 60_000;


export function Karte() {
  const [params] = useSearchParams();
  const [tag, setTag] = useState(() => { const t = params.get('tag'); return t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : iso(new Date()); });
  // Zwischenspeicher je Tag (15.11.2026): ein schon gesehener Tag steht sofort da, geladen wird still dahinter
  const [daten, setDaten] = useState<Daten | null>(() => gemerkt<Daten>(`karte|${tag}`) ?? null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [laedt, setLaedt] = useState(() => !gemerkt(`karte|${tag}`));
  const [suche, setSuche] = useState('');
  const [auswahl, setAuswahl] = useState<string | null>(null);
  const [luftbild, setLuftbild] = useState(false);
  const anfrage = useNeuesteAnfrage();

  const laden = useCallback(async (still = false) => {
    if (!supabase) return;
    const c = supabase;
    const aktuell = anfrage();
    const vorher = gemerkt<Daten>(`karte|${tag}`);
    if (vorher && !still) { setDaten(vorher); setLaedt(false); still = true; }
    if (!still) setLaedt(true);
    const firma = eigeneFirma();
    const [t, p, m, v, a, f, fm, ma] = await Promise.all([
      c.from('team').select('id,bezeichnung,chefmonteur_id,chefmonteur:chefmonteur_id(name)').eq('aktiv', true),
      alleOderFehler<{ team_id: string | null; soll_leute: number | null; beginn_min: number | null; treffpunkt: string | null; hinweis: string | null; baustelle: PunktBaustelle | null }>((von, bis) =>
        c.from('jahresplan').select('team_id,soll_leute,beginn_min,treffpunkt,hinweis,baustelle:baustelle_id(id,konto_nr,bezeichnung,strasse,plz,ort,lat,lon)').lte('von', tag).gte('bis', tag).order('id').range(von, bis)),
      c.from('team_mitglied').select('team_id,mitarbeiter:mitarbeiter_id(id,name,aktiv,funktion)').is('bis', null),
      c.from('einsatz_person').select('datum,mitarbeiter_id,team_id').eq('datum', tag),
      c.from('abwesenheit').select('mitarbeiter_id,art').eq('datum', tag),
      firma ? c.from('firma').select('werkhof_adresse,werkhof_lat,werkhof_lon').eq('id', firma.id).maybeSingle() : Promise.resolve({ data: null, error: null }),
      // Vom Team als «fehlt» gemeldet (0053) — zählt wie abwesend
      c.from('fehlmeldung').select('id,mitarbeiter_id').eq('status', 'offen').eq('datum', tag),
      // Namen für die Detailkarte (auch Eingeteilte aus anderen Teams und ohne Team)
      c.from('mitarbeiter').select('id,name').eq('aktiv', true),
    ]);
    if (!aktuell()) return;
    const err = t.error ?? p.error ?? m.error;
    if (err) { setFehler('Karte konnte nicht geladen werden: ' + err.message); setLaedt(false); return; }
    const teamZeilen = (t.data ?? []) as unknown as { id: string; bezeichnung: string; chefmonteur_id: string | null; chefmonteur: { name: string } | null }[];
    const teams = new Map(teamZeilen.map((x) => [x.id, { name: x.bezeichnung, chef: x.chefmonteur?.name ?? null }]));
    // Leute je Team an diesem Tag — wie die Planung: feste Leute, versetzt, eingeteilt, ohne Abwesende
    const basis = new Map<string, string[]>();
    const fest = new Map<string, { id: string; name: string }[]>();
    for (const x of (m.data ?? []) as unknown as { team_id: string; mitarbeiter: { id: string; name: string; aktiv: boolean; funktion: string } | null }[]) {
      if (!x.mitarbeiter?.aktiv || x.mitarbeiter.funktion === FUNKTION_BUERO) continue;
      basis.set(x.team_id, [...(basis.get(x.team_id) ?? []), x.mitarbeiter.id]);
      fest.set(x.team_id, [...(fest.get(x.team_id) ?? []), { id: x.mitarbeiter.id, name: x.mitarbeiter.name }]);
    }
    const abwArt = new Map(((a.data ?? []) as { mitarbeiter_id: string; art: string }[]).map((x) => [x.mitarbeiter_id, x.art]));
    const fehlt = new Map(((fm.error ? [] : fm.data ?? []) as { id: string; mitarbeiter_id: string }[]).map((x) => [x.mitarbeiter_id, x.id]));
    const abwesend = new Set([...abwArt.keys(), ...fehlt.keys()]);
    const versetzt = (v.error ? [] : (v.data ?? [])) as Versetzung[];
    const leute = new Map<string, number>();
    for (const [teamId, b] of besetzung(basis, versetzt, tag)) leute.set(teamId, b.ids.filter((id) => !abwesend.has(id)).length);
    // Wer je Team da ist, dazukommt, fehlt oder weg ist — für die Detailkarte, Chefmonteur zuerst
    const namen = new Map(((ma.data ?? []) as { id: string; name: string }[]).map((x) => [x.id, x.name]));
    const teamNamen = new Map(teamZeilen.map((x) => [x.id, x.bezeichnung]));
    const personen = new Map<string, KartenPerson[]>();
    for (const tz of teamZeilen) {
      const liste = [...(fest.get(tz.id) ?? [])].sort((x, y) => (x.id === tz.chefmonteur_id ? -1 : y.id === tz.chefmonteur_id ? 1 : x.name.localeCompare(y.name, 'de')));
      personen.set(tz.id, leuteAm({ teamId: tz.id, fest: liste, versetzt, abwesend: abwArt, fehlt, namen, teamNamen, datum: tag }));
    }
    const w = f.error ? null : (f.data as { werkhof_adresse: string | null; werkhof_lat: number | null; werkhof_lon: number | null } | null);
    const neu: Daten = {
      punkte: punkteAm({ einsaetze: p.data ?? [], teams, leute, personen }),
      werkhof: w && w.werkhof_lat != null && w.werkhof_lon != null ? { lat: w.werkhof_lat, lon: w.werkhof_lon, adresse: w.werkhof_adresse } : null,
      teamNamen: teamZeilen.map((x) => [x.id, x.bezeichnung]),
    };
    if (!p.error) merken(`karte|${tag}`, neu);
    setDaten(neu);
    setFehler(p.error ? 'Einsätze konnten nicht geladen werden.' : null);
    setLaedt(false);
  }, [tag, anfrage]);
  useEffect(() => { setAuswahl(null); void laden(); }, [laden]);
  useAuffrischen(() => laden(true));

  // Live-Standort (0067): nur mit Schalter, nur heute, nur solange die Seite sichtbar ist
  const heuteIso = iso(new Date());
  const mitStandort = funktion('standort') && tag === heuteIso;
  const [standorte, setStandorte] = useState<TeamStandort[]>([]);
  const [standortFehler, setStandortFehler] = useState<string | null>(null);
  // Erst nach dem ersten erfolgreichen Laden weiss die Liste, wer keinen Standort hat (E-19)
  const [standortGeladen, setStandortGeladen] = useState(false);
  const [jetzt, setJetzt] = useState(() => Date.now());
  useEffect(() => {
    if (!mitStandort) { setStandorte([]); setStandortGeladen(false); return; }
    let weg = false;
    // Demo: Beispiel-Standorte höchstens einmal je Seitenbesuch nachsetzen (sie veralten nach 15 Min. wie echte)
    let demoGesetzt = false;
    const holen = async () => {
      if (document.visibilityState !== 'visible') return;
      // Netzfehler werfen in seltenen Fällen statt einen Fehler zu melden — dann gilt es als nicht geladen (E-19)
      let r = await standorteLaden().catch(() => ({ daten: [] as TeamStandort[], fehler: 'Standorte konnten nicht geladen werden.' }));
      // Demo-Firma: sind keine (mehr) da, einmal Beispiel-Standorte bei den heutigen Baustellen setzen
      if (!weg && !r.fehler && r.daten.length === 0 && istDemoFirma() && !demoGesetzt) {
        demoGesetzt = true;
        const d = await standortDemo();
        if (!d.fehler && d.anzahl > 0) r = await standorteLaden();
      }
      if (weg) return;
      // Fehler (offline …): letzten Stand behalten, der Status in den Karten fällt weg (bekannt = false)
      if (!r.fehler) { setStandorte(r.daten); setStandortGeladen(true); }
      setStandortFehler(r.fehler);
      setJetzt(Date.now());
    };
    void holen();
    const uhr = setInterval(() => void holen(), STANDORT_TAKT_MS);
    const sichtbar = () => { if (document.visibilityState === 'visible') void holen(); };
    document.addEventListener('visibilitychange', sichtbar);
    return () => { weg = true; clearInterval(uhr); document.removeEventListener('visibilitychange', sichtbar); };
  }, [mitStandort]);
  const namenMap = useMemo(() => new Map(daten?.teamNamen ?? []), [daten]);
  const liveTeams = useMemo(() => (mitStandort ? sichtbareStandorte(standorte, jetzt, (id) => namenMap.get(id) ?? null) : []), [mitStandort, standorte, jetzt, namenMap]);
  const teamPunkte: TeamPunkt[] = useMemo(() => liveTeams
    .filter((s) => !s.pausiert && s.lat !== null && s.lon !== null && !veraltet(s.zeit, jetzt))
    .map((s) => ({ id: s.team_id, team: s.team, lat: s.lat!, lon: s.lon!, text: vorText(s.zeit, jetzt), alt: jetzt - new Date(s.zeit).getTime() > STANDORT_ALT_MS })), [liveTeams, jetzt]);

  const sichtbar = useMemo(() => (daten ? daten.punkte.mitOrt.filter((p) => punktPasst(p, suche)) : []), [daten, suche]);
  const ohneOrt = useMemo(() => (daten ? daten.punkte.ohneOrt.filter((p) => punktPasst(p, suche)) : []), [daten, suche]);
  const d = ausIso(tag);
  const fei = feiertag(tag);
  const anzahl = (daten?.punkte.mitOrt.length ?? 0) + (daten?.punkte.ohneOrt.length ?? 0);
  const leer = !laedt && daten && anzahl === 0;
  const heute = iso(new Date());
  const wege = useMemo(() => wegeAm(sichtbar), [sichtbar]);
  const gewaehlt = auswahl ? [...(daten?.punkte.mitOrt ?? []), ...(daten?.punkte.ohneOrt ?? [])].find((p) => p.baustelle.id === auswahl) ?? null : null;

  const karten = useMemo(() => teamKarten(sichtbar), [sichtbar]);
  const standortJe = useMemo(() => new Map(standorte.map((s) => [s.team_id, s])), [standorte]);
  const firmaBeginn = arbeitstag().beginn;
  const teamAnzahl = new Set([...(daten?.punkte.mitOrt ?? []), ...(daten?.punkte.ohneOrt ?? [])].flatMap((p) => p.teams.map((t) => t.teamId))).size;

  return (
    <Shell zurueck breit>
      <div className="space-y-4">
        <header>
          <p className="lbl mb-0.5">Planung &amp; Daten</p>
          <h1 className="font-display text-2xl font-semibold">Karte</h1>
          <p className="mt-1 text-sm text-ink3">Wo die Teams an einem Tag sind — je Team eine Karte, auf der Landkarte ein Punkt je Baustelle.{mitStandort ? ' Mit Live-Standort der Teamgeräte (Arbeitszeit).' : ''}</p>
        </header>
        {fehler && <p className="rounded-[12px] border border-accent/40 bg-accent-soft px-4 py-3 text-sm text-accent-deep">{fehler}</p>}

        {/* Konzept C (T-23, 04.12.2026): eine Fläche — links die Teamkarten (420 px), rechts die Landkarte; am Handy Karte oben */}
        <div className="flex flex-col overflow-hidden rounded-[14px] bg-ground leading-[normal] shadow-[0_30px_60px_-30px_rgb(17_17_19/0.35)] lg:h-[calc(100vh-200px)] lg:min-h-[560px] lg:flex-row">
          <section className="order-2 flex min-h-0 flex-col bg-white lg:order-1 lg:w-[420px] lg:shrink-0 lg:border-r lg:border-line" aria-label="Teams">
            <div className="px-[18px] pt-[18px] pb-[10px]">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-[17px] font-bold leading-[normal] tracking-normal">{tag === heute ? 'Heute auf der Karte' : 'Auf der Karte'}</h2>
                  <p className="mt-0.5 text-[12.5px] text-ink3">
                    {TAGE_KURZ[d.getDay()]} {kurz(d)}{fei ? ` · Feiertag: ${fei}` : ''}{daten ? ` · ${teamAnzahl === 1 ? '1 Team' : `${teamAnzahl} Teams`} auf ${anzahl === 1 ? '1 Baustelle' : `${anzahl} Baustellen`}` : ''}
                  </p>
                </div>
                <span className="flex shrink-0 items-center gap-0.5">
                  {tag !== heute && <button type="button" onClick={() => setTag(heute)} className="mr-1 rounded-full px-2.5 py-1 text-[12px] font-semibold text-ink2 hover:bg-surface-2">Heute</button>}
                  <button type="button" aria-label="Tag zurück" onClick={() => setTag(iso(addTage(d, -1)))} className="grid h-8 w-8 place-items-center rounded-full text-ink2 hover:bg-surface-2"><ChevronLeft size={17} /></button>
                  <button type="button" aria-label="Tag vor" onClick={() => setTag(iso(addTage(d, 1)))} className="grid h-8 w-8 place-items-center rounded-full text-ink2 hover:bg-surface-2"><ChevronRight size={17} /></button>
                </span>
              </div>
              <label className="mt-3 flex h-[38px] items-center gap-2 rounded-[10px] bg-surface-2 px-3">
                <Search size={14} className="shrink-0 text-ink3" aria-hidden="true" />
                <input value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Team, Chefmonteur, Baustelle …" aria-label="Suchen" className="w-full bg-transparent text-[13px] text-ink outline-none placeholder:text-ink3" />
              </label>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto pb-2">
              {standortFehler && mitStandort && <p className="mx-[14px] my-1.5 text-[12px] text-amber-deep">{standortFehler}</p>}
              {laedt && !daten && <p className="px-4 py-6 text-center text-sm text-ink3">Lädt …</p>}
              {leer && (
                <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
                  <span className="grid h-10 w-10 place-items-center rounded-full bg-surface-2 text-ink3"><CalendarX2 size={18} aria-hidden="true" /></span>
                  <p className="text-sm text-ink2">Für diesen Tag sind keine Einsätze geplant.</p>
                  <Link to={`/planung?woche=${tag}&tag=${tag}`} className="btn-ghost py-1.5 text-sm">Planung öffnen</Link>
                </div>
              )}
              {karten.map((k) => (
                <TeamKarteZeile key={k.key} k={k} an={auswahl === k.punkt.baustelle.id} firmaBeginn={firmaBeginn}
                  status={liveStatus(mitStandort, standortJe.get(k.team.teamId), jetzt, standortGeladen && !standortFehler)}
                  onWahl={() => setAuswahl(auswahl === k.punkt.baustelle.id ? null : k.punkt.baustelle.id)} />
              ))}
              {ohneOrt.length > 0 && (
                <div className="mx-[14px] my-1.5 space-y-1.5 rounded-[14px] border border-dashed border-amber/50 bg-amber-soft/40 p-3">
                  <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-deep"><MapPinOff size={13} aria-hidden="true" /> Ohne geprüften Ort · {ohneOrt.length} — nicht auf der Karte</p>
                  {ohneOrt.map((p) => (
                    <p key={p.baustelle.id} className="truncate text-xs text-ink2"><span className="font-semibold">{p.teams.map((t) => t.team).join(', ')}</span> · {p.baustelle.bezeichnung || p.baustelle.konto_nr}</p>
                  ))}
                  <Link to="/verwaltung#baustellen" className="inline-block pt-0.5 text-xs font-semibold text-steel hover:underline">Orte prüfen →</Link>
                </div>
              )}
            </div>
            {daten?.werkhof && <p className="flex items-center gap-1.5 border-t border-line px-[18px] py-2.5 text-[11px] text-ink3"><span className="inline-block h-2.5 w-2.5 rounded-[3px] bg-ink" aria-hidden="true" /> Werkhof{daten.werkhof.adresse ? ` · ${daten.werkhof.adresse}` : ''}</p>}
          </section>

          {/* Karte — am Handy oben */}
          <section className="relative order-1 h-[55vh] min-h-[360px] overflow-hidden lg:order-2 lg:h-auto lg:min-h-0 lg:flex-1">
            <Suspense fallback={<p className="p-6 text-sm text-ink3">Karte lädt …</p>}>
              <Landkarte punkte={sichtbar} werkhof={daten?.werkhof ?? null} wartet={!daten && laedt} auswahl={auswahl} onAuswahl={(id) => setAuswahl(id)} luftbild={luftbild}
                blase={gewaehlt && <TeamBlase punkt={gewaehlt} tag={tag} />} onSchliessen={() => setAuswahl(null)} teams={teamPunkte} />
            </Suspense>
            {/* Teams auf mehreren Baustellen: der Tag in einer Zeile (21.11.2026) — die Linie auf der Karte zeigt den Weg */}
            {wege.length > 0 && (
              <div className="pointer-events-none absolute bottom-3 left-3 right-14 z-[500] space-y-0.5 rounded-[14px] bg-white/95 px-3.5 py-2 text-[12.5px] leading-snug text-ink2 shadow-[0_6px_16px_-8px_rgb(17_17_19/0.35)]">
                {wege.slice(0, 3).map((w) => (
                  <p key={w.teamId} className="truncate">
                    <b className="font-semibold text-ink">{w.team}:</b>{' '}
                    {w.halte.map((h, i) => (
                      <span key={h.punkt.baustelle.id}>{i > 0 && ' → '}{h.beginn_min !== null && <b className="font-semibold tabular-nums text-accent-deep">{uhrzeit(h.beginn_min)} </b>}{h.punkt.baustelle.bezeichnung || h.punkt.baustelle.konto_nr}{i === 0 && h.treffpunkt === 'werkhof' && ' (ab Werkhof)'}</span>
                    ))}
                  </p>
                ))}
                {wege.length > 3 && <p className="text-[11.5px] text-ink3">und {wege.length - 3} weitere Teams auf mehreren Baustellen</p>}
              </div>
            )}
            <div className="absolute right-3 top-3 z-[500] flex schiene schiene-weiss shadow-[0_2px_8px_-2px_rgb(17_17_19/0.25)]" role="group" aria-label="Kartenart">
              {([false, true] as const).map((lb) => (
                <button key={String(lb)} type="button" aria-pressed={luftbild === lb} onClick={() => setLuftbild(lb)}
                  className={'rounded-full px-3 py-1 text-xs font-semibold transition ' + (luftbild === lb ? 'schiene-an' : '')}>
                  {lb ? 'Luftbild' : 'Karte'}
                </button>
              ))}
            </div>
          </section>
        </div>
      </div>
    </Shell>
  );
}

/**
 * Teamkarte (T-23, Konzept C «Teamkarten mit Live-Status», Amir 04.12.2026 — die Spalte «6:30 / –» gefiel nicht):
 * farbiges Kürzel (Farbe wie der Kreis auf der Karte), «Team 2 · Chefmonteur Luan · 3 Leute», darunter leise Baustelle
 * und Konto-Nr., unten Live-Status (nur mit `funk_standort`) und Beginn — eigener Beginn des Einsatzes, sonst der der
 * Firma. Gewählt: roter Strich links und Rahmen. Klick wählt die Baustelle (Karte fliegt hin, Blase öffnet).
 */
function TeamKarteZeile({ k, an, status, firmaBeginn, onWahl }: { k: TeamKarte; an: boolean; status: LiveStatus | null; firmaBeginn: number; onWahl: () => void }) {
  const t = k.team;
  const b = k.punkt.baustelle;
  return (
    <button type="button" onClick={onWahl} aria-pressed={an}
      className={'mx-[14px] my-1.5 flex w-[calc(100%-28px)] gap-3 rounded-[14px] border bg-white p-3 text-left transition-colors '
        + (an ? 'border-[#f3c6bf] shadow-[inset_3px_0_0_var(--color-accent)]' : 'border-line hover:border-line-strong')}>
      <span className="relative grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[10px] text-[12px] font-bold text-white" style={{ background: teamTon(t.team) }} aria-hidden="true">
        {teamKurz(t.team)}
        {status && status.art !== 'aus' && <b className={'absolute -right-[3px] -bottom-[3px] h-[11px] w-[11px] rounded-full border-2 border-white ' + (status.art === 'live' ? 'bg-good' : 'bg-amber')} />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <b className="shrink-0 text-[14px] font-bold text-ink">{t.team}</b>
          <span className="truncate text-[12.5px] text-ink3">· {t.chef ? `Chefmonteur ${t.chef} · ` : ''}{t.leute === 1 ? '1 Person' : `${t.leute} Leute`}</span>
        </span>
        <span className="mt-1 block truncate text-[12.5px] text-ink2">
          {t.stopps && t.stopps > 1 && t.reihe && <span className="mr-1.5 inline-grid h-4 min-w-4 place-items-center rounded-[5px] bg-accent px-1 align-[1px] text-[10px] font-bold text-white">{t.reihe}</span>}
          {b.bezeichnung || adresseText(b) || 'Baustelle'} <span className="knr !text-[12px] !font-normal">{b.konto_nr}</span>
        </span>
        <span className="mt-2 flex items-center gap-1.5 text-[11.5px] text-ink3">
          {status && (
            <>
              {status.art === 'live' ? <span className="tk-live">{status.text}</span>
                : status.art === 'pause' ? <span className="font-semibold text-amber-deep">{status.text}</span>
                  : <span>{status.text}</span>}
              <span aria-hidden="true">·</span>
            </>
          )}
          <span className="tabular-nums">{beginnText(t.beginn_min, firmaBeginn)}</span>
        </span>
      </span>
    </button>
  );
}

/**
 * Blase über der gewählten Baustelle (25.10.2026, Amir: «auf der Karte sehen, wer im Team ist — einfach Details zum
 * Team»): je Team Chefmonteur, «x von y», Beginn, Treffpunkt, Hinweis und die Leute mit Namen — da, eingeteilt, fehlt,
 * abwesend, in einem anderen Team. Sitzt als Popup direkt über dem Punkt (Landkarte), × oder Klick daneben schliesst.
 */
function TeamBlase({ punkt, tag }: { punkt: KartenPunkt; tag: string }) {
  const markeVon = (p: KartenPerson) =>
    p.art === 'dazu' ? { text: 'eingeteilt', klasse: 'bg-good-soft text-good-deep' }
      : p.art === 'fehlt' ? { text: 'fehlt gemeldet', klasse: 'bg-amber-soft text-amber-deep' }
        : p.art === 'abwesend' ? { text: p.info ?? 'abwesend', klasse: 'bg-surface-2 text-ink3' }
          : p.art === 'weg' ? { text: `→ ${p.info ?? 'anderes Team'}`, klasse: 'bg-surface-2 text-ink3' }
            : null;
  return (
    <div className="max-h-[min(340px,42vh)] w-[290px] max-w-[calc(100vw-80px)] overflow-y-auto text-left">
      <p className="pr-6 text-[12px] leading-snug text-ink3"><span className="font-mono">{punkt.baustelle.konto_nr}</span> · {punkt.baustelle.bezeichnung || 'Baustelle'}</p>
      <div className="mt-1 divide-y divide-line">
        {punkt.teams.map((t) => {
          const da = (t.personen ?? []).filter((p) => p.art === 'da' || p.art === 'dazu').length;
          return (
            <section key={t.teamId} className="space-y-2 py-2.5 first:pt-1.5 last:pb-0.5">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-[15px] font-semibold text-ink">{t.team}{t.chef && <span className="text-[13px] font-normal text-ink3"> · {t.chef}</span>}</p>
                <span className={'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ' + 'bg-surface-2 text-ink2'}>
                  <Users size={11} aria-hidden="true" />{da}
                </span>
              </div>
              {(t.beginn_min !== null || t.treffpunkt) && (
                <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-[12px] text-ink2">
                  {t.beginn_min !== null && <span className="inline-flex items-center gap-1"><Clock size={12} className="text-ink3" aria-hidden="true" />ab <b className="font-semibold text-ink">{uhrzeit(t.beginn_min)}</b></span>}
                  {t.treffpunkt && <span className="inline-flex items-center gap-1"><Flag size={12} className="text-ink3" aria-hidden="true" />{t.treffpunkt === 'werkhof' ? 'Werkhof' : 'Baustelle'}</span>}
                </p>
              )}
              {t.hinweis && <p className="flex items-start gap-1.5 rounded-[8px] bg-steel-soft px-2 py-1 text-[12px] text-ink"><MessageSquareText size={12} className="mt-0.5 shrink-0 text-steel" aria-hidden="true" />{t.hinweis}</p>}
              {(t.personen ?? []).length > 0 ? (
                <ul className="space-y-1">
                  {(t.personen ?? []).map((p) => {
                    const m = markeVon(p);
                    const weg = p.art === 'abwesend' || p.art === 'weg' || p.art === 'fehlt';
                    return (
                      <li key={p.id + p.art} className="flex items-center gap-2">
                        <Avatar name={p.name} />
                        <span className={'min-w-0 flex-1 truncate text-[13.5px] ' + (weg ? 'text-ink3' : 'text-ink')}>{p.name}</span>
                        {m && <span className={'shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold ' + m.klasse}>{m.text}</span>}
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="text-[12px] text-ink3">Niemand eingeteilt.</p>}
            </section>
          );
        })}
      </div>
      {/* Planung mit diesem Tag, den Teams und dem Einsatz markiert — wie der Sprung in die Wochenübersicht */}
      <Link to={`/planung?woche=${iso(montag(ausIso(tag)))}&tag=${tag}&team=${punkt.teams.map((t) => t.teamId).join(',')}&baustelle=${punkt.baustelle.id}`} className="mt-2 inline-block text-[12px] font-semibold text-steel hover:underline">In der Planung öffnen →</Link>
    </div>
  );
}
