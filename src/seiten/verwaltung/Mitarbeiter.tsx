import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Meldung } from '../../ui/Meldung';
import { Haken } from '../../ui/Schalter';
import { supabase } from '../../lib/supabase';
import { gemerkt, merken } from '../../lib/merker';
import { Plus, Search, UserRound } from 'lucide-react';
import tarife from '../../../fixtures/tarife_sguv_2026.json';
import { Avatar, Dialog } from '../../ui/Dialog';
import { personEntfernen, personPruefen } from '../../lib/entfernen';
import { LoeschLeiste, Papierkorb, useLoeschFrage } from '../../ui/LoeschFrage';
import { Konto, type KontoInfo } from './Konto';
import { FUNKTION_BUERO } from '../../lib/benutzername';
import { Auswahl } from '../../ui/Auswahl';
import { Pille, Segment } from '../../ui/Segment';
import { alle } from '../../lib/abfrage';
import { zuletztText } from '../../lib/zuletzt';
import { Daten } from '../../ui/Daten';

interface Person {
  id?: string;
  name: string;
  typ: 'intern' | 'extern' | 'temporaer';
  funktion: string;
  sprache: 'de' | 'sq' | 'pt' | 'it' | 'fr' | 'es' | 'ar' | 'pl' | 'en';
  temporaerbuero: string | null;
  /** Firma eines Subunternehmers (0040) — nur bei «extern», z. B. für den Lieferwagen-Abzug */
  subunternehmer_firma: string | null;
  aktiv: boolean;
  oev_standard: boolean;
  km_standard: number;
  /** Optional — die Spalte kommt mit Migration 0009; ohne sie bleibt das Feld unsichtbar. */
  telefon?: string | null;
}

const LEER: Person = { name: '', typ: 'intern', funktion: 'monteur', sprache: 'de', temporaerbuero: null, subunternehmer_firma: null, aktiv: true, oev_standard: false, km_standard: 0, telefon: null };
/**
 * Sprache für die Sprachnotiz: in ihr spricht der Chefmonteur, daraus entsteht der deutsche Text.
 * Reihenfolge nach Häufigkeit im Betrieb — Albanisch, Portugiesisch und Italienisch kamen am 04.10.2026 dazu.
 */
const SPRACHEN: [Person['sprache'], string][] = [
  ['de', 'Deutsch'],
  ['sq', 'Albanisch'],
  ['pt', 'Portugiesisch'],
  ['it', 'Italienisch'],
  ['fr', 'Französisch'],
  ['es', 'Spanisch'],
  ['ar', 'Arabisch'],
  ['pl', 'Polnisch'],
  ['en', 'Englisch'],
];
const BASIS_SPALTEN = 'id,name,typ,funktion,sprache,temporaerbuero,subunternehmer_firma,aktiv,oev_standard,km_standard';

const spalteFehlt = (msg: string, spalte: string) => new RegExp(`column .*${spalte}.* does not exist`).test(msg) || (msg.includes(spalte) && /does not exist|schema cache/.test(msg));

export function Mitarbeiter() {
  // Zwischenspeicher (15.11.2026): beim Zurückkommen sofort die Liste, geladen wird still dahinter
  const [liste, setListe] = useState<(Person & { id: string })[]>(() => gemerkt<(Person & { id: string })[]>('verw|mitarbeiter') ?? []);
  const [suche, setSuche] = useState('');
  const [filter, setFilter] = useState<'alle' | 'intern' | 'temporaer' | 'inaktiv'>('alle');
  const [bearbeitet, setBearbeitet] = useState<Person | null>(null);
  const [fehler, setFehler] = useState('');
  /** Läuft «Speichern»? Ein zweiter Klick legte sonst dieselbe Person zweimal an. */
  const [speichert, setSpeichert] = useState(false);
  /** null = noch nicht geprüft */
  const [hatTelefon, setHatTelefon] = useState<boolean | null>(() => gemerkt<boolean>('verw|telefon') ?? null);

  const laden = useCallback(async () => {
    if (!supabase) return;
    // Erst mit Telefon versuchen; fehlt die Spalte (Migration 0009 nicht ausgeführt), ohne sie laden.
    const c = supabase;
    const abfrage = async (spalten: string): Promise<{ data: unknown; error: { message: string } | null }> => c.from('mitarbeiter').select(spalten).order('name');
    let mitTelefon = hatTelefon !== false;
    let r = await abfrage(mitTelefon ? BASIS_SPALTEN + ',telefon' : BASIS_SPALTEN);
    if (r.error && mitTelefon && spalteFehlt(r.error.message, 'telefon')) {
      mitTelefon = false;
      r = await abfrage(BASIS_SPALTEN);
    }
    setHatTelefon(mitTelefon);
    merken('verw|telefon', mitTelefon);
    if (r.error) { setFehler(r.error.message.includes('oev_standard') ? 'Migration 0005 fehlt — bitte im SQL-Editor ausführen.' : r.error.message); return; }
    if (r.data) { merken('verw|mitarbeiter', r.data); setListe(r.data as unknown as (Person & { id: string })[]); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { void laden(); }, [laden]);

  /** Wer hat ein Benutzerkonto (0034)? null = Migration fehlt oder kein Büro-Zugang → Abschnitt ausblenden. */
  const [konten, setKonten] = useState<Map<string, KontoInfo> | null>(null);
  /** Domain der Firma für die Adressen (firma.mail_domain, z. B. «geruest.ch»). */
  const [domain, setDomain] = useState<string | null>(null);
  const kontenLaden = useCallback(async () => {
    if (!supabase) return;
    void supabase.from('firma').select('mail_domain').maybeSingle().then(({ data }) => setDomain((data as { mail_domain: string | null } | null)?.mail_domain ?? null));
    const { data, error } = await supabase.rpc('konten_der_firma');
    if (error) { setKonten(null); return; }
    setKonten(new Map(((data ?? []) as KontoInfo[]).map((k) => [k.mitarbeiter_id, k])));
  }, []);
  useEffect(() => { void kontenLaden(); }, [kontenLaden]);

  /** Team je Person (heute) — nur für die Spalte «Team» am PC (T-30); nur gelesen, ohne Team bleibt die Zelle leer */
  const [teamVon, setTeamVon] = useState<Map<string, string>>(() => new Map(gemerkt<[string, string][]>('verw|team-von') ?? []));
  useEffect(() => {
    if (!supabase) return;
    const c = supabase;
    alle<{ mitarbeiter_id: string; team: { bezeichnung: string } | null }>((von, bis) =>
      c.from('team_mitglied').select('mitarbeiter_id,team:team_id(bezeichnung)').is('bis', null).order('mitarbeiter_id').order('team_id').range(von, bis))
      .then((r) => {
        const m = new Map<string, string>();
        for (const x of r) if (x.team?.bezeichnung) m.set(x.mitarbeiter_id, m.has(x.mitarbeiter_id) ? `${m.get(x.mitarbeiter_id)}, ${x.team.bezeichnung}` : x.team.bezeichnung);
        merken('verw|team-von', [...m]);
        setTeamVon(m);
      })
      .catch(() => { /* Spalte bleibt leer — die Liste selbst hängt nicht daran */ });
  }, []);

  const sichtbar = useMemo(() => {
    const q = suche.trim().toLowerCase();
    return liste.filter((p) =>
      (filter === 'alle' ? p.aktiv : filter === 'inaktiv' ? !p.aktiv : p.aktiv && p.typ === filter) &&
      (!q || p.name.toLowerCase().includes(q) || (p.temporaerbuero ?? '').toLowerCase().includes(q) || (p.subunternehmer_firma ?? '').toLowerCase().includes(q) || (p.telefon ?? '').includes(q)),
    );
  }, [liste, suche, filter]);

  const fest = liste.filter((p) => p.aktiv && p.typ !== 'temporaer').length;
  const temp = liste.filter((p) => p.aktiv && p.typ === 'temporaer').length;

  async function speichern() {
    if (!supabase || !bearbeitet || speichert) return;
    if (!bearbeitet.name.trim()) { setFehler('Name fehlt.'); return; }
    setFehler('');
    setSpeichert(true);
    try {
      await speichernJetzt(supabase, bearbeitet);
    } finally {
      setSpeichert(false);
    }
  }

  async function speichernJetzt(c: NonNullable<typeof supabase>, bearbeitet: Person) {
    const { telefon, ...rest } = bearbeitet;
    const row: Record<string, unknown> = {
      ...rest, name: bearbeitet.name.trim(),
      temporaerbuero: bearbeitet.typ === 'temporaer' ? bearbeitet.temporaerbuero : null,
      subunternehmer_firma: bearbeitet.typ === 'extern' ? bearbeitet.subunternehmer_firma?.trim() || null : null,
    };
    if (hatTelefon) row.telefon = telefon?.trim() || null;
    const neu = !row.id;
    const { data, error } = neu
      ? await c.from('mitarbeiter').insert(row).select('id').single()
      : await c.from('mitarbeiter').update(row).eq('id', row.id as string).select('id').single();
    if (error) {
      if (spalteFehlt(error.message, 'telefon')) { setHatTelefon(false); setFehler('Migration 0009 fehlt — die Spalte «telefon» gibt es noch nicht. Bitte supabase/migrations/0009 ausführen, dann nochmals speichern.'); return; }
      setFehler(error.message);
      return;
    }
    void laden();
    // Neue Person: Dialog offen lassen, damit der Bauführer gleich das Benutzerkonto anlegen kann.
    if (neu && konten && data) {
      setBearbeitet({ ...bearbeitet, name: bearbeitet.name.trim(), id: (data as { id: string }).id });
      setHinweis(`«${bearbeitet.name.trim()}» ist gespeichert. Jetzt das Benutzerkonto anlegen — oder schliessen.`);
      return;
    }
    setBearbeitet(null);
  }

  /**
   * Löschen (09.10.2026, Amir): ohne Stunden wirklich weg, mit Stunden nur aus allen Listen — der Lohn-Export
   * behält sie. Was passiert, sagt die Rückfrage, bevor jemand bestätigt (src/lib/entfernen.ts).
   */
  const [hinweis, setHinweis] = useState('');
  const loeschFrage = useLoeschFrage<Person & { id: string }>(
    personPruefen,
    (p, entscheid) => personEntfernen(p.id, entscheid),
    (p, ergebnis, entscheid) => {
      setBearbeitet(null);
      setHinweis(ergebnis === 'geloescht'
        ? `«${p.name}» ist gelöscht.`
        : entscheid === 'loeschen'
          ? `«${p.name}» hat inzwischen Stunden — darum nur aus allen Listen entfernt, die Stunden bleiben im Lohn-Export.`
          : `«${p.name}» ist aus allen Listen entfernt, die Stunden bleiben im Lohn-Export. Wieder aktivieren geht unter «Inaktiv».`);
      void laden();
    },
  );
  const { frage, abbrechen } = loeschFrage;
  function loeschenFragen(p: Person & { id: string }) {
    setHinweis('');
    loeschFrage.fragen(p);
  }

  const f = (patch: Partial<Person>) => setBearbeitet((b) => (b ? { ...b, ...patch } : b));
  /** Schon erfasste Subunternehmer-Firmen (für die Vorschläge im Dialog) */
  const firmen = useMemo(() => [...new Set(liste.map((p) => p.subunternehmer_firma?.trim()).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b, 'de')), [liste]);
  const schliessen = useCallback(() => { setBearbeitet(null); setHinweis(''); abbrechen(); }, [abbrechen]);

  const anzahl = { alle: fest + temp, intern: fest, temporaer: temp, inaktiv: liste.filter((p) => !p.aktiv).length };
  const funktionText = (code: string) => code === FUNKTION_BUERO ? 'Büro / Sekretariat' : tarife.personal.find((t) => t.code === code)?.bezeichnung ?? code;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[220px] flex-1">
          <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink3" aria-hidden="true" />
          <input value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Name, Temporärbüro oder Telefon …" className="field pl-10" />
        </div>
        <div className="flex schiene" role="group" aria-label="Filter">
          {(['alle', 'intern', 'temporaer', 'inaktiv'] as const).map((k) => (
            <button key={k} type="button" onClick={() => setFilter(k)} aria-pressed={filter === k}
              className={'text-[13.5px] ' + (filter === k ? 'schiene-an' : '')}>
              {k === 'alle' ? 'Alle' : k === 'intern' ? 'Fest' : k === 'temporaer' ? 'Temporär' : 'Inaktiv'} <span className="zahl">{anzahl[k]}</span>
            </button>
          ))}
        </div>
        <button type="button" onClick={() => { setFehler(''); setHinweis(''); setBearbeitet({ ...LEER }); }} className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-br from-[#ff6d4c] via-accent to-[#9c1409] px-4 py-2 text-sm font-semibold text-white shadow-[0_10px_22px_-10px_rgb(224_48_30/0.7)] transition hover:-translate-y-px">
          <Plus size={15} strokeWidth={2.6} aria-hidden="true" />Person
        </button>
      </div>
      {!bearbeitet && fehler && <p className="card text-sm font-semibold text-accent-deep">{fehler}</p>}
      <Meldung text={!bearbeitet && hinweis} art="info" weg={() => setHinweis('')} />

      <div className="card overflow-hidden p-0">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-surface-2/60 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink3">
            <tr>
              <th className="px-4 py-2.5">Name</th>
              <th className="hidden px-4 py-2.5 md:table-cell lg:hidden xl:table-cell">Funktion</th>
              <th className="hidden px-4 py-2.5 sm:table-cell">Anstellung</th>
              {/* Am PC (T-30): 1024–1279 Funktion unter dem Namen, Sprache ab 1280, Team und Telefon ab 1400 px — sonst lief die Tabelle rechts aus der Karte */}
              <th className="hidden px-4 py-2.5 min-[1400px]:table-cell">Team</th>
              <th className="hidden px-4 py-2.5 xl:table-cell">Sprache</th>
              {hatTelefon && <th className="hidden px-4 py-2.5 min-[1400px]:table-cell">Telefon</th>}
              {konten && <th className="hidden px-4 py-2.5 sm:table-cell">Konto</th>}
              <th className="px-4 py-2.5 text-right">Weg</th>
              <th className="w-12 py-2.5 pl-0 pr-3"><span className="sr-only">Löschen</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {sichtbar.map((p) => (
              <Fragment key={p.id}>
              <tr onClick={() => { setFehler(''); setHinweis(''); setBearbeitet({ ...p }); }} className="cursor-pointer transition hover:bg-ground/70">
                <td className="px-4 py-2.5">
                  <span className="flex items-center gap-3">
                    <Avatar name={p.name} />
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-ink"><Daten>{p.name}</Daten></span>
                      <span className="block truncate text-[11px] text-ink3 md:hidden lg:block xl:hidden">{funktionText(p.funktion)}</span>
                    </span>
                  </span>
                </td>
                <td className="hidden px-4 py-2.5 text-ink2 md:table-cell lg:hidden xl:table-cell">{funktionText(p.funktion)}</td>
                <td className="hidden px-4 py-2.5 sm:table-cell">
                  {/* Schlicht statt Pillen: Punkt + Wort, Büro/Firma klein darunter */}
                  {p.typ !== 'temporaer' && p.typ !== 'extern'
                    ? <span className="text-ink2">Fest</span>
                    : <span className="block leading-tight">
                        <span className="inline-flex items-center gap-1.5 text-ink">
                          <span aria-hidden className={`h-1.5 w-1.5 shrink-0 rounded-full ${p.typ === 'temporaer' ? 'bg-amber' : 'bg-steel'}`} />
                          {p.typ === 'temporaer' ? 'Temporär' : 'Extern'}
                        </span>
                        {(p.typ === 'temporaer' ? p.temporaerbuero : p.subunternehmer_firma) && (
                          <span className="mt-0.5 block truncate pl-3 text-[11px] text-ink3"><Daten>{p.typ === 'temporaer' ? p.temporaerbuero : p.subunternehmer_firma}</Daten></span>
                        )}
                      </span>}
                </td>
                <td className="hidden px-4 py-2.5 text-ink2 min-[1400px]:table-cell">{teamVon.get(p.id) ?? <span className="text-xs text-ink3">—</span>}</td>
                <td className="hidden px-4 py-2.5 text-ink2 xl:table-cell">{SPRACHEN.find(([k]) => k === p.sprache)?.[1]}</td>
                {hatTelefon && <td className="hidden whitespace-nowrap px-4 py-2.5 tabular-nums text-ink2 min-[1400px]:table-cell">{p.telefon || <span className="text-xs text-ink3">—</span>}</td>}
                {konten && (
                  <td className="hidden px-4 py-2.5 sm:table-cell">
                    {konten.get(p.id)
                      ? <>
                          <span className="font-mono text-xs text-ink2 lg:block lg:max-w-[180px] lg:truncate" title={konten.get(p.id)!.email}>{konten.get(p.id)!.email}</span>
                          {/* Letzte Anmeldung — liest die App schon für den Konto-Abschnitt (0034); nur am PC */}
                          {zuletztText(konten.get(p.id)!.letzte_anmeldung) && <span className="hidden text-[11px] text-ink3 lg:block">{zuletztText(konten.get(p.id)!.letzte_anmeldung)}</span>}
                        </>
                      : <span className="text-xs text-ink3">—</span>}
                  </td>
                )}
                <td className="px-4 py-2.5 text-right text-xs text-ink3">{p.oev_standard ? <span className="rounded-full bg-steel-soft px-2 py-0.5 font-semibold text-steel">öV</span> : p.km_standard > 0 ? <span className="font-mono tabular-nums">{p.km_standard} km</span> : '—'}</td>
                <td className="py-1 pl-0 pr-3 text-right">
                  {frage?.ding.id !== p.id && <Papierkorb titel={`${p.name} löschen`} onClick={() => loeschenFragen(p)} />}
                </td>
              </tr>
              {frage?.ding.id === p.id && !bearbeitet && (
                <tr>
                  <td colSpan={(konten ? 7 : 6) + 1 + (hatTelefon ? 1 : 0)} className="p-0"><LoeschLeiste frage={frage} onAbbrechen={abbrechen} onBestaetigen={loeschFrage.bestaetigen} art="tabelle" /></td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
        {sichtbar.length === 0 && <p className="p-4 text-sm text-ink3">Niemand gefunden.</p>}
      </div>

      {bearbeitet && (
        <Dialog
          titel={bearbeitet.id ? bearbeitet.name || 'Person bearbeiten' : 'Neue Person'}
          untertitel="Anstellung, Funktion, Sprache der Sprachnotiz"
          icon={UserRound}
          onSchliessen={schliessen}
          fuss={<>
            {bearbeitet.id
              ? <button type="button" onClick={() => { const p = liste.find((x) => x.id === bearbeitet.id); if (p) loeschenFragen(p); }} className="text-xs font-semibold text-accent-deep hover:text-accent">Person löschen …</button>
              : <span />}
            <span className="flex items-center gap-2">
              <button type="button" onClick={schliessen} className="btn-ghost">Abbrechen</button>
              <button type="button" onClick={() => void speichern()} disabled={speichert} className="inline-flex items-center rounded-full bg-gradient-to-br from-[#ff6d4c] via-accent to-[#9c1409] px-5 py-2 text-sm font-semibold text-white shadow-[0_10px_22px_-10px_rgb(224_48_30/0.7)] disabled:opacity-50">{speichert ? 'Speichert …' : 'Speichern'}</button>
            </span>
          </>}
        >
          <div className="space-y-4">
            <label className="block">
              <span className="lbl">Name</span>
              <input value={bearbeitet.name} onChange={(e) => f({ name: e.target.value })} placeholder="Vorname Name" className="field" />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <span className="lbl">Anstellung</span>
                <Segment label="Anstellung" wert={bearbeitet.typ} aendern={(typ) => f({ typ })}
                  optionen={[{ wert: 'intern', text: 'fest' }, { wert: 'temporaer', text: 'temporär' }, { wert: 'extern', text: 'extern' }]} />
              </div>
              <div>
                <span className="lbl">Funktion (Tarif)</span>
                {/* Büro-Leute (10.10.2026): ohne Tarif, melden keine Stunden — nicht Gast, nicht im Team */}
                <Auswahl label="Funktion (Tarif)" wert={bearbeitet.funktion} aendern={(funktion) => f({ funktion })}
                  optionen={[...tarife.personal.map((t) => ({ wert: t.code, text: t.bezeichnung })), { wert: FUNKTION_BUERO, text: 'Büro / Sekretariat', marken: [{ text: 'ohne Tarif', leise: true }] }]} />
              </div>
              <div>
                <span className="lbl">Sprache der Sprachnotiz</span>
                <Auswahl label="Sprache der Sprachnotiz" wert={bearbeitet.sprache} aendern={(s) => f({ sprache: s as Person['sprache'] })}
                  optionen={SPRACHEN.map(([k, l]) => ({ wert: k, text: l }))} />
              </div>
              {hatTelefon && (
                <label className="block">
                  <span className="lbl">Telefon <span className="font-normal text-ink3">(freiwillig)</span></span>
                  <input type="tel" value={bearbeitet.telefon ?? ''} onChange={(e) => f({ telefon: e.target.value || null })} placeholder="079 …" className="field" />
                </label>
              )}
              {bearbeitet.typ === 'temporaer' && (
                <label className="block">
                  <span className="lbl">Temporärbüro</span>
                  <input value={bearbeitet.temporaerbuero ?? ''} onChange={(e) => f({ temporaerbuero: e.target.value || null })} placeholder="z. B. Adecco" className="field" />
                </label>
              )}
              {bearbeitet.typ === 'extern' && (
                <div>
                  <label className="lbl" htmlFor="ma-firma">Firma (Subunternehmer)</label>
                  <input id="ma-firma" value={bearbeitet.subunternehmer_firma ?? ''} onChange={(e) => f({ subunternehmer_firma: e.target.value || null })} placeholder="z. B. Muster Gerüstbau GmbH" className="field" />
                  {/* Schon erfasste Firmen antippen — so heisst dieselbe Firma überall gleich (Export zählt nach Firma) */}
                  {firmen.filter((x) => x !== bearbeitet.subunternehmer_firma).length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {firmen.filter((x) => x !== bearbeitet.subunternehmer_firma).slice(0, 6).map((x) => (
                        <Pille key={x} onClick={() => f({ subunternehmer_firma: x })}>{x}</Pille>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-gross bg-surface-2/70 px-4 py-3 text-sm">
              <Haken an={bearbeitet.oev_standard} aendern={(an) => f({ oev_standard: an, km_standard: an ? 0 : bearbeitet.km_standard })} text="reist mit öV" />
              {!bearbeitet.oev_standard && (
                <label className="flex items-center gap-2">km pro Tag <input type="number" min={0} value={bearbeitet.km_standard} onChange={(e) => f({ km_standard: Math.max(0, Number(e.target.value) || 0) })} className="field w-20 py-1" /></label>
              )}
              <Haken an={bearbeitet.aktiv} aendern={(an) => f({ aktiv: an })} text="aktiv" />
            </div>
            {/* Benutzerkonto (0034) — erst wenn die Person gespeichert ist, sonst gibt es keine id */}
            {bearbeitet.id && konten && hinweis && <p className="text-sm text-ink2" role="status">{hinweis}</p>}
            {bearbeitet.id && konten && (
              <Konto key={bearbeitet.id} personId={bearbeitet.id} name={bearbeitet.name} funktion={bearbeitet.funktion}
                domain={domain} konto={konten.get(bearbeitet.id)} onGeaendert={() => void kontenLaden()} />
            )}
            {fehler && <p className="text-sm font-semibold text-accent-deep">{fehler}</p>}
            {frage && frage.ding.id === bearbeitet.id && <LoeschLeiste frage={frage} onAbbrechen={abbrechen} onBestaetigen={loeschFrage.bestaetigen} art="fenster" />}
          </div>
        </Dialog>
      )}
    </div>
  );
}
