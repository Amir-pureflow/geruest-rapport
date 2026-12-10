/**
 * Verwaltung → Einstellungen → «Material-Schnellwahl» (bis T-70 eigener Reiter «Material»; T-17, 0064): Favoriten der Materialliste. Was hier steht, tippt der Chefmonteur in der
 * Schnellwahl an, statt es zu schreiben. Einfach eine Liste von Bezeichnungen: hinzufügen, umbenennen, nach oben/unten,
 * «A–Z», entfernen. Nur mit der Zusatzfunktion `funk_material`; schreiben darf nur das Büro (die Datenbank prüft es).
 */
import { useCallback, useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { alphabetisch, favoritenLaden, favoritenSortieren, textBereinigen, verschieben, MAX_FAVORIT, type Favorit } from '../../lib/material';
import { Daten } from '../../ui/Daten';

const meldung = (e: { code?: string; message: string }) =>
  e.code === '23505' ? 'Diesen Favoriten gibt es schon.' : e.code === '42501' ? 'Favoriten pflegt das Büro.' : e.message;

/** `ohneKopf`: in Einstellungen → «Material-Schnellwahl» (T-70) steht der Titel schon an der Gruppe. */
export function MaterialFavoriten({ ohneKopf = false }: { ohneKopf?: boolean }) {
  const [liste, setListe] = useState<Favorit[] | null>(null);
  const [neu, setNeu] = useState('');
  const [fehler, setFehler] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const [bearbeitet, setBearbeitet] = useState<{ id: string; text: string } | null>(null);

  const laden = useCallback(async () => {
    if (!supabase) return;
    try { setListe(await favoritenLaden(supabase)); } catch (e) { setFehler(meldung(e as { message: string })); setListe([]); }
  }, []);
  useEffect(() => { void laden(); }, [laden]);

  async function los(f: () => Promise<{ error: { code?: string; message: string } | null }[]>) {
    if (!supabase || laeuft) return;
    setLaeuft(true);
    setFehler('');
    const erg = await f();
    const e = erg.find((x) => x.error)?.error;
    if (e) setFehler(meldung(e));
    await laden();
    setLaeuft(false);
  }

  const hinzufuegen = () => los(async () => {
    const b = textBereinigen(neu, MAX_FAVORIT);
    if (!b) return [];
    const hoechste = Math.max(0, ...(liste ?? []).map((f) => f.reihenfolge));
    const r = await supabase!.from('material_favorit').insert({ bezeichnung: b, reihenfolge: hoechste + 10 });
    if (!r.error) setNeu('');
    return [r];
  });

  const nummerieren = (n: { id: string; reihenfolge: number }[]) => los(async () => {
    const alt = new Map((liste ?? []).map((f) => [f.id, f.reihenfolge] as const));
    const geaendert = n.filter((x) => alt.get(x.id) !== x.reihenfolge);
    // Sofort zeigen, dann speichern
    setListe((l) => favoritenSortieren((l ?? []).map((f) => ({ ...f, reihenfolge: n.find((x) => x.id === f.id)?.reihenfolge ?? f.reihenfolge }))));
    return Promise.all(geaendert.map((x) => supabase!.from('material_favorit').update({ reihenfolge: x.reihenfolge }).eq('id', x.id)));
  });

  const umbenennen = (id: string, text: string) => los(async () => {
    const b = textBereinigen(text, MAX_FAVORIT);
    setBearbeitet(null);
    if (!b) return [];
    return [await supabase!.from('material_favorit').update({ bezeichnung: b }).eq('id', id)];
  });

  const entfernen = (id: string) => los(async () => [await supabase!.from('material_favorit').delete().eq('id', id)]);

  return (
    <div className="space-y-4">
      {!ohneKopf && <div>
        <h2 className="text-lg font-semibold">Material — Favoriten</h2>
        <p className="mt-0.5 text-sm text-ink3">Was die Teams oft brauchen. Der Chefmonteur tippt es in der Materialliste an, statt es zu schreiben — in dieser Reihenfolge.</p>
      </div>}

      <form className="flex items-center gap-2 sm:max-w-md" onSubmit={(e) => { e.preventDefault(); void hinzufuegen(); }}>
        <input value={neu} onChange={(e) => setNeu(e.target.value)} maxLength={MAX_FAVORIT} placeholder="z. B. Rahmen 2.0 m" aria-label="Neuer Favorit" className="field min-w-0 flex-1" />
        <button type="submit" disabled={laeuft || !neu.trim()} className="btn-ghost inline-flex items-center gap-1.5 text-sm font-semibold"><Plus size={15} aria-hidden="true" />Hinzufügen</button>
      </form>

      {fehler && <p className="text-sm font-semibold text-accent-deep" role="alert">{fehler}</p>}

      {liste === null ? (
        <p className="text-sm text-ink3">Lädt …</p>
      ) : liste.length === 0 ? (
        <p className="card text-sm text-ink3 sm:max-w-xl">Noch keine Favoriten. Die Teams können trotzdem alles frei eintippen.</p>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 sm:max-w-xl xl:max-w-none">
            <p className="text-xs text-ink3">{liste.length} Favorit{liste.length === 1 ? '' : 'en'}</p>
            <button type="button" disabled={laeuft} onClick={() => void nummerieren(alphabetisch(liste))} className="btn-ghost text-xs">Alphabetisch ordnen</button>
          </div>
          {/* Ab 1280 px (T-49) in Spalten, von oben nach unten nummeriert — eine 600-px-Liste liess die Seite leer */}
          <ul className="card divide-y divide-line/70 p-0 sm:max-w-xl xl:max-w-none xl:columns-2 xl:gap-0 xl:divide-y-0 3xl:columns-3">
            {liste.map((f, i) => (
              <li key={f.id} className="flex items-center gap-2 px-3 py-1.5 xl:break-inside-avoid xl:border-b xl:border-line/70">
                <span className="w-6 shrink-0 text-right font-mono text-xs tabular-nums text-ink3">{i + 1}</span>
                {bearbeitet?.id === f.id ? (
                  <form className="flex min-w-0 flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); void umbenennen(f.id, bearbeitet.text); }}>
                    <input value={bearbeitet.text} autoFocus maxLength={MAX_FAVORIT} onChange={(e) => setBearbeitet({ id: f.id, text: e.target.value })}
                      onKeyDown={(e) => { if (e.key === 'Escape') setBearbeitet(null); }} aria-label="Bezeichnung" className="field min-w-0 flex-1 py-1.5" />
                    <button type="submit" className="btn-ghost text-xs font-semibold">Speichern</button>
                  </form>
                ) : (
                  <button type="button" onClick={() => setBearbeitet({ id: f.id, text: f.bezeichnung })} className="min-w-0 flex-1 truncate py-1.5 text-left text-[15px]" title="Umbenennen"><Daten>{f.bezeichnung}</Daten></button>
                )}
                <span className="flex shrink-0 items-center">
                  <button type="button" disabled={laeuft || i === 0} onClick={() => void nummerieren(verschieben(liste, f.id, -1))} className="grid h-8 w-8 place-items-center rounded-klein text-ink3 hover:bg-surface-2 hover:text-ink disabled:opacity-30" aria-label={`${f.bezeichnung} nach oben`}><ArrowUp size={15} aria-hidden="true" /></button>
                  <button type="button" disabled={laeuft || i === liste.length - 1} onClick={() => void nummerieren(verschieben(liste, f.id, 1))} className="grid h-8 w-8 place-items-center rounded-klein text-ink3 hover:bg-surface-2 hover:text-ink disabled:opacity-30" aria-label={`${f.bezeichnung} nach unten`}><ArrowDown size={15} aria-hidden="true" /></button>
                  <button type="button" disabled={laeuft} onClick={() => void entfernen(f.id)} className="grid h-8 w-8 place-items-center rounded-klein text-ink3 hover:bg-surface-2 hover:text-accent-deep" aria-label={`${f.bezeichnung} entfernen`}><X size={15} aria-hidden="true" /></button>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
