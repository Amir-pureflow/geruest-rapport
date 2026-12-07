import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Marke, Wortmarke } from '../ui/Shell';
import { supabaseUrl } from '../lib/supabase';
import { lang } from '../lib/datum';
import { terminText } from '../lib/termin';
import { nachtragAntwort, type NachtragAktion } from '../lib/nachtraglink';
import { Unterschrift } from '../ui/Unterschrift';
import { NAME_MAX, fehltNoch, nameBereinigen, namePruefen, zeitCh } from '../lib/unterschrift';
import { Daten } from '../ui/Daten';

/**
 * Kundenlink zum Nachtrag (/n/:token, T-9) — kein Login, kein Konto, kein App-Rahmen. Gleiches Aussehen wie der
 * Regierapport-Link (Bestaetigung.tsx). Spricht direkt mit der Edge Function `nachtrag` (Token).
 *
 * Der Kunde liest, was er beim Büro zusätzlich bestellt hat, und unterschreibt es VOR der Arbeit — oder meldet
 * «Nicht so — bitte melden» mit einem Satz. Es gibt keinen Preis.
 */

interface Daten {
  status: 'offen' | 'unterschrieben' | 'abgelehnt' | 'entwurf';
  /** Versandzeit — wird beim Unterschreiben mitgeschickt (wurde inzwischen neu gesendet → 409) */
  fassung: string | null;
  firma: string | null;
  baustelle: string | null;
  konto_nr: string | null;
  adresse: string | null;
  taetigkeit: string;
  text: string | null;
  besteller_name: string | null;
  besteller_rolle: string | null;
  kanal: string | null;
  bestellt_am: string | null;
  geplant_fuer: string | null;
  /** T-25 (0069): letzter Tag bei mehreren Tagen — fehlt bei älterem Server */
  geplant_bis?: string | null;
  unterschrieben_von: string | null;
  unterschrieben_am: string | null;
  abgelehnt_am: string | null;
  ablehnung_text: string | null;
  pdf_url: string | null;
}

type Zustand = 'laedt' | 'fehler' | 'offen' | 'nicht_so' | 'unterschrieben' | 'abgelehnt';

const KANAL: Record<string, string> = { telefon: 'telefonisch', mail: 'per Mail', vor_ort: 'vor Ort' };

export function NachtragLink() {
  const { token } = useParams();
  const [zustand, setZustand] = useState<Zustand>('laedt');
  const [daten, setDaten] = useState<Daten | null>(null);
  const [meldung, setMeldung] = useState('');
  const [sendeFehler, setSendeFehler] = useState('');
  const [sendet, setSendet] = useState(false);
  const [unterschrift, setUnterschrift] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [nameBeruehrt, setNameBeruehrt] = useState(false);
  const [text, setText] = useState('');
  const [unterschrieben, setUnterschrieben] = useState<{ von: string; am: string | null } | null>(null);

  const basis = supabaseUrl ? `${supabaseUrl}/functions/v1/nachtrag` : null;

  useEffect(() => {
    if (!basis || !token) {
      setZustand('fehler');
      setMeldung('Link unvollständig.');
      return;
    }
    void fetch(`${basis}?token=${encodeURIComponent(token)}`)
      .then(async (r) => {
        const j = (await r.json()) as Daten & { fehler?: string };
        if (!r.ok) {
          setZustand('fehler');
          setMeldung(j.fehler ?? 'Dieser Link ist ungültig.');
          return;
        }
        setDaten(j);
        if (j.status === 'unterschrieben') {
          setZustand('unterschrieben');
          setMeldung('Dieser Nachtrag ist unterschrieben. Vielen Dank!');
          if (j.unterschrieben_von) setUnterschrieben({ von: j.unterschrieben_von, am: j.unterschrieben_am });
        } else if (j.status === 'abgelehnt') {
          setZustand('abgelehnt');
          setMeldung('Sie haben uns zurückgemeldet, dass etwas nicht stimmt. Wir melden uns bei Ihnen.');
        } else {
          setZustand('offen');
        }
      })
      .catch(() => {
        setZustand('fehler');
        setMeldung('Verbindung fehlgeschlagen — bitte später nochmals versuchen.');
      });
  }, [basis, token]);

  async function senden(aktion: NachtragAktion) {
    if (!basis || !token || !daten) return;
    if (aktion === 'unterschreiben' && (!unterschrift || namePruefen(name))) return;
    if (aktion === 'ablehnen' && !text.trim()) return;
    setSendet(true);
    setSendeFehler('');
    const r = await fetch(basis, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(aktion === 'unterschreiben'
        ? { token, aktion, name: nameBereinigen(name), unterschrift, fassung: daten.fassung }
        : { token, aktion, text: text.trim(), fassung: daten.fassung }),
    }).catch(() => null);
    const body: unknown = r ? await r.json().catch(() => null) : null;
    setSendet(false);
    const e = nachtragAntwort(r ? r.status : null, body, aktion);
    if (e.art === 'nochmals') { setSendeFehler(e.meldung); return; }
    setMeldung(e.meldung);
    if (e.art === 'unterschrieben') {
      if (e.von) setUnterschrieben({ von: e.von, am: e.am });
      setZustand('unterschrieben');
    } else {
      setZustand(e.art === 'abgelehnt' ? 'abgelehnt' : 'fehler');
    }
  }

  const fehlt = fehltNoch(unterschrift ? 'gueltig' : 'leer', name);
  const nameFehler = nameBeruehrt && name.trim() ? namePruefen(name) : null;

  return (
    <div className="min-h-screen">
      <header className="appbar">
        <div className="mx-auto flex h-14 max-w-md items-center justify-between px-5">
          <span className="flex items-center gap-2.5"><Marke /><Wortmarke /></span>
        </div>
      </header>
      <main className="mx-auto max-w-md space-y-5 px-5 py-8">
        {zustand === 'laedt' && <div className="card text-sm text-ink3">Lädt …</div>}

        {zustand === 'fehler' && (
          <div className="card border-accent/40 bg-accent-soft text-sm" role="alert">{meldung}</div>
        )}

        {daten && zustand !== 'laedt' && zustand !== 'fehler' && (
          <>
            <header>
              <p className="lbl mb-1">Nachtrag{daten.firma ? ` · ${daten.firma}` : ''}</p>
              <h1 className="font-display text-2xl font-semibold text-balance"><Daten>{daten.baustelle ?? '—'}</Daten></h1>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink3">
                {daten.konto_nr && <span className="knr">{daten.konto_nr}</span>}
                {daten.adresse && <span className="whitespace-pre-line"><Daten>{daten.adresse.replace(/\n/g, ', ')}</Daten></span>}
              </p>
              {daten.besteller_name && (
                <p className="mt-2 text-sm text-ink2">
                  Bestellt von {daten.besteller_name}{daten.besteller_rolle ? ` (${daten.besteller_rolle})` : ''}
                  {daten.kanal && KANAL[daten.kanal] ? `, ${KANAL[daten.kanal]}` : ''}
                  {daten.bestellt_am ? ` am ${lang(new Date(daten.bestellt_am))}` : ''}.
                </p>
              )}
            </header>

            <section className="card space-y-3">
              <div>
                <p className="lbl">Zusätzliche Arbeit</p>
                <p className="font-display text-lg font-semibold first-letter:uppercase">{daten.taetigkeit}</p>
              </div>
              {daten.text && <p className="whitespace-pre-line text-sm text-ink2">{daten.text}</p>}
              {daten.geplant_fuer && (
                <p className="text-sm text-ink2"><span className="text-ink3">Gewünschter Termin:</span> {terminText(daten.geplant_fuer, daten.geplant_bis)}</p>
              )}
            </section>

            {daten.pdf_url && (
              <a href={daten.pdf_url} target="_blank" rel="noreferrer" className="btn-ghost flex items-center justify-between gap-3 px-4 py-3 text-sm">
                <span className="min-w-0 text-left">Nachtrag als PDF</span>
                <span className="shrink-0 whitespace-nowrap text-ink3">herunterladen ›</span>
              </a>
            )}

            {zustand === 'offen' && (
              <form className="card space-y-4 p-5" onSubmit={(e) => { e.preventDefault(); void senden('unterschreiben'); }} noValidate>
                <div>
                  <p className="font-display text-lg font-semibold">Nachtrag unterschreiben</p>
                  <p className="mt-1 text-sm text-ink2">Mit Ihrer Unterschrift geben Sie die Arbeit frei. Danach planen wir sie ein.</p>
                </div>
                <Unterschrift
                  beschriftung="Ihre Unterschrift"
                  hinweis="Mit dem Finger, einem Stift oder der Maus ins Feld schreiben. «Löschen» fängt neu an."
                  onChange={(png) => { setUnterschrift(png); setSendeFehler(''); }}
                  deaktiviert={sendet}
                />
                <div>
                  <label className="lbl" htmlFor="nachtrag-name">Name in Druckschrift</label>
                  <input
                    id="nachtrag-name"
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
                    aria-describedby={nameFehler ? 'nachtrag-name-fehler' : undefined}
                    placeholder="Vorname Nachname"
                    className="field"
                  />
                  {nameFehler && <p id="nachtrag-name-fehler" className="mt-1 text-xs font-semibold text-amber-deep">{nameFehler}</p>}
                </div>
                <button type="submit" disabled={sendet || fehlt.length > 0} className="cta cta-good disabled:opacity-50">
                  {sendet ? 'Sendet …' : sendeFehler ? 'Nochmals senden' : 'Unterschreiben'}
                </button>
                {fehlt.length > 0 && !sendet && (
                  <p className="text-center text-xs text-ink3" aria-live="polite">Es fehlt noch: {fehlt.join(' und ')}.</p>
                )}
                {sendeFehler && <p className="text-sm font-semibold text-accent-deep" role="alert">{sendeFehler}</p>}
                <button type="button" onClick={() => { setSendeFehler(''); setZustand('nicht_so'); }} className="btn-ghost w-full">
                  Nicht so — bitte melden
                </button>
              </form>
            )}

            {zustand === 'nicht_so' && (
              <div className="card space-y-3 p-5">
                <label className="lbl" htmlFor="nachtrag-text">Was soll anders sein?</label>
                <textarea
                  id="nachtrag-text"
                  value={text}
                  onChange={(e) => { setText(e.target.value); setSendeFehler(''); }}
                  rows={3}
                  maxLength={2000}
                  placeholder="z. B. Bitte nur zwei Felder, nicht drei."
                  className="field resize-none"
                />
                <button type="button" disabled={sendet || !text.trim()} onClick={() => void senden('ablehnen')} className="cta disabled:opacity-50">
                  {sendet ? 'Sendet …' : sendeFehler ? 'Nochmals senden' : 'Rückmeldung senden'}
                </button>
                {sendeFehler && <p className="text-sm font-semibold text-accent-deep" role="alert">{sendeFehler}</p>}
                <button type="button" onClick={() => { setSendeFehler(''); setZustand('offen'); }} className="btn-ghost w-full">
                  Zurück
                </button>
              </div>
            )}

            {zustand === 'unterschrieben' && (
              <div className="card border-good/40 bg-good-soft" role="status">
                <p className="font-display font-semibold text-good-deep">{meldung}</p>
                {unterschrieben && (
                  <p className="mt-1 text-sm text-good-deep">
                    Unterschrieben von <strong className="font-semibold">{unterschrieben.von}</strong>
                    {unterschrieben.am && <> · <span className="whitespace-nowrap">{zeitCh(unterschrieben.am)} Uhr</span></>}
                  </p>
                )}
                {!daten.pdf_url && <p className="mt-1 text-xs text-good-deep">Den unterschriebenen Nachtrag erhalten Sie als PDF per Mail.</p>}
              </div>
            )}

            {zustand === 'abgelehnt' && (
              <div className="card border-amber/40 bg-amber-soft" role="status">
                <p className="font-display font-semibold text-amber-deep">{meldung}</p>
                {(daten.ablehnung_text || text.trim()) && (
                  <p className="mt-1 whitespace-pre-line text-sm text-amber-deep">«{daten.ablehnung_text ?? text.trim()}»</p>
                )}
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
