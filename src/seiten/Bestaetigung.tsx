import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Marke, Wortmarke } from '../ui/Shell';
import { supabaseUrl } from '../lib/supabase';
import { formatChf } from '../lib/tarif';
import { landAusAntwort } from '../lib/land';
import { ausIso, lang } from '../lib/datum';
import { kundenAntwort } from '../lib/kundenlink';
import { Unterschrift } from '../ui/Unterschrift';
import { NAME_MAX, fehltNoch, nameBereinigen, namePruefen, zeitCh } from '../lib/unterschrift';
import { Daten } from '../ui/Daten';

/**
 * Kundenlink — kein Login, kein Konto, kein App-Rahmen.
 * Spricht direkt mit der Edge Function `bestaetigung` (Token-Auth).
 *
 * Unterschrift (T-8, 0062): Ob sie verlangt ist, sagt die Edge Function (`unterschrift_verlangt`, aus der Firma des
 * Rapports) — nicht der Schalter der App, der gilt für den nicht angemeldeten Kunden nicht. Ohne: Klick wie bisher.
 */

interface Daten {
  status: string;
  betrag_rappen: number | null;
  /** Differenz zur Rundung auf 5 Rappen (Total − Summe der Zeilen) */
  rundung_rappen?: number;
  versendet_am: string | null;
  frist_bis: string | null;
  bezeichnung: string | null;
  konto_nr: string | null;
  datum: string | null;
  beschrieb: string | null;
  positionen: { bezeichnung: string; betrag_rappen: number }[];
  fotos: string[];
  nummer?: string | null;
  pdf_url?: string | null;
  /** Firma des Rapports hat Regie + Zusatzfunktion Unterschrift (0061/0062) */
  unterschrift_verlangt?: boolean;
  /** Nach der Bestätigung: Name in Druckschrift, Zeitpunkt */
  unterschrieben_von?: string | null;
  bestaetigt_am?: string | null;
  /** Land der Firma des Rapports (0075, T-54): DE = Stundenlohnzettel, Euro. Fehlt es (alte Function), gilt CH. */
  land?: string;
}

type Zustand = 'laedt' | 'fehler' | 'offen' | 'bestaetigen_frage' | 'rueckfrage_text' | 'fertig';

export function Bestaetigung() {
  const { token } = useParams();
  const [zustand, setZustand] = useState<Zustand>('laedt');
  const [daten, setDaten] = useState<Daten | null>(null);
  const [meldung, setMeldung] = useState('');
  /** Fehler beim Senden — bleibt beim Formular stehen, damit man es nochmals versuchen kann */
  const [sendeFehler, setSendeFehler] = useState('');
  const [kommentar, setKommentar] = useState('');
  const [sendet, setSendet] = useState(false);
  // Unterschrift: PNG (null = leer/zu kurz) und Name in Druckschrift
  const [unterschrift, setUnterschrift] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [nameBeruehrt, setNameBeruehrt] = useState(false);
  /** Wer hat wann unterschrieben — für die Zeile unter «Besten Dank» */
  const [unterschrieben, setUnterschrieben] = useState<{ von: string; am: string | null } | null>(null);

  const basis = supabaseUrl ? `${supabaseUrl}/functions/v1/bestaetigung` : null;

  useEffect(() => {
    if (!basis || !token) {
      setZustand('fehler');
      setMeldung('Link unvollständig.');
      return;
    }
    void fetch(`${basis}?token=${encodeURIComponent(token)}`)
      .then(async (r) => {
        const j = (await r.json()) as Daten & { fehler?: string };
        // Begriffe und Beträge nach dem Land der Firma des Rapports — nicht nach dem Gerät (T-54). Auch bei 410/409
        // steht es in der Antwort (E-49); fehlt es (404, Netz), bleibt das Land, wie es ist — nie blind auf CH
        landAusAntwort(j);
        if (!r.ok) {
          setZustand('fehler');
          setMeldung(j.fehler ?? 'Dieser Link ist ungültig.');
          return;
        }
        if (j.status === 'entwurf') {
          // Das Büro überarbeitet den Rapport — keine Zwischenstände zeigen (Prüfung 28.11.2026)
          setZustand('fehler');
          setMeldung('Dieser Regierapport wird gerade überarbeitet. Sie erhalten ihn neu per Mail.');
          return;
        }
        setDaten(j);
        setZustand(j.status === 'bestaetigt' ? 'fertig' : 'offen');
        if (j.status === 'bestaetigt') setMeldung('Dieser Regierapport wurde bereits bestätigt. Vielen Dank!');
        if (j.status === 'bestaetigt' && j.unterschrieben_von) setUnterschrieben({ von: j.unterschrieben_von, am: j.bestaetigt_am ?? null });
      })
      .catch(() => {
        setZustand('fehler');
        setMeldung('Verbindung fehlgeschlagen — bitte später nochmals versuchen.');
      });
  }, [basis, token]);

  const mitUnterschrift = !!daten?.unterschrift_verlangt;

  async function antworten(aktion: 'bestaetigt' | 'rueckfrage') {
    if (!basis || !token) return;
    const signiert = aktion === 'bestaetigt' && mitUnterschrift;
    if (signiert && (!unterschrift || namePruefen(name))) return;
    setSendet(true);
    setSendeFehler('');
    const r = await fetch(basis, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token, aktion, kommentar: kommentar.trim() || undefined,
        ...(signiert ? { name: nameBereinigen(name), unterschrift } : {}),
      }),
    }).catch(() => null);
    const body: unknown = r ? await r.json().catch(() => null) : null;
    landAusAntwort(body);
    setSendet(false);
    // Abgelaufen (410), zurück auf Entwurf (409) oder ungültig (404): nochmals senden hilft nicht — den Grund der Function
    // zeigen und die Knöpfe wegnehmen (T-4). Rückfrage zu einem inzwischen bestätigten Rapport: die Function antwortet
    // «bestaetigt» und speichert nichts — dann nicht «Rückfrage angekommen» sagen (T-6, Einwand E-1). lib/kundenlink.ts
    const e = kundenAntwort(r ? r.status : null, body, aktion);
    if (e.art === 'nochmals') {
      // Abgelehnte Unterschrift (400 mit `feld`, T-8): der Server sagt genau, was fehlt
      const b = (body ?? {}) as { fehler?: unknown; feld?: unknown };
      setSendeFehler(r?.status === 400 && b.feld && typeof b.fehler === 'string' ? b.fehler : e.meldung);
      return;
    }
    // Name nur zeigen, wenn der Server die Unterschrift wirklich gespeichert hat (nicht bei «war schon bestätigt»)
    const von = (body as { unterschrieben_von?: unknown } | null)?.unterschrieben_von;
    if (e.art === 'fertig' && signiert && typeof von === 'string') setUnterschrieben({ von, am: new Date().toISOString() });
    setZustand(e.art === 'fertig' ? 'fertig' : 'fehler');
    setMeldung(e.meldung);
  }

  const rueckfrageBereit = kommentar.trim().length > 0;
  const fehlt = mitUnterschrift ? fehltNoch(unterschrift ? 'gueltig' : 'leer', name) : [];
  const nameFehler = nameBeruehrt && name.trim() ? namePruefen(name) : null;

  return (
    <div className="min-h-screen">
      <header className="appbar">
        <div className="mx-auto flex h-14 max-w-md items-center justify-between px-5">
          {/* Kein «Zur App»: der Kunde hat kein Konto (Prüfung 28.11.2026) */}
          <span className="flex items-center gap-2.5"><Marke /><Wortmarke /></span>
        </div>
      </header>
      <main className="mx-auto max-w-md px-5 py-8 space-y-5">
        {zustand === 'laedt' && <div className="card text-sm text-ink3">Lädt …</div>}

        {zustand === 'fehler' && (
          <div className="card border-accent/40 bg-accent-soft text-sm">{meldung}</div>
        )}

        {daten && zustand !== 'laedt' && zustand !== 'fehler' && (
          <>
            <header>
              <p className="lbl mb-1">Regierapport</p>
              {/* text-balance (21.10.2026): sonst stand die Hausnummer allein auf der zweiten Zeile («…Lorrainestrasse» / «18») */}
              <h1 data-daten="" className="font-display text-2xl font-semibold text-balance">{daten.bezeichnung ?? '—'}</h1>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink3">
                {daten.konto_nr && <span className="knr">{daten.konto_nr}</span>}
                {daten.betrag_rappen != null && (
                  <span className="font-mono font-semibold text-ink">
                    {formatChf(daten.betrag_rappen)}
                  </span>
                )}
                {daten.frist_bis && zustand !== 'fertig' && <span>· Frist bis {lang(ausIso(daten.frist_bis))}</span>}
              </p>
              {daten.datum && <p className="mt-2 text-sm text-ink2">Zusatzarbeit vom {lang(ausIso(daten.datum))}.</p>}
            </header>

            {daten.beschrieb && (
              <section className="card">
                <p className="lbl">Was gemacht wurde</p>
                <p data-daten="" className="whitespace-pre-line text-sm text-ink2">{daten.beschrieb}</p>
              </section>
            )}

            {(daten.positionen?.length ?? 0) > 0 && (
              <section className="card">
                <p className="lbl">Positionen</p>
                <div className="divide-y divide-line">
                  {daten.positionen.map((p, i) => (
                    <div key={i} className="flex items-center justify-between gap-2 py-1.5 text-sm">
                      <span><Daten>{p.bezeichnung}</Daten></span>
                      <span className="font-mono tabular-nums">{formatChf(p.betrag_rappen)}</span>
                    </div>
                  ))}
                </div>
                {!!daten.rundung_rappen && (
                  <div className="flex items-center justify-between gap-2 py-1.5 text-sm text-ink3">
                    <span>Rundung</span>
                    <span className="font-mono tabular-nums">{formatChf(daten.rundung_rappen)}</span>
                  </div>
                )}
                {daten.betrag_rappen != null && (
                  <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
                    <span className="font-display font-semibold">Total</span>
                    <span className="whitespace-nowrap font-mono text-lg font-semibold tabular-nums text-ink">{formatChf(daten.betrag_rappen)}</span>
                  </div>
                )}
                <p className="mt-2 text-[11px] text-ink3">Verbindlich ist das Dokument, das Ihnen per Mail zugestellt wurde.</p>
              </section>
            )}

            {daten.pdf_url && (
              <a href={daten.pdf_url} target="_blank" rel="noreferrer" className="btn-ghost flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="min-w-0 text-left">Regierapport {daten.nummer ?? ''} als PDF</span>
                {/* nowrap (21.10.2026): am Handy stand das «›» allein unter «herunterladen» */}
                <span className="shrink-0 whitespace-nowrap text-ink3">herunterladen ›</span>
              </a>
            )}
            {(daten.fotos?.length ?? 0) > 0 && (
              <section className="card">
                <p className="lbl">Fotos von der Baustelle · {daten.fotos.length}</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {daten.fotos.map((u, i) => (
                    <a key={i} href={u} target="_blank" rel="noreferrer" className="block aspect-square overflow-hidden rounded-klein border border-line bg-ground">
                      <img src={u} alt={`Foto ${i + 1}`} className="h-full w-full object-cover" loading="lazy" />
                    </a>
                  ))}
                </div>
              </section>
            )}

            {zustand === 'offen' && (
              <div className="grid grid-cols-2 gap-3">
                <button type="button" onClick={() => { setSendeFehler(''); setUnterschrift(null); setZustand('bestaetigen_frage'); }} className="cta cta-good">
                  Bestätigen
                </button>
                <button
                  type="button"
                  onClick={() => { setSendeFehler(''); setZustand('rueckfrage_text'); }}
                  className="rounded-xl border border-line-strong bg-surface py-4 font-display font-semibold text-ink2 hover:border-ink3"
                >
                  Rückfrage
                </button>
              </div>
            )}

            {zustand === 'bestaetigen_frage' && !mitUnterschrift && (
              <div className="card space-y-3 p-5">
                <p className="font-display text-lg font-semibold">
                  Regie{daten.betrag_rappen != null ? ` über ${formatChf(daten.betrag_rappen)}` : ''} bestätigen?
                </p>
                <p className="text-sm text-ink2">Mit der Bestätigung anerkennen Sie die aufgeführte Zusatzarbeit.</p>
                <button type="button" disabled={sendet} onClick={() => void antworten('bestaetigt')} className="cta cta-good">
                  {sendet ? 'Sendet …' : sendeFehler ? 'Nochmals senden' : 'Ja, bestätigen'}
                </button>
                {sendeFehler && <p className="text-sm font-semibold text-accent-deep">{sendeFehler}</p>}
                <button type="button" onClick={() => { setSendeFehler(''); setZustand('offen'); }} className="btn-ghost w-full">
                  Zurück
                </button>
              </div>
            )}

            {/* Mit Unterschrift (0062): Feld + Name in Druckschrift, «Bestätigen» erst, wenn beides da ist */}
            {zustand === 'bestaetigen_frage' && mitUnterschrift && (
              <form
                className="card space-y-4 p-5"
                onSubmit={(e) => { e.preventDefault(); void antworten('bestaetigt'); }}
                noValidate
              >
                <div>
                  <p className="font-display text-lg font-semibold">
                    Regie{daten.betrag_rappen != null ? ` über ${formatChf(daten.betrag_rappen)}` : ''} unterschreiben
                  </p>
                  <p className="mt-1 text-sm text-ink2">Mit Ihrer Unterschrift anerkennen Sie die aufgeführte Zusatzarbeit.</p>
                </div>
                <Unterschrift
                  beschriftung="Ihre Unterschrift"
                  hinweis="Mit dem Finger, einem Stift oder der Maus ins Feld schreiben. «Löschen» fängt neu an."
                  onChange={(png) => { setUnterschrift(png); setSendeFehler(''); }}
                  deaktiviert={sendet}
                />
                <div>
                  <label className="lbl" htmlFor="unterschrift-name">Name in Druckschrift</label>
                  <input
                    id="unterschrift-name"
                    type="text"
                    value={name}
                    onChange={(e) => { setName(e.target.value); setSendeFehler(''); }}
                    onBlur={() => setNameBeruehrt(true)}
                    maxLength={NAME_MAX}
                    autoComplete="name"
                    autoCapitalize="words"
                    spellCheck={false}
                    enterKeyHint="done"
                    required
                    aria-required="true"
                    aria-invalid={nameFehler ? true : undefined}
                    aria-describedby={nameFehler ? 'unterschrift-name-fehler' : undefined}
                    placeholder="Vorname Nachname"
                    className="field"
                  />
                  {nameFehler && <p id="unterschrift-name-fehler" className="mt-1 text-xs font-semibold text-amber-deep">{nameFehler}</p>}
                </div>
                <button type="submit" disabled={sendet || fehlt.length > 0} className="cta cta-good disabled:opacity-50">
                  {sendet ? 'Sendet …' : sendeFehler ? 'Nochmals senden' : 'Unterschreiben und bestätigen'}
                </button>
                {fehlt.length > 0 && !sendet && (
                  <p className="text-center text-xs text-ink3" aria-live="polite">Es fehlt noch: {fehlt.join(' und ')}.</p>
                )}
                {sendeFehler && <p className="text-sm font-semibold text-accent-deep" role="alert">{sendeFehler}</p>}
                <button type="button" onClick={() => { setSendeFehler(''); setZustand('offen'); }} className="btn-ghost w-full">
                  Zurück
                </button>
              </form>
            )}

            {zustand === 'rueckfrage_text' && (
              <div className="card space-y-3 p-5">
                <label className="lbl" htmlFor="rueckfrage">Ihre Rückfrage</label>
                <textarea
                  id="rueckfrage"
                  value={kommentar}
                  onChange={(e) => setKommentar(e.target.value)}
                  rows={3}
                  placeholder="Was möchten Sie klären?"
                  className="field resize-none"
                />
                <button
                  type="button"
                  disabled={sendet || !rueckfrageBereit}
                  onClick={() => void antworten('rueckfrage')}
                  className="cta disabled:opacity-50"
                >
                  {sendet ? 'Sendet …' : sendeFehler ? 'Nochmals senden' : 'Rückfrage senden'}
                </button>
                {sendeFehler && <p className="text-sm font-semibold text-accent-deep">{sendeFehler}</p>}
                <button type="button" onClick={() => { setSendeFehler(''); setZustand('offen'); }} className="btn-ghost w-full">
                  Zurück
                </button>
              </div>
            )}

            {zustand === 'fertig' && (
              <div className="card border-good/40 bg-good-soft">
                <p className="font-display font-semibold text-good-deep">{meldung}</p>
                {unterschrieben && (
                  <p className="mt-1 text-sm text-good-deep">
                    Unterschrieben von <strong className="font-semibold">{unterschrieben.von}</strong>
                    {unterschrieben.am && <> · <span className="whitespace-nowrap">{zeitCh(unterschrieben.am)} Uhr</span></>}
                  </p>
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
