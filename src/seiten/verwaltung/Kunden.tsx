import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { gemerkt, merken } from '../../lib/merker';
import { alle } from '../../lib/abfrage';
import { einstellungen } from '../../lib/einstellungen';
import { PC, useBreite } from '../../lib/breite';

// Die Spalten praeferenz, anzeige_noetig, frist_tage, weitere_emails gehören zur Regie. Ohne den Schalter
// `MODUS_ERFASSUNG = regie` sind ihre Eingabefelder weg und die Standardwerte werden mitgespeichert;
// die Mehrkostenanzeige gibt es seit 06.10.2026 nicht mehr (anzeige_noetig bleibt nur als Spalte stehen).
interface Kunde { id?: string; name: string; ansprechperson: string | null; email: string | null; telefon: string | null; praeferenz: 'einzel' | 'sammel'; anzeige_noetig: boolean; frist_tage: number; adresse: string | null; weitere_emails: string | null }

const LEER: Kunde = { name: '', ansprechperson: '', email: '', telefon: '', praeferenz: 'einzel', anzeige_noetig: true, frist_tage: 3, adresse: '', weitere_emails: '' };

export function Kunden() {
  const e = einstellungen();
  const regie = e.erfassung === 'regie';
  /** Am PC (T-30) die Liste als Tabelle mit Bauleitung, E-Mail, Telefon, Adresse — Handy und iPad wie bisher */
  const pc = useBreite(PC);
  // Zwischenspeicher (15.11.2026)
  const [liste, setListe] = useState<(Kunde & { id: string; baustellen: number })[]>(() => gemerkt<(Kunde & { id: string; baustellen: number })[]>('verw|kunden') ?? []);
  const [bearbeitet, setBearbeitet] = useState<Kunde | null>(null);
  const [suche, setSuche] = useState('');
  const [fehler, setFehler] = useState('');
  /** Läuft «Speichern»? Ein zweiter Klick legte sonst denselben Kunden zweimal an. */
  const [speichert, setSpeichert] = useState(false);

  // Seitenweise (13.10.2026): Baustellen werden über die Jahre mehr als 1000 — sonst stimmte die Zahl «BS» je Kunde nicht
  const laden = useCallback(async () => {
    if (!supabase) return;
    const c = supabase;
    let kunden: (Kunde & { id: string })[];
    let baustellen: { kunde_id: string }[];
    try {
      [kunden, baustellen] = await Promise.all([
        alle<Kunde & { id: string }>((von, bis) => c.from('kunde').select('id,name,ansprechperson,email,telefon,praeferenz,anzeige_noetig,frist_tage,adresse,weitere_emails').order('name').order('id').range(von, bis)),
        alle<{ kunde_id: string }>((von, bis) => c.from('baustelle').select('kunde_id').not('kunde_id', 'is', null).order('id').range(von, bis)),
      ]);
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setFehler(/anzeige_noetig|frist_tage/.test(m) ? 'Migration 0011 fehlt — bitte einspielen.' : m.includes('ansprechperson') ? 'Migration 0005 fehlt — bitte im SQL-Editor ausführen.' : m);
      return;
    }
    const zaehler = new Map<string, number>();
    for (const r of baustellen) zaehler.set(r.kunde_id, (zaehler.get(r.kunde_id) ?? 0) + 1);
    const neu = kunden.map((x) => ({ ...x, baustellen: zaehler.get(x.id) ?? 0 }));
    merken('verw|kunden', neu);
    setListe(neu);
  }, []);
  useEffect(() => { void laden(); }, [laden]);

  async function speichern() {
    if (!supabase || !bearbeitet || speichert) return;
    if (!bearbeitet.name.trim()) { setFehler('Name fehlt.'); return; }
    setFehler('');
    setSpeichert(true);
    const row = { ...bearbeitet, name: bearbeitet.name.trim(), email: bearbeitet.email?.trim() || null, ansprechperson: bearbeitet.ansprechperson?.trim() || null, telefon: bearbeitet.telefon?.trim() || null, adresse: bearbeitet.adresse?.trim() || null, weitere_emails: bearbeitet.weitere_emails?.trim() || null, frist_tage: Math.min(60, Math.max(1, Math.round(Number(bearbeitet.frist_tage) || 3))) };
    const { error } = row.id ? await supabase.from('kunde').update(row).eq('id', row.id) : await supabase.from('kunde').insert(row);
    setSpeichert(false);
    if (error) { setFehler(error.message); return; }
    setBearbeitet(null);
    void laden();
  }
  const f = (patch: Partial<Kunde>) => setBearbeitet((b) => (b ? { ...b, ...patch } : b));
  const q = suche.trim().toLowerCase();
  const sichtbar = liste.filter((k) => !q || k.name.toLowerCase().includes(q) || (k.ansprechperson ?? '').toLowerCase().includes(q));
  /** Spalte «Adresse» nur, wenn überhaupt ein Kunde eine hat — sonst stünde überall «—» */
  const mitAdresse = liste.some((k) => k.adresse?.trim());

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-ink2">
          <b className="text-ink">{liste.length}</b> Kunden
          {regie && ` · ${liste.filter((k) => k.praeferenz === 'sammel').length} mit Sammelabrechnung`}
        </p>
        <button type="button" onClick={() => setBearbeitet({ ...LEER })} className="btn-ghost"><Plus size={15} strokeWidth={2.4} aria-hidden="true" /> Neu</button>
      </div>

      {bearbeitet && (
        // Am PC (T-30) nicht über die ganze Breite
        <section className="card space-y-3 p-4 lg:max-w-3xl">
          <p className="lbl mb-0">{bearbeitet.id ? 'Bearbeiten' : 'Neuer Kunde'}</p>
          <input value={bearbeitet.name} onChange={(e) => f({ name: e.target.value })} placeholder="Firma" className="field" />
          <div className="grid grid-cols-2 gap-2">
            <input value={bearbeitet.ansprechperson ?? ''} onChange={(e) => f({ ansprechperson: e.target.value })} placeholder="Bauleitung (Name)" className="field" />
            <input value={bearbeitet.telefon ?? ''} onChange={(e) => f({ telefon: e.target.value })} placeholder="Telefon" className="field" />
          </div>
          <input
            type="email"
            value={bearbeitet.email ?? ''}
            onChange={(e) => f({ email: e.target.value })}
            placeholder={regie ? 'E-Mail der Bauleitung — dorthin gehen die Regierapporte' : 'E-Mail der Bauleitung'}
            className="field"
          />
          {regie && (
            <div>
              <label className="lbl">Weitere Empfänger (optional, mit Komma)</label>
              <input type="text" value={bearbeitet.weitere_emails ?? ''} onChange={(e) => f({ weitere_emails: e.target.value })} placeholder="stellvertretung@firma.ch, buchhaltung@firma.ch" className="field" />
              <p className="mt-1 text-[11px] text-ink3">Regierapporte dürfen an die Bauleitung, an diese Adressen und an jede Adresse derselben Firma (gleiche Domain) gehen.</p>
            </div>
          )}
          <div>
            <label className="lbl">{regie ? 'Rechnungsadresse (steht auf dem Regierapport-PDF)' : 'Adresse'}</label>
            <textarea value={bearbeitet.adresse ?? ''} onChange={(e) => f({ adresse: e.target.value })} rows={2} placeholder={'Weltpoststrasse 19/21\n3015 Bern'} className="field" />
          </div>
          {regie && (
            <>
              <div>
                <label className="lbl">Regierapporte</label>
                <div className="flex gap-2">
                  <button type="button" onClick={() => f({ praeferenz: 'einzel' })} className={'chip px-3 ' + (bearbeitet.praeferenz === 'einzel' ? 'chip-on' : '')}>einzeln, sofort</button>
                  <button type="button" onClick={() => f({ praeferenz: 'sammel' })} className={'chip px-3 ' + (bearbeitet.praeferenz === 'sammel' ? 'chip-on' : '')}>gesammelt, Monatsende</button>
                </div>
              </div>
              {/* Regeln aus dem Werkvertrag — pro Kunde anders, darum hier und nicht im Code */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="lbl">Frist für die Gegenzeichnung</label>
                  <div className="flex items-center gap-2">
                    <input type="number" min={1} max={60} value={bearbeitet.frist_tage} onChange={(e) => f({ frist_tage: Number(e.target.value) })} className="field w-24" />
                    <span className="text-sm text-ink2">Tage</span>
                  </div>
                  <p className="mt-1 text-[11px] text-ink3">Steht im Werkvertrag. Üblich sind 3 Tage.</p>
                </div>
              </div>
            </>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => void speichern()} disabled={speichert} className="cta py-3 text-base disabled:opacity-50">{speichert ? 'Speichert …' : 'Speichern'}</button>
            <button type="button" onClick={() => setBearbeitet(null)} className="btn-ghost">Abbrechen</button>
          </div>
          {fehler && <p className="text-sm font-semibold text-accent-deep">{fehler}</p>}
        </section>
      )}
      {!bearbeitet && fehler && <p className="card text-sm font-semibold text-accent-deep">{fehler}</p>}

      <input value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Suchen …" className={'field' + (pc ? ' max-w-md' : '')} />
      {pc ? (
        <div className="card overflow-hidden p-0">
          <table className="w-full table-fixed text-left text-sm">
            <thead className="border-b border-line bg-surface-2/60 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink3">
              <tr>
                <th className="px-4 py-2.5">Firma</th>
                <th className="w-[15%] px-4 py-2.5">Bauleitung</th>
                <th className="w-[24%] px-4 py-2.5">E-Mail</th>
                <th className="hidden w-[136px] px-4 py-2.5 xl:table-cell">Telefon</th>
                {mitAdresse && <th className="hidden w-[18%] px-4 py-2.5 min-[1400px]:table-cell">Adresse</th>}
                {regie && <th className="w-[136px] px-4 py-2.5">Regierapporte</th>}
                <th className="w-[112px] px-4 py-2.5 text-right">Baustellen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {sichtbar.map((k) => (
                <tr key={k.id} onClick={() => setBearbeitet({ ...k })} className="cursor-pointer transition hover:bg-ground/70">
                  <td className="px-4 py-2.5">
                    <button type="button" onClick={(ev) => { ev.stopPropagation(); setBearbeitet({ ...k }); }} className="block w-full truncate text-left font-medium text-ink">{k.name}</button>
                  </td>
                  <td className="truncate px-4 py-2.5 text-ink2">{k.ansprechperson || <span className="text-ink3">—</span>}</td>
                  <td className="truncate px-4 py-2.5 font-mono text-xs text-ink2" title={k.email ?? undefined}>{k.email || <span className="font-sans text-ink3">keine Mail</span>}</td>
                  <td className="hidden whitespace-nowrap px-4 py-2.5 tabular-nums text-ink2 xl:table-cell">{k.telefon || <span className="text-ink3">—</span>}</td>
                  {mitAdresse && <td className="hidden truncate px-4 py-2.5 text-ink2 min-[1400px]:table-cell" title={k.adresse ?? undefined}>{k.adresse ? k.adresse.split(/\s*\n\s*/).join(', ') : <span className="text-ink3">—</span>}</td>}
                  {regie && (
                    <td className="px-4 py-2.5 text-xs text-ink2">
                      {k.praeferenz === 'sammel' ? <span className="rounded bg-steel-soft px-1.5 py-0.5 font-semibold text-steel">Sammel</span> : 'einzeln'}
                      {k.frist_tage !== 3 && <span className="ml-1.5 text-ink3">{k.frist_tage} Tage</span>}
                    </td>
                  )}
                  <td className="px-4 py-2.5 text-right font-mono text-xs tabular-nums text-ink3">{k.baustellen}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {sichtbar.length === 0 && <p className="p-4 text-sm text-ink3">Nichts gefunden.</p>}
        </div>
      ) : (
      <div className="card divide-y divide-line p-0">
        {sichtbar.map((k) => (
          <button key={k.id} type="button" onClick={() => setBearbeitet({ ...k })} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left hover:bg-ground">
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{k.name}</span>
              <span className="block truncate text-[11px] text-ink3">{k.ansprechperson ?? '–'} · {k.email ?? 'keine Mail'}</span>
            </span>
            <span className="flex flex-none items-center gap-2 font-mono text-[11px] text-ink3">
              {regie && k.praeferenz === 'sammel' && <span className="rounded bg-steel-soft px-1 text-steel">Sammel</span>}
              {regie && k.frist_tage !== 3 && <span className="rounded bg-surface-2 px-1 text-ink3">{k.frist_tage} Tage</span>}
              {k.baustellen} BS
            </span>
          </button>
        ))}
      </div>
      )}
    </div>
  );
}
