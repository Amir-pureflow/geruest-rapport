import { Fragment, lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Segment } from '../../ui/Segment';
import { Meldung } from '../../ui/Meldung';
import { Link } from 'react-router-dom';
import { MapPin, MessagesSquare, Navigation, Plus } from 'lucide-react';
import { funktion } from '../../lib/einstellungen';
import { supabase } from '../../lib/supabase';
import { gemerkt, merken } from '../../lib/merker';
import { alle } from '../../lib/abfrage';
import { ausIso, iso, kurz, lang } from '../../lib/datum';
import { baustellenSuchen } from '../../lib/suche';
import { hatKoordinaten, istApple, navigationsLink, suchText, type Treffer } from '../../lib/adresse';
import { AdressSuche } from '../../ui/AdressSuche';
import { Auswahl } from '../../ui/Auswahl';
import { LoeschLeiste, useLoeschFrage } from '../../ui/LoeschFrage';
import { baustelleEntfernen, baustellePruefen } from '../../lib/entfernen';
import { AdressenNachtragen } from './AdressenNachtragen';
import { PC, useBreite } from '../../lib/breite';
import { Daten } from '../../ui/Daten';
import { BautagebuchKnopf } from '../../ui/BautagebuchWahl';

// Karte mit verschiebbarem Punkt (Schritt 7) — nachgeladen, die Kartenbibliothek ist gross
const OrtWahl = lazy(() => import('../../ui/OrtWahl').then((m) => ({ default: m.OrtWahl })));

interface Baustelle {
  id: string; konto_nr: string; bezeichnung: string | null; plz: string | null; status: 'aktiv' | 'fertig_gemeldet' | 'abgeschlossen'; fertigstellung_am: string | null; kunde_id: string | null;
  /** Adresse und Lage (Strasse/Ort seit 0001, Koordinaten seit 0050) — ohne 0050 undefined */
  strasse?: string | null; ort?: string | null; lat?: number | null; lon?: number | null; lage_quelle?: 'suche' | 'von_hand' | null; lage_geprueft_am?: string | null;
}
interface Kunde { id: string; name: string }

const SPALTEN = 'id,konto_nr,bezeichnung,plz,status,fertigstellung_am,kunde_id,strasse,ort,lat,lon,lage_quelle,lage_geprueft_am';
/** Ohne Migration 0050 */
const SPALTEN_ALT = 'id,konto_nr,bezeichnung,plz,status,fertigstellung_am,kunde_id';

/**
 * Adresse der Baustelle (24.10.2026, Amir: Karte und Navigieren). «Adresse prüfen» sucht bei der Adresssuche des Bundes
 * (geo.admin.ch) mit Bezeichnung und PLZ; das Büro tippt den richtigen Treffer an — gespeichert werden Strasse, PLZ, Ort
 * und die Koordinaten. Nichts wird ungefragt übernommen: «Lorrainestrasse 18» ohne PLZ fand zuerst Herzogenbuchsee.
 * Darunter die Karte (25.10.2026, Schritt 7): Punkt ziehen oder tippen, wenn die Zufahrt nicht an der Adresse liegt —
 * gespeichert als «von Hand gesetzt», auch ganz ohne Adresse.
 */
function AdresseFeld({ b, speichern, naehe, sofortSuchen = false }: {
  b: Baustelle;
  speichern: (patch: Partial<Baustelle>) => Promise<string | null>;
  /** Gebiet der Firma (Mittelpunkt der geprüften Baustellen) — nähere Treffer zuerst */
  naehe: { lat: number; lon: number } | null;
  sofortSuchen?: boolean;
}) {
  const [offen, setOffen] = useState(sofortSuchen);
  const [meldung, setMeldung] = useState<{ text: string; ok: boolean } | null>(null);
  const apple = istApple(navigator.userAgent, navigator.maxTouchPoints);

  async function waehlen(t: Treffer) {
    const f = await speichern({ strasse: t.strasse, plz: t.plz, ort: t.ort, lat: t.lat, lon: t.lon, lage_quelle: 'suche', lage_geprueft_am: new Date().toISOString() });
    setMeldung(f ? { text: 'Nicht gespeichert: ' + f, ok: false } : { text: 'Adresse gespeichert ✓', ok: true });
    if (!f) setOffen(false);
  }
  async function entfernen() {
    // Die PLZ kam mit dem Treffer — sie geht mit, sonst bliebe die PLZ einer falschen Adresse stehen («7610» aus Soglio)
    const f = await speichern({ strasse: null, ort: null, plz: b.ort ? null : b.plz, lat: null, lon: null, lage_quelle: null, lage_geprueft_am: null });
    setMeldung(f ? { text: 'Nicht gespeichert: ' + f, ok: false } : { text: 'Adresse entfernt.', ok: true });
  }

  const geprueft = hatKoordinaten(b);
  return (
    <div className="space-y-2">
      <span className="lbl">Adresse</span>
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-mittel border border-line bg-white px-3 py-2.5">
        <span className="flex min-w-0 items-start gap-2">
          <MapPin size={16} className={'mt-0.5 shrink-0 ' + (geprueft ? 'text-good' : 'text-ink3')} aria-hidden="true" />
          <span className="min-w-0">
            {b.strasse || b.ort ? (
              <span className="block text-sm font-medium text-ink"><Daten>{[b.strasse, [b.plz, b.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ')}</Daten></span>
            ) : (
              <span className="block text-sm text-ink3">{geprueft ? 'Keine Adresse — nur der Punkt auf der Karte.' : 'Noch keine Adresse — «Adresse prüfen» sucht mit der Bezeichnung.'}</span>
            )}
            <span className={'block text-[11px] ' + (geprueft ? 'text-good-deep' : 'text-amber-deep')}>
              {geprueft
                ? `${b.lage_quelle === 'von_hand' ? 'Punkt von Hand gesetzt' : 'Ort geprüft'}${b.lage_geprueft_am ? ` am ${kurz(new Date(b.lage_geprueft_am))}` : ''} — «Navigieren» führt genau hierhin`
                : 'Ort nicht geprüft — «Navigieren» sucht nur nach dem Text'}
            </span>
          </span>
        </span>
        <span className="flex shrink-0 flex-wrap items-center gap-2">
          {(b.strasse || b.bezeichnung) && (
            <a href={navigationsLink(b, apple)} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs link">
              <Navigation size={13} aria-hidden="true" /> Navigieren testen
            </a>
          )}
          <button type="button" onClick={() => { setOffen(!offen); setMeldung(null); }} className="btn-ghost py-1.5 text-xs">
            {offen ? 'Schliessen' : geprueft ? 'Ändern' : 'Adresse prüfen'}
          </button>
        </span>
      </div>
      {offen && (
        <AdressSuche start={suchText(b)} plz={b.plz} naehe={naehe} onWaehlen={(t) => void waehlen(t)}
          fuss={(b.strasse || geprueft) && <button type="button" onClick={() => void entfernen()} className="font-semibold text-ink3 hover:text-accent-deep">Adresse entfernen</button>} />
      )}
      {meldung && <p className={'text-xs ' + (meldung.ok ? 'text-good-deep' : 'font-semibold text-accent-deep')}>{meldung.text}</p>}
      <Suspense fallback={<div className="h-64 rounded-mittel border border-line bg-white sm:h-72" />}>
        <OrtWahl lat={b.lat ?? null} lon={b.lon ?? null} naehe={naehe} vonHand={b.lage_quelle === 'von_hand'}
          onSpeichern={(o) => speichern({ lat: o.lat, lon: o.lon, lage_quelle: 'von_hand', lage_geprueft_am: new Date().toISOString() })} />
      </Suspense>
    </div>
  );
}

/**
 * Postleitzahl als eigenes Feld (13.10.2026, Amir: «dass man Postleitzahlen noch eingeben kann … separat»). Schweizer
 * PLZ = vier Ziffern; leer ist erlaubt. Ort und Strasse stehen weiter in der Bezeichnung («Zollikofen Waldstrasse 6»).
 */
function plzPruefen(roh: string): { plz: string | null } | { fehler: string } {
  const p = roh.trim();
  if (!p) return { plz: null };
  return /^\d{4}$/.test(p) ? { plz: p } : { fehler: 'Postleitzahl: vier Ziffern (z. B. 3052).' };
}

/** PLZ in der Detailansicht: speichert beim Verlassen des Feldes oder mit Enter, nur wenn sich etwas geändert hat. */
function PlzFeld({ wert, speichern }: { wert: string | null; speichern: (plz: string | null) => Promise<string | null> }) {
  const [text, setText] = useState(wert ?? '');
  const [hinweis, setHinweis] = useState('');
  useEffect(() => { setText(wert ?? ''); }, [wert]);
  async function fertig() {
    const p = plzPruefen(text);
    if ('fehler' in p) { setHinweis(p.fehler); return; }
    if (p.plz === (wert ?? null)) { setHinweis(''); return; }
    const f = await speichern(p.plz);
    setHinweis(f ? 'Nicht gespeichert: ' + f : 'Gespeichert ✓');
  }
  return (
    <div>
      <label className="lbl" htmlFor="bs-plz">Postleitzahl</label>
      <div className="flex items-center gap-2">
        <input id="bs-plz" value={text} onChange={(e) => { setText(e.target.value); setHinweis(''); }} onBlur={() => void fertig()}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          inputMode="numeric" maxLength={4} placeholder="PLZ" className="field w-24 font-mono" />
        {hinweis && <span className={'text-xs ' + (hinweis.startsWith('Gespeichert') ? 'text-good-deep' : 'font-semibold text-accent-deep')}>{hinweis}</span>}
      </div>
    </div>
  );
}

const STATUS: Record<Baustelle['status'], [string, string]> = {
  aktiv: ['aktiv', 'bg-good-soft text-good-deep'],
  fertig_gemeldet: ['fertig gemeldet', 'bg-steel-soft text-steel'],
  abgeschlossen: ['abgeschlossen', 'bg-ground text-ink3'],
};

export function Baustellen() {
  // Zwischenspeicher (15.11.2026)
  const [liste, setListe] = useState<Baustelle[]>(() => gemerkt<Baustelle[]>('verw|baustellen') ?? []);
  const [kunden, setKunden] = useState<Kunde[]>(() => gemerkt<Kunde[]>('verw|baustellen-kunden') ?? []);
  const [suche, setSuche] = useState('');
  const [filter, setFilter] = useState<'alle' | Baustelle['status']>('aktiv');
  const [offen, setOffen] = useState<string | null>(null);
  const [neuNr, setNeuNr] = useState('');
  const [neuBez, setNeuBez] = useState('');
  const [neuPlz, setNeuPlz] = useState('');
  const [fehler, setFehler] = useState('');
  const [ladeFehler, setLadeFehler] = useState('');
  const [legtAn, setLegtAn] = useState(false);
  const [hinweis, setHinweis] = useState('');
  /** Nur Baustellen ohne geprüften Ort — zum Nachtragen (die Gerüst GmbH hat 217 Konten ohne Adresse) */
  const [ohneOrt, setOhneOrt] = useState(false);
  /** Eben angelegt: Adresssuche gleich offen */
  const [neuAngelegt, setNeuAngelegt] = useState<string | null>(null);
  /** Am PC (T-30) eine Tabelle; aufgeklappt Adresse und Karte links, der Rest rechts — Handy und iPad wie bisher */
  const pc = useBreite(PC);

  // Seitenweise (13.10.2026): heute 217 aktive, über die Jahre mehr als 1000 Konten — sonst fehlten die neuesten still
  const laden = useCallback(async () => {
    if (!supabase) return;
    const c = supabase;
    try {
      const baustellen = (spalten: string) => alle<Baustelle>((von, bis) => c.from('baustelle').select(spalten).order('bezeichnung').order('id').range(von, bis));
      const [b, k] = await Promise.all([
        // Ohne Migration 0050 (Koordinaten) wie bisher
        baustellen(SPALTEN).catch((e: unknown) => (/lat|lage_quelle|column/i.test(e instanceof Error ? e.message : String(e)) ? baustellen(SPALTEN_ALT) : Promise.reject(e))),
        alle<Kunde>((von, bis) => c.from('kunde').select('id,name').order('name').order('id').range(von, bis)),
      ]);
      merken('verw|baustellen', b);
      merken('verw|baustellen-kunden', k);
      setListe(b);
      setKunden(k);
      setLadeFehler('');
    } catch (e) {
      setLadeFehler('Baustellen konnten nicht geladen werden: ' + (e instanceof Error ? e.message : String(e)));
    }
  }, []);
  useEffect(() => { void laden(); }, [laden]);

  /**
   * Löschen (13.10.2026, Amir: «wenn es doch nicht ging mit dem Auftrag»): nur ohne Belege, geplante Einsätze gehen mit
   * (src/lib/entfernen.ts). Mit Meldungen, Zusatzauftrag oder Rapport sagt die Rückfrage, warum es nicht geht.
   */
  const loeschFrage = useLoeschFrage<Baustelle>(
    (b) => baustellePruefen(b),
    (b, entscheid) => baustelleEntfernen(b.id, entscheid),
    (b) => {
      setOffen(null);
      setHinweis(`«${b.bezeichnung ?? b.konto_nr}» ist gelöscht.`);
      void laden();
    },
  );

  const sichtbar = useMemo(() => {
    const q = suche.trim();
    const imFilter = liste.filter((b) => (filter === 'alle' || b.status === filter) && (!ohneOrt || !hatKoordinaten(b)));
    return q ? baustellenSuchen(imFilter, q, 60) : imFilter.slice(0, 60);
  }, [liste, suche, filter, ohneOrt]);

  async function aendern(id: string, patch: Partial<Baustelle>): Promise<string | null> {
    if (!supabase) return 'Keine Datenverbindung.';
    const { error } = await supabase.from('baustelle').update(patch).eq('id', id);
    if (error) setFehler(error.message);
    void laden();
    return error ? error.message : null;
  }
  async function anlegen() {
    if (!supabase || legtAn) return;
    if (!/^\d{6}$/.test(neuNr.trim())) { setFehler('Kontonummer: sechs Ziffern.'); return; }
    if (!neuBez.trim()) { setFehler('Bezeichnung fehlt.'); return; }
    const p = plzPruefen(neuPlz);
    if ('fehler' in p) { setFehler(p.fehler); return; }
    // Doppelklick: sonst meldete der zweite Klick «gibt es schon» über eine eben angelegte Baustelle
    setLegtAn(true);
    const { data, error } = await supabase.from('baustelle').insert({ konto_nr: neuNr.trim(), bezeichnung: neuBez.trim(), plz: p.plz }).select('id').single();
    setLegtAn(false);
    if (error) { setFehler(error.message.includes('unique') ? 'Diese Kontonummer gibt es schon.' : error.message); return; }
    setFehler(''); setNeuNr(''); setNeuBez(''); setNeuPlz('');
    // Gleich aufklappen und die Adresse suchen — dann hat jede neue Baustelle von Anfang an einen geprüften Ort
    const id = (data as { id: string } | null)?.id ?? null;
    setNeuAngelegt(id);
    setOffen(id);
    setFilter('aktiv');
    setSuche('');
    setOhneOrt(false);
    void laden();
  }

  const zaehl = (s: Baustelle['status']) => liste.filter((b) => b.status === s).length;
  // Gebiet der Firma für die Adresssuche: Mittelpunkt der schon geprüften Baustellen (später: der Werkhof)
  const naehe = useMemo(() => {
    const mit = liste.filter((b): b is Baustelle & { lat: number; lon: number } => hatKoordinaten(b));
    if (mit.length === 0) return null;
    return { lat: mit.reduce((s, b) => s + b.lat, 0) / mit.length, lon: mit.reduce((s, b) => s + b.lon, 0) / mit.length };
  }, [liste]);

  // Ohne geprüften Ort (im gewählten Status) — für das gesammelte Nachtragen; ohne Migration 0050 (lat undefined) nicht
  const ohneOrtListe = useMemo(() => liste.filter((b) => b.lat !== undefined && !hatKoordinaten(b) && (filter === 'alle' || b.status === filter)), [liste, filter]);
  /** Aus dem Nachtragen: diese Baustelle unten aufklappen und hinscrollen (selbst suchen oder Punkt setzen) */
  function oeffnen(id: string) {
    const b = liste.find((x) => x.id === id);
    if (!b) return;
    setFilter('alle');
    setOhneOrt(false);
    setSuche(b.konto_nr);
    setOffen(id);
    setTimeout(() => document.getElementById('bs-' + id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  }

  /** Aufgeklappte Baustelle: Adresse mit Karte, PLZ, Kunde, Chat, Stand und Löschen. Am PC zweispaltig (T-30). */
  function detail(b: Baustelle) {
    const adresse = b.lat !== undefined && <AdresseFeld key={b.id} b={b} naehe={naehe} speichern={(patch) => aendern(b.id, patch)} sofortSuchen={neuAngelegt === b.id} />;
    const rest = (
      <>
        <PlzFeld wert={b.plz} speichern={(plz) => aendern(b.id, { plz })} />
        <div>
          <span className="lbl">Kunde / Bauleitung</span>
          <Auswahl label="Kunde / Bauleitung" wert={b.kunde_id ?? ''} aendern={(k) => void aendern(b.id, { kunde_id: k || null })} leer="Kein Kunde gefunden."
            optionen={[{ wert: '', text: 'Kein Kunde', trenner: true }, ...kunden.map((k) => ({ wert: k.id, text: k.name }))]} />
        </div>
        {/* Baustellen-Chat und Unterlagen (T-19, nur mit funk_chat) */}
        {funktion('chat') && (
          <Link to={`/chat/${b.id}?tab=unterlagen`} className="flex items-center gap-2 rounded-mittel bg-surface px-3 py-2 text-sm font-medium text-ink hover:bg-ground">
            <MessagesSquare size={16} className="text-ink3" aria-hidden="true" /> Chat und Unterlagen <span className="ml-auto text-ink3" aria-hidden="true">›</span>
          </Link>
        )}
        {/* Bautagebuch (T-69, nur mit funk_bautagebuch — der Knopf prüft es selbst) */}
        <BautagebuchKnopf baustelle={{ id: b.id, name: b.bezeichnung ?? `Konto ${b.konto_nr}` }} />
        <div className="flex flex-wrap gap-2">
          {b.status === 'aktiv' && (
            <button type="button" onClick={() => void aendern(b.id, { status: 'fertig_gemeldet', fertigstellung_am: iso(new Date()) })} className="cta w-auto px-4 py-2.5 text-sm">Fertigstellung melden</button>
          )}
          {b.status === 'fertig_gemeldet' && (
            <>
              <span className="self-center text-xs text-ink3">fertig gemeldet am {b.fertigstellung_am ? lang(ausIso(b.fertigstellung_am)) : '—'} — ab jetzt ist jeder Eingriff zusätzlich (AGB 4.1)</span>
              <button type="button" onClick={() => void aendern(b.id, { status: 'abgeschlossen' })} className="btn-ghost">abschliessen</button>
                      </>
                    )}
                    {b.status !== 'aktiv' && (
                      <button type="button" onClick={() => void aendern(b.id, { status: 'aktiv', fertigstellung_am: null })} className="btn-ghost">wieder aktiv</button>
                    )}
                    <button type="button" onClick={() => loeschFrage.fragen(b)} disabled={loeschFrage.frage?.ding.id === b.id}
                      className="ml-auto self-center text-xs font-semibold text-ink3 underline-offset-2 hover:text-accent-deep hover:underline disabled:opacity-50">
                      Baustelle löschen
                    </button>
                  </div>
                  {loeschFrage.frage?.ding.id === b.id && (
                    <LoeschLeiste frage={loeschFrage.frage} onAbbrechen={loeschFrage.abbrechen} onBestaetigen={loeschFrage.bestaetigen} art="fenster" />
                  )}
      </>
    );
    return pc ? (
      <div className="grid grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)] items-start gap-6 bg-surface-2 px-5 py-4">
        <div><Daten>{adresse || <p className="text-sm text-ink3">Ohne Migration 0050 keine Adresse.</p>}</Daten></div>
        <div className="space-y-2">{rest}</div>
      </div>
    ) : (
      <div className="space-y-2 bg-surface-2 px-3 py-3">
        <Daten>{adresse}</Daten>
        {rest}
      </div>
    );
  }

  const zeileKlick = (b: Baustelle) => { setOffen(offen === b.id ? null : b.id); loeschFrage.abbrechen(); setHinweis(''); };

  return (
    <div className="space-y-3">
      {ladeFehler && <p className="card text-sm font-semibold text-accent-deep">{ladeFehler}</p>}
      <Meldung text={hinweis} weg={() => setHinweis('')} />
      <p className="text-sm text-ink2"><b className="text-ink">{liste.length}</b> Konten · {zaehl('aktiv')} aktiv · {zaehl('fertig_gemeldet')} fertig gemeldet · {zaehl('abgeschlossen')} abgeschlossen</p>

      <section className="card space-y-2 p-3 lg:max-w-3xl">
        <p className="lbl mb-0">Neue Baustelle (bei Auftragsbestätigung)</p>
        <div className="flex flex-wrap gap-2">
          <input value={neuNr} onChange={(e) => setNeuNr(e.target.value)} placeholder="Konto-Nr." inputMode="numeric" className="field w-28 font-mono" />
          <input value={neuPlz} onChange={(e) => setNeuPlz(e.target.value)} placeholder="PLZ" inputMode="numeric" maxLength={4} aria-label="Postleitzahl" className="field w-20 font-mono" />
          <input value={neuBez} onChange={(e) => setNeuBez(e.target.value)} placeholder="Ort Strasse Nr." className="field min-w-0 flex-1 basis-48" />
          <button type="button" onClick={() => void anlegen()} disabled={legtAn} className="btn-ghost whitespace-nowrap disabled:opacity-50 max-sm:w-full"><Plus size={15} strokeWidth={2.4} aria-hidden="true" /> Anlegen</button>
        </div>
        {fehler && <p className="text-sm font-semibold text-accent-deep">{fehler}</p>}
      </section>

      <AdressenNachtragen baustellen={ohneOrtListe} naehe={naehe} onGespeichert={() => void laden()} onOeffnen={oeffnen} />

      <div className="space-y-3 lg:flex lg:items-center lg:gap-4 lg:space-y-0">
      <input value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Strasse, Nummer oder PLZ …" className="field lg:max-w-md" />
      {/* flex-wrap: am Handy lief «ohne geprüften Ort» rechts aus dem Bild (waagrechter Bildlauf, T-30) */}
      <div className="flex flex-wrap gap-1.5 lg:flex-1">
        <Segment label="Stand" klein wert={filter} aendern={setFilter}
          optionen={(['aktiv', 'fertig_gemeldet', 'abgeschlossen', 'alle'] as const).map((k) => ({ wert: k, text: k === 'alle' ? 'alle' : STATUS[k][0] }))} />
        {liste.some((b) => b.lat !== undefined) && (
          <button type="button" onClick={() => setOhneOrt(!ohneOrt)} aria-pressed={ohneOrt} className={'chip ml-auto px-3 py-1 text-xs ' + (ohneOrt ? 'chip-on' : '')}>
            ohne geprüften Ort · {liste.filter((b) => (filter === 'alle' || b.status === filter) && !hatKoordinaten(b)).length}
          </button>
        )}
      </div>
      </div>

      {pc ? (
        <div className="card overflow-hidden p-0">
          <table className="w-full table-fixed text-left text-sm">
            <thead className="border-b border-line bg-surface-2/60 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink3">
              <tr>
                <th className="w-[104px] px-4 py-2.5">Konto-Nr.</th>
                <th className="px-4 py-2.5">Baustelle</th>
                <th className="hidden w-[24%] px-4 py-2.5 xl:table-cell">Adresse</th>
                <th className="w-[22%] px-4 py-2.5">Kunde</th>
                <th className="w-[150px] px-4 py-2.5">Stand</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sichtbar.map((b) => (
                <Fragment key={b.id}>
                  <tr id={'bs-' + b.id} onClick={() => zeileKlick(b)} className={'scroll-mt-20 cursor-pointer transition hover:bg-ground/70 ' + (offen === b.id ? 'bg-surface-2' : '')}>
                    <td className="px-4 py-2.5"><span className="knr">{b.konto_nr}</span></td>
                    <td className="px-4 py-2.5">
                      <button type="button" onClick={(ev) => { ev.stopPropagation(); zeileKlick(b); }} aria-expanded={offen === b.id} className="block w-full truncate text-left font-medium text-ink"><Daten>{b.bezeichnung}</Daten></button>
                    </td>
                    <td className="hidden px-4 py-2.5 xl:table-cell">
                      <span className="flex min-w-0 items-center gap-1.5 text-ink2">
                        {hatKoordinaten(b) && <MapPin size={13} className="shrink-0 text-good" aria-label="Ort geprüft" />}
                        <span className="truncate"><Daten>{[b.strasse, [b.plz, b.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ') || <span className="text-ink3">—</span>}</Daten></span>
                      </span>
                    </td>
                    <td className="truncate px-4 py-2.5 text-ink2"><Daten>{kunden.find((k) => k.id === b.kunde_id)?.name ?? <span className="text-ink3">kein Kunde</span>}</Daten></td>
                    <td className="px-4 py-2.5"><span className={'rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ' + STATUS[b.status][1]}>{STATUS[b.status][0]}</span></td>
                  </tr>
                  {offen === b.id && (
                    <tr><td colSpan={5} className="p-0">{detail(b)}</td></tr>
                  )}
                </Fragment>
              ))}
            </tbody>
          </table>
          {sichtbar.length === 0 && <p className="p-3 text-sm text-ink3">Nichts gefunden.</p>}
          {liste.length > 60 && sichtbar.length === 60 && <p className="border-t border-line p-3 text-[11px] text-ink3">Die ersten 60 — bitte Suche eingrenzen.</p>}
        </div>
      ) : (
      <div className="card divide-y divide-line p-0">
        {sichtbar.map((b) => (
          <div key={b.id} id={'bs-' + b.id} className="scroll-mt-20">
            <button type="button" onClick={() => { setOffen(offen === b.id ? null : b.id); loeschFrage.abbrechen(); setHinweis(''); }} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-ground">
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium"><Daten>{b.bezeichnung}</Daten></span>
                <span className="mt-0.5 flex items-center gap-2 text-[11px] text-ink3">
                  <span className="knr">{b.konto_nr}</span>
                  {hatKoordinaten(b) && <MapPin size={12} className="text-good" aria-label="Ort geprüft" />}
                  {b.plz && <span className="font-mono">{b.plz}</span>}
                  <span><Daten>{kunden.find((k) => k.id === b.kunde_id)?.name ?? 'kein Kunde'}</Daten></span>
                </span>
              </span>
              <span className={'rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold ' + STATUS[b.status][1]}>{STATUS[b.status][0]}</span>
            </button>
            {offen === b.id && detail(b)}
          </div>
        ))}
        {sichtbar.length === 0 && <p className="p-3 text-sm text-ink3">Nichts gefunden.</p>}
        {liste.length > 60 && sichtbar.length === 60 && <p className="p-3 text-[11px] text-ink3">Die ersten 60 — bitte Suche eingrenzen.</p>}
      </div>
      )}
    </div>
  );
}
