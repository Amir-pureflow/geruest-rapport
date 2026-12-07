/**
 * Vorschau eines Regierapports — nichts wird gespeichert, bis der Bauführer «Als Entwurf speichern» drückt.
 * Aufruf: /regie/neu?meldung=<tagesmeldung_id> (aus der Wochenübersicht, gelbe Karte).
 * Gibt es zur Meldung schon einen Rapport, geht es direkt dorthin.
 */
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Shell } from '../ui/Shell';
import { FotoGalerie } from '../ui/FotoGalerie';
import { supabase } from '../lib/supabase';
import { formatChf, rundTotal, tarifHinweis } from '../lib/tarif';
import { ausIso, iso, lang } from '../lib/datum';
import { positionenAusEintraegen, regierapportAnlegen, summe, vorhandenerRapport, type RegiePosition } from '../lib/regie';
import { Daten } from '../ui/Daten';

interface Meldung {
  id: string;
  datum: string;
  abweichung_typ: string | null;
  wer_hats_gewollt: string | null;
  transkript: string | null;
  audio_sekunden: number | null;
  team: { id: string; bezeichnung: string; chefmonteur: { name: string } | null } | null;
  baustelle: { id: string; konto_nr: string; bezeichnung: string | null } | null;
  zeiteintrag: { normal_min: number; ueber_min: number; mitarbeiter: { name: string; funktion: string } | null }[];
  foto: { id: string; pfad: string }[];
}

const ABWEICHUNG_TEXT: Record<string, string> = { zusaetzlich: 'zusätzliche Arbeit', warten: 'Wartezeit', kaputt: 'etwas kaputt', laenger: 'länger gearbeitet' };
const WER_TEXT: Record<string, string> = { kunde: 'der Kunde wollte es', chef: 'der Chef wollte es', niemand: 'niemand hat es verlangt' };

function tagKurz(isoDatum: string): string {
  return lang(ausIso(isoDatum));
}

export function RegieVorschau() {
  const navigiere = useNavigate();
  /** SGUV-Liste läuft ab? Wie im Entwurf (RegieDetail) — die Vorschau rechnet mit denselben Ansätzen. */
  const tarifWarnung = useMemo(() => tarifHinweis(iso(new Date())), []);
  const meldungId = new URLSearchParams(window.location.search).get('meldung');
  // Überstunden am normalen Tag: nur die Mehrzeit ist Regie, nicht der ganze Tag
  const nurUeber = new URLSearchParams(window.location.search).get('nur') === 'ueber';
  const [meldung, setMeldung] = useState<Meldung | null>(null);
  const [auftragId, setAuftragId] = useState<string | null>(null);
  const [positionen, setPositionen] = useState<RegiePosition[]>([]);
  const [zustand, setZustand] = useState<'laedt' | 'bereit' | 'speichert' | 'fehler'>('laedt');
  const [fehler, setFehler] = useState('');

  useEffect(() => {
    if (!supabase || !meldungId) { setZustand('fehler'); setFehler('Keine Meldung angegeben.'); return; }
    const c = supabase;
    void (async () => {
      // Schon ein Rapport da? Dann keine Vorschau, sondern der echte.
      const schon = await vorhandenerRapport(c, meldungId);
      if (schon) { navigiere(`/regie/${schon}`, { replace: true }); return; }
      const { data, error } = await c
        .from('tagesmeldung')
        .select('id,datum,abweichung_typ,wer_hats_gewollt,transkript,audio_sekunden,team:team_id(id,bezeichnung,chefmonteur:chefmonteur_id(name)),baustelle:baustelle_id(id,konto_nr,bezeichnung),zeiteintrag(normal_min,ueber_min,mitarbeiter:mitarbeiter_id(name,funktion)),foto(id,pfad)')
        .eq('id', meldungId)
        .single();
      if (error || !data) { setZustand('fehler'); setFehler('Meldung nicht gefunden.'); return; }
      const m = data as unknown as Meldung;
      setMeldung(m);
      setPositionen(positionenAusEintraegen(m.zeiteintrag.filter((z) => !nurUeber || z.ueber_min > 0).map((z) => ({ normal_min: nurUeber ? z.ueber_min : z.normal_min, ueber_min: nurUeber ? 0 : z.ueber_min, mitarbeiter: z.mitarbeiter ?? { name: '?', funktion: 'monteur' } }))));
      if (m.baustelle) {
        const { data: a } = await c.from('zusatzauftrag_stand').select('id').eq('baustelle_id', m.baustelle.id).in('stand', ['bestellt', 'gemeldet']).order('bestellt_am').limit(1);
        setAuftragId(a && a.length > 0 ? a[0].id : null);
      }
      setZustand('bereit');
    })();
  }, [meldungId, navigiere]);

  async function speichern() {
    if (!supabase || !meldung?.baustelle) return;
    setZustand('speichert');
    setFehler('');
    const erg = await regierapportAnlegen(supabase, { meldungId: meldung.id, baustelleId: meldung.baustelle.id, zusatzauftragId: auftragId, positionen });
    if ('fehler' in erg) { setZustand('bereit'); setFehler(erg.fehler); return; }
    navigiere(`/regie/${erg.id}`, { replace: true });
  }

  const zurueck = meldung?.team ? `/cockpit?woche=${meldung.datum}&tag=${meldung.datum}&team=${meldung.team.id}&meldung=${meldung.id}` : '/cockpit';

  return (
    <Shell zurueck schmal>
      {tarifWarnung && (
        <p className={'mb-4 rounded-xl px-4 py-3 text-sm ' + (tarifWarnung.art === 'abgelaufen' ? 'bg-accent-soft text-accent-deep' : 'bg-amber-soft text-ink')} role="status">
          {tarifWarnung.text}
        </p>
      )}
      <div className="space-y-5">
        <header>
          <p className="lbl mb-1">Regierapport · Vorschau</p>
          <h1 className="font-display text-2xl font-semibold"><Daten>{meldung?.baustelle?.bezeichnung ?? (zustand === 'laedt' ? 'Lädt …' : '—')}</Daten></h1>
          {meldung?.baustelle && <p className="mt-1 text-sm text-ink3"><span className="knr">{meldung.baustelle.konto_nr}</span> · noch nicht gespeichert</p>}
        </header>

        {/* Auch ein Fehler beim Speichern (Zustand wieder «bereit») muss sichtbar sein — vorher stand er nirgends */}
        {fehler && <div className="card border-accent/40 bg-accent-soft text-sm">{zustand === 'fehler' ? fehler : 'Nicht gespeichert: ' + fehler}</div>}

        {meldung && (
          <>
            <section className="card space-y-1.5 text-sm">
              <p className="lbl mb-0">Grundlage</p>
              <p>
                <strong>Tagesmeldung {tagKurz(meldung.datum)}</strong>
                {meldung.team && <> · <Daten>{meldung.team.bezeichnung}</Daten><Daten>{meldung.team.chefmonteur ? ` (${meldung.team.chefmonteur.name})` : ''}</Daten></>}
              </p>
              <p className="text-ink2">
                Team meldet: <strong>{nurUeber || !meldung.abweichung_typ ? 'Überstunden (nur die Mehrzeit wird vorgerechnet)' : ABWEICHUNG_TEXT[meldung.abweichung_typ ?? ''] ?? '—'}</strong>
                {meldung.wer_hats_gewollt && <> · {WER_TEXT[meldung.wer_hats_gewollt] ?? meldung.wer_hats_gewollt}</>}
              </p>
              {meldung.transkript && <p className="rounded-mittel bg-ground px-3 py-2 italic text-ink2">«<Daten>{meldung.transkript}</Daten>»</p>}
              {meldung.foto.length > 0 && <FotoGalerie pfade={meldung.foto.map((f) => f.pfad)} klein />}
            </section>

            <section className="card">
              <p className="lbl">So würde der Rapport aussehen · SGUV 2026/27</p>
              <div className="divide-y divide-line">
                {positionen.map((p, i) => (
                  <div key={i} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                    <span><Daten>{p.bezeichnung}</Daten></span>
                    <span className="font-mono tabular-nums">{formatChf(p.betrag_rappen)}</span>
                  </div>
                ))}
              </div>
              {/* Total auf 5 Rappen wie im Entwurf, im PDF und in der Datenbank (rund5 / regie_rund5, 0056) — vorher stand hier
                  die ungerundete Summe und der gespeicherte Entwurf zeigte danach einen anderen Betrag */}
              {rundTotal(summe(positionen)) !== summe(positionen) && (
                <div className="mt-2 flex items-center justify-between text-sm text-ink3">
                  <span>Rundung auf 5 Rappen</span>
                  <span className="font-mono tabular-nums">{formatChf(rundTotal(summe(positionen)) - summe(positionen))}</span>
                </div>
              )}
              <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
                <span className="font-display font-semibold">Total</span>
                <span className="whitespace-nowrap font-mono text-xl font-semibold tabular-nums tracking-[-0.01em] text-ink">{formatChf(rundTotal(summe(positionen)))}</span>
              </div>
              <p className="mt-1 text-[11px] text-ink3">
                Lieferwagen, Etappenzuschlag und Materialmiete kommen im Entwurf dazu, Stunden lassen sich dort anpassen.
              </p>
            </section>

            <button type="button" className="cta" disabled={zustand !== 'bereit'} onClick={() => void speichern()}>
              {zustand === 'speichert' ? 'Speichert …' : 'Als Entwurf speichern'}
            </button>
            <Link to={zurueck} className="btn-ghost block w-full text-center">Nur anschauen — zurück zur Woche</Link>
            <p className="text-center text-[11px] text-ink3">Solange du nicht speicherst, entsteht kein Rapport.</p>
          </>
        )}
      </div>
    </Shell>
  );
}
