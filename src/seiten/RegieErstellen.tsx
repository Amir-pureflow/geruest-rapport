/**
 * Regierapport erstellen — auch ohne Regie-Meldung (T-31, Amir 05.12.2026: «Haben die Monteure vergessen, Regie zu
 * melden, soll der Bauführer trotzdem einen Regierapport für eine Baustelle und einen Tag erstellen können — einfach.»)
 *
 * Aufruf: /regie/erstellen (Liste der Regierapporte) oder /regie/erstellen?baustelle=<id>&tag=<iso> (Wochenübersicht).
 * 1. Baustelle + Tag wählen.
 * 2. Gibt es Meldungen an dem Tag auf der Baustelle: «Team N war dort, X Leute, Y h — daraus vorrechnen?» → Leute und
 *    Stunden übernehmen, ganz oder nur einen Teil (je Person anpassbar). Der Rapport ist mit der Meldung verbunden; gibt
 *    es schon einen, führt der Knopf dorthin statt einen zweiten anzulegen.
 *    Keine Meldung: Leute aus den Mitarbeitenden (Funktion → Ansatz) und Stunden selbst eintragen («vom Büro erfasst»).
 * 3. Beschrieb und Fotos, Vorrechnung wie immer (SGUV), «Als Entwurf speichern» → der normale Entwurf (Kundenlink,
 *    Unterschrift, PDF wie bisher).
 * Lohn: nichts. Die Stunden gehen nur in die Verrechnung — es entstehen keine Zeiteinträge.
 * Nur Regie-Modus (Route in main.tsx) und nur Büro (Datenbank: 0041/0048 + `regierapport_ohne_meldung`, 0071).
 */
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ImagePlus, Minus, Plus, Search, Users, X } from 'lucide-react';
import { Shell } from '../ui/Shell';
import { DatumWahl } from '../ui/DatumWahl';
import { PersonWahl } from '../ui/PersonWahl';
import { Segment } from '../ui/Segment';
import { supabase } from '../lib/supabase';
import { alle } from '../lib/abfrage';
import { addTage, ausIso, iso, lang, stunden } from '../lib/datum';
import { formatChf, rund5, tarifHinweis } from '../lib/tarif';
import { fotoVerkleinern } from '../lib/foto';
import { baustellenSuchen } from '../lib/suche';
import { regierapportAnlegen, summe } from '../lib/regie';
import {
  NEU_MIN, SCHRITT_MIN, TAGE_ZURUECK, anteilText, meldungKurz, minutenBegrenzen, personenAusMeldung, positionenAusPersonen,
  doppeltePruefen, rapportOhneMeldungAnlegen, regieFehlerText, stundenAendern, stundenLesen, summeMin, tagErlaubt, tarifText, type MeldungFuerRegie, type PersonZeile, type RapportAmTag,
} from '../lib/regie_erstellen';

interface Baustelle { id: string; konto_nr: string; bezeichnung: string | null; status: string | null; plz: string | null }
interface Person { id: string; name: string; funktion: string }
interface PlanTeam { id: string; bezeichnung: string; leute: Person[] }
type Vorhanden = RapportAmTag;

const STAND: Record<string, string> = { entwurf: 'Entwurf', versendet: 'beim Kunden', rueckfrage: 'Rückfrage', frist_abgelaufen: 'Frist abgelaufen', bestaetigt: 'bestätigt' };
const MELDUNG_SPALTEN = 'id,datum,normalfall,team:team_id(id,bezeichnung),zeiteintrag(normal_min,ueber_min,mitarbeiter:mitarbeiter_id(id,name,funktion)),regierapport(id,nummer,status)';

function Schritt({ nr, titel, children, rechts }: { nr: number; titel: string; children: ReactNode; rechts?: ReactNode }) {
  return (
    <section className="card space-y-3">
      <div className="flex items-center justify-between gap-3">
        <p className="flex items-center gap-2 text-[13px] font-semibold text-ink">
          <span className="grid h-5 w-5 place-items-center rounded-full bg-ink text-[11px] font-bold text-white">{nr}</span>
          {titel}
        </p>
        {rechts}
      </div>
      {children}
    </section>
  );
}

export function RegieErstellen() {
  const navigiere = useNavigate();
  const [params, setParams] = useSearchParams();
  const heuteIso = iso(new Date());
  const tarifWarnung = useMemo(() => tarifHinweis(heuteIso), [heuteIso]);
  const fruehestens = iso(addTage(ausIso(heuteIso), -TAGE_ZURUECK));

  const [baustellen, setBaustellen] = useState<Baustelle[]>([]);
  const [suche, setSuche] = useState('');
  const baustelleId = params.get('baustelle') ?? '';
  const tagParam = params.get('tag') ?? '';
  const tag = tagErlaubt(tagParam, heuteIso) ? tagParam : heuteIso;
  const gewaehlt = baustellen.find((b) => b.id === baustelleId) ?? null;

  const [meldungen, setMeldungen] = useState<MeldungFuerRegie[] | null>(null);
  const [schonOhneMeldung, setSchonOhneMeldung] = useState<Vorhanden[]>([]);
  const [planTeams, setPlanTeams] = useState<PlanTeam[]>([]);
  const [mitarbeiter, setMitarbeiter] = useState<Person[]>([]);
  const [ladeFehler, setLadeFehler] = useState('');

  /** null = noch nichts gewählt; sonst aus welcher Meldung bzw. «selbst» */
  const [quelle, setQuelle] = useState<{ art: 'meldung'; meldung: MeldungFuerRegie } | { art: 'selbst' } | null>(null);
  const [umfang, setUmfang] = useState<'alles' | 'ueber'>('alles');
  const [zeilen, setZeilen] = useState<PersonZeile[]>([]);
  const [neuPerson, setNeuPerson] = useState('');
  const [beschrieb, setBeschrieb] = useState('');
  const [fotos, setFotos] = useState<File[]>([]);
  const [auftragId, setAuftragId] = useState<string | null>(null);
  const [speichert, setSpeichert] = useState(false);
  const [fehler, setFehler] = useState('');
  /** Fall 2 trotz bestehender Rapporte am selben Tag: bewusst bestätigt (keine doppelte Verrechnung aus Versehen) */
  const [doppeltOk, setDoppeltOk] = useState(false);
  const [tippen, setTippen] = useState<{ schluessel: string; text: string } | null>(null);
  /** Kennung vom Gerät: ein zweiter Klick oder ein Wiederholen nach Funkloch ergibt denselben Rapport (Regel #5) */
  const rapportId = useRef<string>(crypto.randomUUID());

  const setzen = (b: string, t: string) => {
    const p: Record<string, string> = {};
    if (b) p.baustelle = b;
    if (t && t !== heuteIso) p.tag = t;
    setParams(p, { replace: true });
  };

  // Baustellen (alle, auch fertige — vergessene Regie fällt oft erst später auf) und Mitarbeitende, seitenweise
  useEffect(() => {
    if (!supabase) return;
    const c = supabase;
    void Promise.all([
      alle<Baustelle>((von, bis) => c.from('baustelle').select('id,konto_nr,bezeichnung,status,plz').order('bezeichnung').order('id').range(von, bis)),
      alle<Person & { aktiv: boolean }>((von, bis) => c.from('mitarbeiter').select('id,name,funktion,aktiv').eq('aktiv', true).order('name').order('id').range(von, bis)),
    ]).then(([b, m]) => {
      setBaustellen(b);
      setMitarbeiter(m.map(({ id, name, funktion }) => ({ id, name, funktion })));
    }, (e: unknown) => setLadeFehler(regieFehlerText(e instanceof Error ? e.message : String(e))));
  }, []);

  // Baustelle + Tag gewählt → Meldungen, schon vorhandene Rapporte ohne Meldung, eingeplante Teams, offener Auftrag
  useEffect(() => {
    setQuelle(null);
    setZeilen([]);
    setFehler('');
    setDoppeltOk(false);
    setMeldungen(null);
    setSchonOhneMeldung([]);
    setPlanTeams([]);
    setAuftragId(null);
    rapportId.current = crypto.randomUUID();
    if (!supabase || !baustelleId) return;
    const c = supabase;
    let weg = false;
    void (async () => {
      const [m, ohne, plan, auftrag] = await Promise.all([
        c.from('tagesmeldung').select(MELDUNG_SPALTEN).eq('baustelle_id', baustelleId).eq('datum', tag).order('id'),
        // 0071: Rapporte ohne Meldung am selben Tag — damit niemand denselben Tag zweimal erfasst (ohne 0071: leer)
        c.from('regierapport').select('id,nummer,status,positionen:regie_position(bezeichnung)').eq('baustelle_id', baustelleId).eq('arbeitstag', tag).is('tagesmeldung_id', null),
        c.from('jahresplan').select('team:team_id(id,bezeichnung,team_mitglied(mitarbeiter:mitarbeiter_id(id,name,funktion,aktiv)))').eq('baustelle_id', baustelleId).lte('von', tag).gte('bis', tag),
        c.from('zusatzauftrag_stand').select('id').eq('baustelle_id', baustelleId).in('stand', ['bestellt', 'gemeldet']).order('bestellt_am').limit(1),
      ]);
      if (weg) return;
      if (m.error) { setLadeFehler(regieFehlerText(m.error.message)); setMeldungen([]); return; }
      setLadeFehler('');
      const liste = (m.data ?? []) as unknown as MeldungFuerRegie[];
      setMeldungen(liste);
      setSchonOhneMeldung(ohne.error ? [] : ((ohne.data ?? []) as Vorhanden[]));
      type PlanZeile = { team: { id: string; bezeichnung: string; team_mitglied: { mitarbeiter: (Person & { aktiv: boolean }) | null }[] } | null };
      const teams = new Map<string, PlanTeam>();
      for (const p of (plan.data ?? []) as unknown as PlanZeile[]) {
        if (!p.team || teams.has(p.team.id)) continue;
        teams.set(p.team.id, { id: p.team.id, bezeichnung: p.team.bezeichnung, leute: p.team.team_mitglied.map((x) => x.mitarbeiter).filter((x): x is Person & { aktiv: boolean } => !!x && x.aktiv).map(({ id, name, funktion }) => ({ id, name, funktion })) });
      }
      setPlanTeams([...teams.values()]);
      setAuftragId(auftrag.data && auftrag.data.length > 0 ? (auftrag.data[0] as { id: string }).id : null);
      // Keine Meldung: gleich selbst eintragen — es gibt nichts zu wählen
      if (liste.length === 0) setQuelle({ art: 'selbst' });
    })();
    return () => { weg = true; };
  }, [baustelleId, tag]);

  function ausMeldung(m: MeldungFuerRegie, u: 'alles' | 'ueber') {
    setQuelle({ art: 'meldung', meldung: m });
    setUmfang(u);
    setZeilen(personenAusMeldung(m, u));
    setFehler('');
  }

  function personDazu(id: string) {
    const p = mitarbeiter.find((x) => x.id === id);
    setNeuPerson('');
    if (!p || zeilen.some((z) => z.schluessel === p.id)) return;
    setZeilen((z) => [...z, { schluessel: p.id, name: p.name, funktion: p.funktion, min: NEU_MIN }]);
  }
  function teamDazu(t: PlanTeam) {
    setZeilen((z) => [...z, ...t.leute.filter((p) => !z.some((x) => x.schluessel === p.id)).map((p) => ({ schluessel: p.id, name: p.name, funktion: p.funktion, min: NEU_MIN }))]);
  }
  const aendern = (schluessel: string, f: (z: PersonZeile) => PersonZeile) => setZeilen((alle) => alle.map((z) => (z.schluessel === schluessel ? f(z) : z)));

  function getippt(z: PersonZeile, text: string) {
    setTippen(null);
    const min = stundenLesen(text);
    if (min === null) return;
    aendern(z.schluessel, (x) => ({ ...x, min: minutenBegrenzen(min, x.gemeldet_min) }));
  }

  function fotosWaehlen(e: ChangeEvent<HTMLInputElement>) {
    const neu = Array.from(e.target.files ?? []);
    e.target.value = '';
    setFotos((f) => [...f, ...neu].slice(0, 6));
  }

  const positionen = useMemo(() => positionenAusPersonen(zeilen), [zeilen]);
  const total = summe(positionen);
  // Fall 2: gibt es an dem Tag schon Rapporte (aus einer Meldung oder vom Büro)? Dann warnen — kein Verbot
  const doppelt = useMemo(() => (quelle?.art === 'selbst' ? doppeltePruefen(zeilen, meldungen ?? [], schonOhneMeldung) : []), [quelle, zeilen, meldungen, schonOhneMeldung]);
  const leer = positionen.length === 0;

  async function speichern() {
    if (!supabase || !gewaehlt || !quelle || speichert) return;
    if (leer) { setFehler('Mindestens eine Person mit Stunden.'); return; }
    if (!tagErlaubt(tag, heuteIso)) { setFehler('Der Tag liegt in der Zukunft oder mehr als ein Jahr zurück.'); return; }
    if (doppelt.length > 0 && !doppeltOk) { setFehler('Bitte zuerst bestätigen, dass es nicht dieselbe Arbeit ist wie im bestehenden Rapport.'); return; }
    setSpeichert(true);
    setFehler('');
    const c = supabase;
    const text = beschrieb.trim() || null;
    const erg = quelle.art === 'meldung'
      ? await regierapportAnlegen(c, { meldungId: quelle.meldung.id, baustelleId: gewaehlt.id, zusatzauftragId: auftragId, positionen })
      : await rapportOhneMeldungAnlegen(c, { id: rapportId.current, baustelleId: gewaehlt.id, tag, positionen, beschrieb: text, zusatzauftragId: auftragId });
    if ('fehler' in erg) { setSpeichert(false); setFehler(regieFehlerText(erg.fehler)); return; }
    const id = erg.id;
    // Mit Meldung: Beschrieb danach (regierapport_anlegen kennt ihn nicht). Scheitert es, steht der Entwurf trotzdem.
    if (quelle.art === 'meldung' && text) await c.from('regierapport').update({ beschrieb: text, beschrieb_quelle: 'hand' }).eq('id', id).eq('status', 'entwurf');
    // Fotos wie «Bilder nachreichen» am Entwurf (Ordner des Rapports, 0042)
    const { data: u } = await c.auth.getUser();
    for (const datei of fotos) {
      try {
        const blob = await fotoVerkleinern(datei);
        const fid = crypto.randomUUID();
        const pfad = `fotos/rapport/${id}/${fid}.jpg`;
        const { error: e1 } = await c.storage.from('anhaenge').upload(pfad, blob, { upsert: false, contentType: 'image/jpeg' });
        if (e1 && !/already exists|409/i.test(e1.message)) break;
        await c.from('foto').insert({ id: fid, regierapport_id: id, pfad, erstellt_von: u.user?.id ?? null });
      } catch {
        /* ein Bild nicht lesbar — der Entwurf steht, Bilder lassen sich dort nachreichen */
      }
    }
    navigiere(`/regie/${id}`, { replace: true });
  }

  const treffer = useMemo(() => baustellenSuchen(baustellen, suche, 8), [suche, baustellen]);
  const verfuegbar = mitarbeiter.filter((p) => !zeilen.some((z) => z.schluessel === p.id));
  const schnellTage = [0, 1, 2].map((n) => iso(addTage(ausIso(heuteIso), -n)));

  return (
    <Shell zurueck krume="Regierapport erstellen">
      {tarifWarnung && (
        <p className={'mb-4 rounded-xl px-4 py-3 text-sm ' + (tarifWarnung.art === 'abgelaufen' ? 'bg-accent-soft text-accent-deep' : 'bg-amber-soft text-ink')} role="status">
          {tarifWarnung.text}
        </p>
      )}
      <div className="space-y-5">
        <header>
          <h1 className="text-[26px] font-semibold tracking-tight lg:text-[28px]">Regierapport erstellen</h1>
          <p className="mt-1 text-sm text-ink3">Für eine Baustelle und einen Tag — auch wenn das Team keine Regie gemeldet hat.</p>
        </header>
        {ladeFehler && <p className="rounded-[12px] border border-accent/40 bg-accent-soft px-4 py-3 text-sm text-accent-deep">Konnte nicht laden: {ladeFehler}</p>}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          <div className="min-w-0 space-y-5 lg:col-span-7">
            <Schritt nr={1} titel="Baustelle und Tag">
              {gewaehlt ? (
                <button type="button" onClick={() => { setSuche(''); setzen('', tag); }}
                  className="flex w-full items-center justify-between gap-3 rounded-[14px] border border-accent/40 bg-gradient-to-br from-white to-accent-soft px-3.5 py-3 text-left">
                  <span className="min-w-0">
                    <span className="block truncate font-display text-[15px] font-semibold">{gewaehlt.bezeichnung ?? 'Baustelle'}</span>
                    <span className="mt-0.5 flex items-center gap-2 text-xs text-ink3"><span className="knr">{gewaehlt.konto_nr}</span>{gewaehlt.status === 'abgeschlossen' ? 'abgeschlossen' : ''}</span>
                  </span>
                  <span className="shrink-0 text-xs font-semibold text-steel">ändern</span>
                </button>
              ) : (
                <div className="relative">
                  <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink3" aria-hidden="true" />
                  <input value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Strasse, Name oder Kontonummer …" className="field pl-10" aria-label="Baustelle suchen" autoFocus />
                  {treffer.length > 0 && (
                    <div className="absolute inset-x-0 top-full z-20 mt-1.5 overflow-hidden rounded-[14px] border border-line bg-white shadow-[0_16px_40px_-12px_rgb(17_17_19/0.25)]">
                      {treffer.map((b) => (
                        <button key={b.id} type="button" onClick={() => setzen(b.id, tag)} className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm hover:bg-ground">
                          <span className="knr">{b.konto_nr}</span>
                          <span className="truncate font-medium">{b.bezeichnung}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
              <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <DatumWahl wert={tag} aendern={(t) => t && setzen(baustelleId, t)} label="Tag der Arbeit" min={fruehestens} max={heuteIso} schnell={false} leerErlaubt={false} />
                <div className="flex gap-1.5">
                  {schnellTage.map((t, i) => (
                    <button key={t} type="button" onClick={() => setzen(baustelleId, t)} aria-pressed={tag === t}
                      className={'chip rounded-full px-3 py-1.5 text-xs font-semibold ' + (tag === t ? 'chip-on' : '')}>
                      {['Heute', 'Gestern', 'Vorgestern'][i]}
                    </button>
                  ))}
                </div>
              </div>
            </Schritt>

            {gewaehlt && meldungen === null && <div className="card text-sm text-ink3">Lädt Meldungen …</div>}

            {gewaehlt && meldungen !== null && (
              <Schritt nr={2} titel="Wer war dort?">
                {schonOhneMeldung.length > 0 && (
                  <p className="rounded-[12px] bg-amber-soft/70 px-3.5 py-2.5 text-sm text-ink">
                    {schonOhneMeldung.length === 1 ? 'Für diesen Tag gibt es schon einen Rapport vom Büro:' : `Für diesen Tag gibt es schon ${schonOhneMeldung.length} Rapporte vom Büro:`}{' '}
                    {schonOhneMeldung.map((r, i) => (
                      <span key={r.id}>{i > 0 && ', '}<Link to={`/regie/${r.id}`} className="font-semibold text-steel">{`${r.nummer ?? 'Regierapport'} · ${STAND[r.status] ?? r.status} ›`}</Link></span>
                    ))}
                  </p>
                )}

                {meldungen.length > 0 && (
                  <div className="space-y-2">
                    {meldungen.map((m) => {
                      const k = meldungKurz(m);
                      const rapport = m.regierapport[0];
                      const an = quelle?.art === 'meldung' && quelle.meldung.id === m.id;
                      return (
                        <div key={m.id} className={'rounded-[14px] border px-3.5 py-3 ' + (an ? 'border-steel bg-steel/5' : 'border-line bg-surface')}>
                          <p className="text-sm">
                            <span className="font-semibold">{`${k.team} war dort`}</span>
                            <span className="text-ink2">{` · ${k.leute} ${k.leute === 1 ? 'Person' : 'Leute'} · ${stunden(k.min)} h`}</span>
                            {k.ueber_min > 0 && <span className="text-amber-deep">{` · davon ${stunden(k.ueber_min)} h Überstunden`}</span>}
                          </p>
                          <p className="mt-0.5 break-words text-xs text-ink3">{m.zeiteintrag.map((e) => e.mitarbeiter?.name ?? '?').join(', ')}</p>
                          <div className="mt-2.5 flex flex-wrap items-center gap-2">
                            {rapport ? (
                              <Link to={`/regie/${rapport.id}`} className="btn-ghost border-steel text-steel">
                                {`Schon erstellt: ${rapport.nummer ?? 'Regierapport'} · ${STAND[rapport.status] ?? rapport.status} ›`}
                              </Link>
                            ) : an ? (
                              <span className="text-xs font-semibold text-steel">Übernommen — unten anpassen</span>
                            ) : (
                              <button type="button" className="btn-ghost border-accent text-accent-deep" onClick={() => ausMeldung(m, 'alles')}>Daraus vorrechnen</button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    {quelle?.art !== 'selbst' && (
                      <button type="button" className="text-xs font-semibold text-steel" onClick={() => { setQuelle({ art: 'selbst' }); setZeilen([]); }}>
                        Andere Leute — selbst eintragen ›
                      </button>
                    )}
                  </div>
                )}

                {meldungen.length === 0 && (
                  <p className="text-sm text-ink2">Keine Meldung an diesem Tag auf dieser Baustelle. Trag die Leute und Stunden selbst ein.</p>
                )}
              </Schritt>
            )}

            {gewaehlt && quelle && (
              <Schritt
                nr={3}
                titel={quelle.art === 'meldung' ? 'Stunden für den Kunden' : 'Leute und Stunden'}
                rechts={quelle.art === 'meldung' && meldungKurz(quelle.meldung).ueber_min > 0 ? (
                  <Segment label="Wie viel verrechnen" flach optionen={[{ wert: 'alles', text: 'Ganzer Tag' }, { wert: 'ueber', text: 'Nur Überstunden' }]} wert={umfang} aendern={(u) => ausMeldung(quelle.meldung, u)} />
                ) : undefined}
              >
                {quelle.art === 'selbst' && (
                  <div className="space-y-2">
                    {planTeams.filter((t) => t.leute.some((p) => !zeilen.some((z) => z.schluessel === p.id))).map((t) => (
                      <button key={t.id} type="button" onClick={() => teamDazu(t)} className="chip mr-2 inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold">
                        <Users size={13} aria-hidden="true" /> {`${t.bezeichnung} war eingeplant — ${t.leute.length} ${t.leute.length === 1 ? 'Person' : 'Leute'} dazu`}
                      </button>
                    ))}
                    <PersonWahl leute={verfuegbar} wert={neuPerson} aendern={personDazu} platzhalter="+ Person dazunehmen …" />
                  </div>
                )}

                {zeilen.length > 0 ? (
                  <div className="divide-y divide-line rounded-[12px] border border-line">
                    {zeilen.map((z) => (
                      <div key={z.schluessel} className={'flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3 py-2 ' + (z.min === 0 ? 'opacity-60' : '')}>
                        <span className="min-w-[10rem] flex-1">
                          <span className="block break-words text-sm font-medium">{z.name}</span>
                          <span className="block break-words text-[11px] text-ink3">
                            {z.gemeldet_min !== undefined ? `${tarifText(z.funktion)} · gemeldet ${stunden(z.gemeldet_min)} h` : tarifText(z.funktion)}
                          </span>
                        </span>
                        <span className="flex shrink-0 items-center gap-1.5">
                          <span className="inline-flex h-8 items-stretch overflow-hidden rounded-full border border-line bg-surface">
                            <button type="button" onClick={() => aendern(z.schluessel, (x) => stundenAendern(x, -SCHRITT_MIN))} disabled={z.min === 0}
                              className="grid w-8 place-items-center text-ink3 hover:bg-surface-2 hover:text-ink disabled:opacity-40" aria-label={`${z.name}: eine Viertelstunde weniger`}><Minus size={13} /></button>
                            <span className="w-px bg-line" aria-hidden="true" />
                            {tippen?.schluessel === z.schluessel ? (
                              <input autoFocus inputMode="decimal" value={tippen.text} aria-label={`${z.name}: Stunden`}
                                onChange={(e) => setTippen({ schluessel: z.schluessel, text: e.target.value })}
                                onBlur={() => getippt(z, tippen.text)}
                                onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setTippen(null); }}
                                className="w-16 bg-white text-center font-mono text-sm tabular-nums outline-none" />
                            ) : (
                              <button type="button" onClick={() => setTippen({ schluessel: z.schluessel, text: stunden(z.min) })} title="Stunden eintippen"
                                className="w-16 text-center font-mono text-sm tabular-nums hover:bg-surface-2">{stunden(z.min)} h</button>
                            )}
                            <span className="w-px bg-line" aria-hidden="true" />
                            <button type="button" onClick={() => aendern(z.schluessel, (x) => stundenAendern(x, SCHRITT_MIN))} disabled={z.min >= (z.gemeldet_min ?? 24 * 60)}
                              className="grid w-8 place-items-center text-ink3 hover:bg-surface-2 hover:text-ink disabled:opacity-40" aria-label={`${z.name}: eine Viertelstunde mehr`}><Plus size={13} /></button>
                          </span>
                          {quelle.art === 'selbst' && (
                            <button type="button" onClick={() => setZeilen((a) => a.filter((x) => x.schluessel !== z.schluessel))} aria-label={`${z.name} entfernen`}
                              className="grid h-8 w-8 place-items-center rounded-full text-ink3 hover:bg-surface-2 hover:text-ink"><X size={15} /></button>
                          )}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-ink3">Noch niemand — Person oder eingeplantes Team dazunehmen.</p>
                )}
                <p className="text-[11px] text-ink3">
                  {quelle.art === 'meldung'
                    ? `Verrechnet: ${anteilText(zeilen)}. Nur so viel, wie wirklich Regie war — höchstens, was das Team gemeldet hat. Der Lohn bleibt, wie gemeldet.`
                    : `Zusammen ${stunden(summeMin(zeilen))} h. Diese Stunden gehen nur an den Kunden, nicht in den Lohn. Der Rapport ist «vom Büro erfasst».`}
                </p>
              </Schritt>
            )}

            {gewaehlt && quelle && (
              <Schritt nr={4} titel="Was wurde gemacht?">
                <textarea value={beschrieb} onChange={(e) => setBeschrieb(e.target.value)} rows={3} maxLength={4000} className="field min-h-[5rem] text-sm"
                  placeholder="z. B. Gerüst an der Westfassade auf Wunsch der Bauleitung versetzt." aria-label="Beschrieb" />
                <div className="flex flex-wrap items-center gap-2">
                  <label className="btn-ghost cursor-pointer">
                    <ImagePlus size={15} aria-hidden="true" /> Fotos dazu
                    <input type="file" accept="image/*" multiple className="hidden" onChange={fotosWaehlen} />
                  </label>
                  {fotos.map((f, i) => (
                    <span key={i} className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-xs text-ink2">
                      {f.name.length > 22 ? f.name.slice(0, 20) + '…' : f.name}
                      <button type="button" aria-label={`${f.name} entfernen`} onClick={() => setFotos((a) => a.filter((_, j) => j !== i))} className="text-ink3 hover:text-ink"><X size={12} /></button>
                    </span>
                  ))}
                </div>
                <p className="text-[11px] text-ink3">Ein eigenes Dokument (z. B. aus SORBA) hängst du im Entwurf an.</p>
              </Schritt>
            )}
          </div>

          {gewaehlt && quelle && (
            <div className="min-w-0 space-y-3 lg:sticky lg:top-6 lg:col-span-5">
              <section className="card">
                <p className="lbl">So wird der Rapport · SGUV 2026/27</p>
                <p className="mb-2 text-xs text-ink3"><span data-kein-englisch>{gewaehlt.bezeichnung}</span>{` · ${lang(ausIso(tag))}`}{quelle.art === 'selbst' ? ' · vom Büro erfasst' : ` · ${meldungKurz(quelle.meldung).team}`}</p>
                {leer ? (
                  <p className="text-sm text-ink3">Noch keine Stunden.</p>
                ) : (
                  <div className="divide-y divide-line">
                    {positionen.map((p, i) => (
                      <div key={i} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                        <span className="min-w-0 break-words">{p.bezeichnung}</span>
                        <span className="font-mono tabular-nums">{formatChf(p.betrag_rappen)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {rund5(total) !== total && (
                  <div className="mt-2 flex items-center justify-between text-sm text-ink3">
                    <span>Rundung auf 5 Rappen</span>
                    <span className="font-mono tabular-nums">{formatChf(rund5(total) - total)}</span>
                  </div>
                )}
                <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
                  <span className="font-display font-semibold">Total</span>
                  <span className="font-mono text-lg font-semibold tabular-nums text-accent-deep">{formatChf(rund5(total))}</span>
                </div>
                <p className="mt-1 text-[11px] text-ink3">Lieferwagen, Etappenzuschlag und Materialmiete kommen im Entwurf dazu.</p>
              </section>
              {doppelt.length > 0 && (
                <section className="rounded-[14px] border border-amber/50 bg-amber-soft/70 px-3.5 py-3 text-sm" role="alert">
                  <p className="font-semibold text-amber-deep">Achtung: doppelt verrechnen?</p>
                  <p className="mt-1 text-ink2">{doppelt.length === 1 ? 'An diesem Tag gibt es auf dieser Baustelle schon einen Regierapport:' : `An diesem Tag gibt es auf dieser Baustelle schon ${doppelt.length} Regierapporte:`}</p>
                  <ul className="mt-1.5 space-y-1">
                    {doppelt.map((d) => (
                      <li key={d.id} className="break-words">
                        <Link to={`/regie/${d.id}`} className="font-semibold text-steel">{`${d.nummer ?? 'Regierapport'} · ${STAND[d.status] ?? d.status} ›`}</Link>
                        {d.gleiche.length > 0 && <span className="text-accent-deep">{` — schon drin: ${d.gleiche.join(', ')}`}</span>}
                      </li>
                    ))}
                  </ul>
                  <label className="mt-2.5 flex items-start gap-2 text-ink">
                    <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--color-accent)]" checked={doppeltOk} onChange={(e) => setDoppeltOk(e.target.checked)} />
                    <span>Das ist andere Arbeit — trotzdem einen weiteren Rapport erstellen.</span>
                  </label>
                </section>
              )}
              {fehler && <p className="rounded-[12px] border border-accent/40 bg-accent-soft px-4 py-3 text-sm text-accent-deep" role="alert">Nicht gespeichert: {fehler}</p>}
              <button type="button" className="cta" disabled={speichert || leer || (doppelt.length > 0 && !doppeltOk)} onClick={() => void speichern()}>
                {speichert ? 'Speichert …' : 'Als Entwurf speichern'}
              </button>
              <p className="text-center text-[11px] text-ink3">Danach wie jeder Regierapport: prüfen, an den Kunden senden, PDF.</p>
            </div>
          )}
        </div>
      </div>
    </Shell>
  );
}
