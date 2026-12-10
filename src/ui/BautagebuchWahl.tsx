/**
 * Bautagebuch (T-69): Wahl von Zeitraum, «Namen ausblenden» und «Fotos mitnehmen» — als Fenster hinter dem Knopf
 * «Bautagebuch» (Verwaltung → Baustellen, Leitstand, Chat) und als Leiste auf der Seite /bautagebuch.
 * Nur mit `funktion('bautagebuch')` (0076) — der Knopf prüft das selbst.
 */
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Download, Eye, NotebookText } from 'lucide-react';
import { Dialog } from './Dialog';
import { Segment } from './Segment';
import { Schalter } from './Schalter';
import { DatumWahl } from './DatumWahl';
import { Daten } from './Daten';
import { funktion, briefkopf } from '../lib/einstellungen';
import { iso, addTage } from '../lib/datum';
import { ZEITRAUM_ARTEN, dateiName, zeitraumFuer, zeitraumText, type ZeitraumArt } from '../lib/bautagebuch';
import {
  BautagebuchFehler, bautagebuchErstellen, bautagebuchPdfErstellen, pdfHerunterladen, wahlAdresse, WAHL_STANDARD, type Wahl,
} from '../lib/bautagebuch_laden';

/** Zeitraum und Schalter — eine Form für Fenster und Seite */
export function BautagebuchOptionen({ wahl, aendern, kompakt = false }: { wahl: Wahl; aendern: (w: Wahl) => void; kompakt?: boolean }) {
  const heute = new Date();
  const z = zeitraumFuer(wahl.art, heute, { von: wahl.von, bis: wahl.bis });
  const art = (a: ZeitraumArt) => {
    // «Von – bis» beginnt mit der laufenden Woche, damit gleich etwas dasteht
    if (a === 'frei' && !wahl.von) { const w = zeitraumFuer('woche', heute); aendern({ ...wahl, art: a, von: w.von, bis: iso(heute) < w.bis ? iso(heute) : w.bis }); return; }
    aendern({ ...wahl, art: a });
  };
  return (
    <div className={kompakt ? 'space-y-3' : 'space-y-4'}>
      <div>
        <span className="lbl">Zeitraum</span>
        {/* Schmal (Seitenleiste, Handy): die Teile füllen jede Zeile, statt ausgefranst umzubrechen */}
        <div className={'max-w-full' + (kompakt ? ' [&_.schiene]:flex! [&_.schiene]:w-full [&_.schiene>button]:grow!' : '')}>
          <Segment label="Zeitraum" wert={wahl.art} aendern={art} optionen={ZEITRAUM_ARTEN.map((a) => ({ wert: a.wert, text: a.text }))} />
        </div>
        {wahl.art === 'frei' ? (
          <div className="mt-2.5 grid grid-cols-2 gap-2.5 sm:max-w-[420px]">
            <DatumWahl label="von" wert={wahl.von ?? ''} aendern={(v) => aendern({ ...wahl, von: v, bis: wahl.bis && wahl.bis < v ? v : wahl.bis })} max={iso(heute)} schnell={false} leerErlaubt={false} />
            <DatumWahl label="bis" wert={wahl.bis ?? ''} aendern={(v) => aendern({ ...wahl, bis: v })} min={wahl.von} max={iso(addTage(heute, 0))} schnell={false} leerErlaubt={false} />
          </div>
        ) : (
          <p className="mt-1.5 text-xs text-ink3">{wahl.art === 'ganz' ? 'Vom ersten bis zum letzten Arbeitstag auf der Baustelle' : zeitraumText(z)}</p>
        )}
      </div>
      <div className={kompakt ? 'grid gap-1' : 'grid gap-1 sm:grid-cols-2'}>
        <Schalter an={wahl.namenAusblenden} aendern={(an) => aendern({ ...wahl, namenAusblenden: an })}
          text={<span><span className="font-medium text-ink">Namen ausblenden</span><span className="block text-xs text-ink3">Namen von Mitarbeitenden und Kundenkontakten werden ersetzt. Freie Texte bitte vor dem Versand kurz prüfen.</span></span>} />
        <Schalter an={wahl.fotos} aendern={(an) => aendern({ ...wahl, fotos: an })}
          text={<span><span className="font-medium text-ink">Fotos mitnehmen</span><span className="block text-xs text-ink3">Aus Rapporten, Chat und Unterlagen</span></span>} />
      </div>
    </div>
  );
}

/** PDF erstellen und herunterladen — mit Fortschritt. Gibt eine Meldung für das Büro zurück. */
export function usePdfErstellen() {
  const [laeuft, setLaeuft] = useState<string | null>(null);
  const [fehler, setFehler] = useState<string | null>(null);
  const [mitteilung, setMitteilung] = useState<string | null>(null);
  const erstellen = async (baustelleId: string, wahl: Wahl) => {
    setFehler(null); setMitteilung(null);
    setLaeuft('Daten werden geladen …');
    try {
      const { bt } = await bautagebuchErstellen(baustelleId, wahl);
      const bk = briefkopf();
      const { bytes, weggelassen } = await bautagebuchPdfErstellen(bt, { ...bk, name: bk.name || bt.erstelltVon || 'Rapporto' }, (f, t) => setLaeuft(`Fotos ${f} von ${t} …`));
      setLaeuft('PDF wird gespeichert …');
      pdfHerunterladen(bytes, dateiName(bt));
      if (weggelassen) setMitteilung(`Im PDF stehen die ersten Fotos; ${weggelassen} weitere sehen Sie in der Vorschau.`);
    } catch (e) {
      setFehler(e instanceof BautagebuchFehler ? e.message : `Das PDF konnte nicht erstellt werden: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setLaeuft(null);
    }
  };
  return { erstellen, laeuft, fehler, mitteilung };
}

/** Fenster: Zeitraum wählen, dann Vorschau oder gleich das PDF */
export function BautagebuchDialog({ baustelle, onSchliessen }: { baustelle: { id: string; name: string }; onSchliessen: () => void }) {
  const [wahl, setWahl] = useState<Wahl>(WAHL_STANDARD);
  const nav = useNavigate();
  const pdf = usePdfErstellen();
  return (
    <Dialog titel="Bautagebuch" untertitel={baustelle.name} icon={NotebookText} onSchliessen={onSchliessen} breit
      fuss={(
        <>
          <button type="button" onClick={() => nav(wahlAdresse(baustelle.id, wahl))} className="btn-ghost inline-flex items-center gap-2">
            <Eye size={16} aria-hidden="true" /> Vorschau ansehen
          </button>
          <button type="button" onClick={() => void pdf.erstellen(baustelle.id, wahl)} disabled={pdf.laeuft !== null} className="cta inline-flex w-auto items-center gap-2 px-5">
            <Download size={16} aria-hidden="true" /> {pdf.laeuft ?? 'PDF herunterladen'}
          </button>
        </>
      )}>
      <p className="mb-4 text-sm leading-snug text-ink2">
        Je Arbeitstag Wetter, Teams mit den gemeldeten Zeiten, Notizen, Fotos und Nachträge — als Beleg für Bauherr und GU. Ohne Beträge.
      </p>
      <BautagebuchOptionen wahl={wahl} aendern={setWahl} />
      {pdf.fehler && <p className="mt-4 rounded-mittel bg-accent-soft px-3 py-2 text-sm text-accent-deep" role="alert">{pdf.fehler}</p>}
      {pdf.mitteilung && <p className="mt-4 rounded-mittel bg-amber-soft px-3 py-2 text-sm text-amber-deep" role="status">{pdf.mitteilung}</p>}
    </Dialog>
  );
}

/** Knopf «Bautagebuch» mit Fenster — erscheint nur, wenn die Zusatzfunktion eingeschaltet ist */
export function BautagebuchKnopf({ baustelle, className, klein = false }: { baustelle: { id: string; name: string }; className?: string; klein?: boolean }) {
  const [offen, setOffen] = useState(false);
  if (!funktion('bautagebuch')) return null;
  return (
    <>
      <button type="button" onClick={(e) => { e.stopPropagation(); setOffen(true); }}
        className={className ?? (klein
          ? 'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold text-ink2 hover:bg-surface-2 hover:text-ink'
          : 'flex w-full items-center gap-2 rounded-mittel bg-surface px-3 py-2 text-sm font-medium text-ink hover:bg-ground')}>
        <NotebookText size={klein ? 14 : 16} className="text-ink3" aria-hidden="true" /> Bautagebuch
        {!klein && <span className="ml-auto text-ink3" aria-hidden="true">›</span>}
      </button>
      {offen && <BautagebuchDialog baustelle={baustelle} onSchliessen={() => setOffen(false)} />}
    </>
  );
}

/** Name einer Baustelle für Fenster und Liste — in `<Daten>`, damit DE nichts daran umschreibt */
export function BaustellenName({ name }: { name: string }) {
  return <Daten>{name}</Daten>;
}
