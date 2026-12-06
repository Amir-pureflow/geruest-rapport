import { useCallback, useEffect, useMemo, useState, type ChangeEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { ImagePlus, MessageSquareText, Minus, Plus } from 'lucide-react';
import { Shell } from '../ui/Shell';
import { FotoGalerie } from '../ui/FotoGalerie';
import { fotoVerkleinern } from '../lib/foto';
import { supabase } from '../lib/supabase';
import { formatChf, materialmiete, tarifNachCode, positionBetrag, rund5, totalAnzeige, tarifHinweis, ETAPPE_MIN_RAPPEN } from '../lib/tarif';
import { ausIso, iso, lang, stunden } from '../lib/datum';
import { taetigkeitText } from '../lib/zusatzauftrag';
import { funktionsFehlerText } from '../lib/funktionsfehler';
import { zeitCh } from '../lib/unterschrift';
import { terminText } from '../lib/termin';
import { arbeitstagVon } from '../lib/regie_erstellen';
import { regieFassung } from '../lib/regie_fassung';

/**
 * Phase 4 — der einzelne Regierapport:
 * Positionen prüfen, Etappe/Materialmiete zuschalten, SORBA-PDF anhängen,
 * versenden (fester Betreff, Frist +3 Tage), danach die Zustell-Chronik.
 * Der verbindliche Beleg bleibt das SORBA-Dokument im Anhang.
 */

interface Rapport {
  id: string;
  status: string;
  nummer: string | null;
  betrag_rappen: number | null;
  frist_bis: string | null;
  versendet_am: string | null;
  bestaetigt_am: string | null;
  empfaenger_email: string | null;
  anhang_pfad: string | null;
  link_token: string;
  /** Leistungsbeschrieb für SORBA und den Kunden — Vorschlag aus Sprachnotiz und Positionen, vom Bauführer geprüft */
  beschrieb: string | null;
  beschrieb_quelle: 'ki' | 'hand' | null;
  baustelle: { bezeichnung: string | null; konto_nr: string; kunde: { email: string | null; ansprechperson: string | null } | null } | null;
  /** Ursprung: die Tagesmeldung, aus der der Rapport gerechnet wurde (bei alten Rapporten evtl. leer). */
  tagesmeldung: {
    id: string;
    datum: string;
    abweichung_typ: string | null;
    wer_hats_gewollt: string | null;
    transkript: string | null;
    transkript_quelle: string | null;
    transkript_sprache: string | null;
    audio_pfad: string | null;
    audio_sekunden: number | null;
    team: { id: string; bezeichnung: string; chefmonteur: { name: string } | null } | null;
    zeiteintrag: { normal_min: number; ueber_min: number; status: string; mitarbeiter: { name: string } | null }[];
    foto: { id: string; pfad: string }[];
  } | null;
  /** Vom Bauführer nachgereichte Bilder direkt am Rapport */
  foto: { id: string; pfad: string }[];
  zusatzauftrag: { besteller_name: string; kanal: string; taetigkeit: string; geplant_fuer: string | null; geplant_bis?: string | null; bestellt_am: string; notiz: string | null } | null;
}

/** Status als feines Etikett: weiss, Haarlinie, farbiger Punkt (04.12.2026, Amir: «cleaner») */
const STATUS_PUNKT: Record<string, string> = {
  entwurf: 'bg-ink3',
  versendet: 'bg-amber',
  rueckfrage: 'bg-amber',
  frist_abgelaufen: 'bg-accent',
  bestaetigt: 'bg-good',
};
const STATUS_TEXT: Record<string, string> = {
  entwurf: 'Entwurf',
  versendet: 'versendet',
  bestaetigt: 'bestätigt',
  rueckfrage: 'Rückfrage',
  frist_abgelaufen: 'Frist abgelaufen',
};

const ABWEICHUNG_TEXT: Record<string, string> = { zusaetzlich: 'zusätzliche Arbeit', warten: 'Wartezeit', kaputt: 'etwas kaputt', laenger: 'länger gearbeitet' };
const WER_TEXT: Record<string, string> = { kunde: 'der Kunde wollte es', chef: 'der Chef wollte es', niemand: 'niemand hat es verlangt' };
const KANAL_TEXT: Record<string, string> = { telefon: 'per Telefon', mail: 'per Mail', vor_ort: 'vor Ort' };

/** «Do 10.9.2026» aus einem ISO-Datum */
function tagKurz(isoDatum: string): string {
  return lang(ausIso(isoDatum.slice(0, 10)));
}

/** «Di 9.9.2026, 14:32» aus einem Zeitstempel */
function zeitstempel(ts: string): string {
  const d = new Date(ts);
  return `${lang(d)}, ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
}

interface Position {
  id: string;
  tarif_code: string;
  bezeichnung: string;
  menge_hundertstel: number;
  ansatz_rappen: number;
  betrag_rappen: number;
}

const FIXE_POSITIONEN = new Set(['etappe', 'materialmiete']);

interface LogZeile {
  id: string;
  ereignis: string;
  zeitpunkt: string;
  an: string;
  /** Bei «rueckfrage»: der Text, den die Bauleitung geschrieben hat; bei «bestaetigt» mit Unterschrift der Name (0062) */
  detail: { kommentar?: string; unterschrieben_von?: string; pdf_fehler?: string; nachfrage?: boolean; neue_frist?: string } | null;
}

/** Fasst gleiche Ereignisse direkt hintereinander zusammen (erstes behält Zeit); Rückfragen mit Text nie. */
function verlaufZusammengefasst(logs: LogZeile[]): { l: LogZeile; anzahl: number }[] {
  const out: { l: LogZeile; anzahl: number }[] = [];
  for (const l of logs) {
    const vorher = out[out.length - 1];
    if (vorher && vorher.l.ereignis === l.ereignis && !l.detail?.kommentar && !vorher.l.detail?.kommentar && !l.detail?.nachfrage && !vorher.l.detail?.nachfrage) vorher.anzahl += 1;
    else out.push({ l, anzahl: 1 });
  }
  return out;
}

const EREIGNIS_LABEL: Record<string, string> = {
  gesendet: 'Mail gesendet',
  zugestellt: 'zugestellt',
  geoeffnet: 'geöffnet',
  link_geklickt: 'Link geöffnet',
  bestaetigt: 'vom Kunden bestätigt',
  rueckfrage: 'Rückfrage des Kunden',
  erinnert: 'Erinnerung gesendet',
  korrektur: 'zurück auf Entwurf zum Korrigieren',
};

export function RegieDetail() {
  /** SGUV-Liste läuft ab? (Prüfung 28.11.2026) */
  const tarifWarnung = useMemo(() => tarifHinweis(iso(new Date())), []);
  const { id } = useParams();
  const [rapport, setRapport] = useState<Rapport | null>(null);

  const [transkriptLaeuft, setTranskriptLaeuft] = useState(false);
  async function transkribieren(meldungId: string) {
    if (!supabase) return;
    setTranskriptLaeuft(true);
    const { data, error } = await supabase.functions.invoke('transkribieren', { body: { tagesmeldung_id: meldungId, erneut: true } });
    const f = (data as { fehler?: string } | null)?.fehler ?? error?.message;
    if (f) setFehler('Text konnte nicht erstellt werden: ' + f);
    setTranskriptLaeuft(false);
    void laden();
  }
  /** Laden und «gibt es nicht» sind zwei verschiedene Dinge — nie ewig «Lädt …» zeigen. */
  const [zustand, setZustand] = useState<'laedt' | 'bereit' | 'fehlt'>('laedt');
  const [positionen, setPositionen] = useState<Position[]>([]);
  const [logs, setLogs] = useState<LogZeile[]>([]);
  const [empfaenger, setEmpfaenger] = useState('');
  const [sendet, setSendet] = useState(false);
  const [fehler, setFehler] = useState('');
  const [kopiert, setKopiert] = useState(false);
  // Leistungsbeschrieb: Entwurf im Feld, Vorschlag aus der Edge Function, gespeichert erst auf Knopfdruck
  const [beschrieb, setBeschrieb] = useState('');
  const [beschriebLaeuft, setBeschriebLaeuft] = useState(false);
  // PDF wie der SORBA-Ausdruck: erzeugt der Server, öffnet in neuem Tab
  const [pdfLaeuft, setPdfLaeuft] = useState(false);
  // PDF ohne Pop-up (04.12.2026, Amir: «PDF mit Unterschrift — es kommt nichts», auch nicht mit Link): Der Browser bzw.
  // die installierte App blockierte das vorab geöffnete Fenster, der Link-Abruf kam nie an. Jetzt: Datei holen und
  // direkt herunterladen (Download-Leiste des Browsers); der Link «PDF öffnen» bleibt als zweiter Weg stehen.
  const [pdfLink, setPdfLink] = useState('');
  const [pdfInfo, setPdfInfo] = useState('');
  async function pdfAnsehen() {
    if (!supabase || !rapport || pdfLaeuft) return;
    setPdfLaeuft(true);
    setPdfLink('');
    setPdfInfo('');
    setFehler('');
    const { data, error } = await supabase.functions.invoke('regierapport-pdf', { body: { regierapport_id: rapport.id } });
    const text = (await funktionsFehlerText(data, error, 'PDF nicht erstellt')) ?? (data?.url ? null : 'PDF nicht erstellt: keine Datei zurückbekommen.');
    if (text) { setPdfLaeuft(false); setFehler(text); return; }
    setPdfLink(data.url);
    try {
      const res = await fetch(data.url);
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = objUrl;
      a.download = (data.dateiname as string | undefined) ?? `Regierapport ${rapport.nummer ?? ''}.pdf`.replace(/\s+\.pdf$/, '.pdf');
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(objUrl), 60_000);
      setPdfInfo('PDF heruntergeladen ✓');
    } catch {
      setPdfInfo('Download startete nicht — über «PDF öffnen» geht es.');
    }
    setPdfLaeuft(false);
  }
  const pdfFertig = pdfLink && (
    <span className="inline-flex items-center gap-3 text-sm">
      {pdfInfo && <span className="text-ink3">{pdfInfo}</span>}
      <a href={pdfLink} target="_blank" rel="noopener" className="link">PDF öffnen ›</a>
    </span>
  );
  const [beschriebInfo, setBeschriebInfo] = useState('');
  const [beschriebKopiert, setBeschriebKopiert] = useState(false);

  async function beschriebVorschlagen() {
    if (!supabase || !rapport) return;
    setBeschriebLaeuft(true);
    setBeschriebInfo('');
    const { data, error } = await supabase.functions.invoke('beschrieb-vorschlagen', { body: { regierapport_id: rapport.id } });
    if (error || !data?.beschrieb) {
      // Wie Senden/PDF: Grund der Function oder ein deutscher Satz, nie «non-2xx status code» (T-6)
      setBeschriebInfo((await funktionsFehlerText(data, error, 'Vorschlag nicht möglich')) ?? 'Vorschlag nicht möglich: kein Text zurückbekommen.');
    } else {
      setBeschrieb(data.beschrieb);
      const q = data.quellen as { transkript: boolean; zusatzauftrag: boolean; fotos: number } | undefined;
      setBeschriebInfo(`Vorschlag aus ${[q?.transkript ? 'Sprachnotiz' : null, 'Positionen', q?.zusatzauftrag ? 'Zusatzauftrag' : null].filter(Boolean).join(', ')}${q?.transkript ? '' : ' (keine Sprachnotiz vorhanden)'} — bitte lesen und anpassen, dann speichern.`);
    }
    setBeschriebLaeuft(false);
  }
  async function beschriebSpeichern(quelle: 'ki' | 'hand') {
    if (!supabase || !rapport) return;
    const text = beschrieb.trim();
    const { error } = await supabase.from('regierapport').update({ beschrieb: text || null, beschrieb_quelle: text ? quelle : null }).eq('id', rapport.id);
    if (error) { setBeschriebInfo('Speichern fehlgeschlagen: ' + error.message); return; }
    setBeschriebInfo(text ? 'Gespeichert ✓ — steht jetzt in der Kundenmail und auf dem Kundenlink.' : 'Beschrieb entfernt.');
    void laden();
  }
  function beschriebKopieren() {
    void navigator.clipboard.writeText(beschrieb.trim()).then(() => {
      setBeschriebKopiert(true);
      setTimeout(() => setBeschriebKopiert(false), 2000);
    });
  }
  const [verwerfenFrage, setVerwerfenFrage] = useState(false);
  const navigiere = useNavigate();

  /** Entwurf verwerfen: nur solange nichts verschickt ist. Positionen, nachgereichte Bilder und der Rapport selbst gehen weg;
   *  die Meldung des Teams und deren Fotos bleiben unberührt (Beleg). */
  async function entwurfVerwerfen() {
    if (!supabase || !id || rapport?.status !== 'entwurf') return;
    // Schon einmal verschickt (zurück auf Entwurf nach einer Rückfrage): bleibt. Der Zustellnachweis lässt sich bei echten
    // Firmen nicht löschen (0041) — vorher waren dann die Positionen weg und der Rapport stand leer da (T-4, 03.12.2026).
    if (rapport.versendet_am) return;
    // Dateien im Bucket bleiben liegen (Regel #8, Migration 0009 erlaubt kein Löschen) — nur die Verweise gehen weg.
    await supabase.from('foto').delete().eq('regierapport_id', id);
    await supabase.from('regie_position').delete().eq('regierapport_id', id);
    await supabase.from('zustellung_log').delete().eq('regierapport_id', id);
    const { error } = await supabase.from('regierapport').delete().eq('id', id);
    if (error) { setFehler('Verwerfen: ' + error.message); return; }
    navigiere('/regie');
  }
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  /** Unterschrift aus dem Kundenlink (0062): Name, Pfad und signierter Link (5 Minuten, wie FotoGalerie) */
  const [unterschrift, setUnterschrift] = useState<{ von: string; pfad: string; url: string | null } | null>(null);
  /** Arbeitstag und «vom Büro erfasst» (0071, T-31) — getrennt geladen: ohne die Spalten bleibt die Seite wie bisher */
  const [herkunft, setHerkunft] = useState<{ arbeitstag: string | null; vomBuero: boolean }>({ arbeitstag: null, vomBuero: false });

  /** Nach einer Rückfrage korrigieren: zurück auf Entwurf. Nummer und Kundenlink bleiben, der Verlauf auch —
   *  beim nächsten Senden entsteht ein neues PDF und ein neuer Eintrag «Mail gesendet». */
  async function korrigieren() {
    if (!supabase || !id || rapport?.status !== 'rueckfrage') return;
    const { error } = await supabase.from('regierapport').update({ status: 'entwurf', frist_bis: null }).eq('id', id);
    if (error) { setFehler('Korrigieren: ' + error.message); return; }
    const { error: logFehler } = await supabase.from('zustellung_log').insert({ regierapport_id: id, an: rapport.empfaenger_email ?? 'kunde', ereignis: 'korrektur' });
    if (logFehler && /zustellung_log_ereignis_check/.test(logFehler.message)) console.warn('Verlaufseintrag «korrektur» fehlt — Migration 0025 einspielen.');
    else if (logFehler) setFehler('Zurück auf Entwurf, aber der Verlauf konnte nicht ergänzt werden: ' + logFehler.message);
    void laden();
  }

  const [fotoLaedt, setFotoLaedt] = useState(false);
  /** Bilder nachreichen — z. B. vom Bauführer selbst gemacht oder per Mail vom Team bekommen. */
  async function fotosNachreichen(e: ChangeEvent<HTMLInputElement>) {
    // Erst kopieren, dann das Feld leeren: `files` ist eine lebendige Liste — nach `value = ''` ist sie leer,
    // und «Bilder nachreichen» tat still nichts (08.10.2026).
    const dateien = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!supabase || !id || dateien.length === 0) return;
    setFotoLaedt(true);
    const { data: u } = await supabase.auth.getUser();
    for (const datei of dateien.slice(0, 6)) {
      try {
        const blob = await fotoVerkleinern(datei);
        const fid = crypto.randomUUID();
        const pfad = `fotos/rapport/${id}/${fid}.jpg`;
        // Kein upsert: der Bucket erlaubt kein Überschreiben; «existiert schon» zählt als Erfolg.
        const { error: e1 } = await supabase.storage.from('anhaenge').upload(pfad, blob, { upsert: false, contentType: 'image/jpeg' });
        if (e1 && !/already exists|409/i.test(e1.message)) { setFehler('Foto: ' + e1.message); break; }
        const { error: e2 } = await supabase.from('foto').insert({ id: fid, regierapport_id: id, pfad, erstellt_von: u.user?.id ?? null });
        if (e2) { setFehler('Foto: ' + e2.message); break; }
      } catch {
        setFehler('Ein Bild konnte nicht gelesen werden.');
      }
    }
    setFotoLaedt(false);
    void laden();
  }

  async function sprachnotizAnhoeren(pfad: string) {
    if (!supabase) return;
    const { data } = await supabase.storage.from('anhaenge').createSignedUrl(pfad, 300);
    if (data?.signedUrl) setAudioUrl(data.signedUrl);
  }

  const laden = useCallback(async () => {
    if (!supabase || !id) return;
    const c = supabase;
    // Transkript-Spalten kommen mit Migration 0009 — fehlen sie noch, ohne sie laden
    // `geplant_bis` (mehrere Tage) kommt mit 0069 — fehlt es noch, ohne laden
    const auswahl = (mitTranskript: boolean, mitBis = true) =>
      'id,status,nummer,betrag_rappen,frist_bis,versendet_am,bestaetigt_am,empfaenger_email,anhang_pfad,link_token,beschrieb,beschrieb_quelle,baustelle:baustelle_id(bezeichnung,konto_nr,kunde:kunde_id(email,ansprechperson)),tagesmeldung:tagesmeldung_id(id,datum,abweichung_typ,wer_hats_gewollt,transkript,' +
      (mitTranskript ? 'transkript_quelle,transkript_sprache,' : '') +
      'audio_pfad,audio_sekunden,team:team_id(id,bezeichnung,chefmonteur:chefmonteur_id(name)),zeiteintrag(normal_min,ueber_min,status,mitarbeiter:mitarbeiter_id(name)),foto(id,pfad)),foto(id,pfad),zusatzauftrag:zusatzauftrag_id(besteller_name,kanal,taetigkeit,geplant_fuer,' + (mitBis ? 'geplant_bis,' : '') + 'bestellt_am,notiz)';
    const rapportLaden = async () => {
      let mitBis = true;
      let erst = await c.from('regierapport').select(auswahl(true)).eq('id', id).single();
      if (erst.error && /geplant_bis/.test(erst.error.message)) { mitBis = false; erst = await c.from('regierapport').select(auswahl(true, false)).eq('id', id).single(); }
      if (erst.error && /transkript_\w+ does not exist/.test(erst.error.message)) return c.from('regierapport').select(auswahl(false, mitBis)).eq('id', id).single();
      return erst;
    };
    const [r, p, l] = await Promise.all([
      rapportLaden(),
      supabase.from('regie_position').select('id,tarif_code,bezeichnung,menge_hundertstel,ansatz_rappen,betrag_rappen').eq('regierapport_id', id),
      supabase.from('zustellung_log').select('id,ereignis,zeitpunkt,an,detail').eq('regierapport_id', id).order('zeitpunkt'),
    ]);
    if (r.error || !r.data) {
      setRapport(null);
      setZustand('fehlt');
      return;
    }
    const rp = r.data as unknown as Rapport;
    setBeschrieb(rp.beschrieb ?? '');
    setRapport(rp);
    if (rp.empfaenger_email) setEmpfaenger(rp.empfaenger_email);
    else if (rp.baustelle?.kunde?.email) setEmpfaenger(rp.baustelle.kunde.email);
    if (p.data) setPositionen(p.data);
    if (l.data) setLogs(l.data);
    setZustand('bereit');
    {
      const { data: h, error: he } = await c.from('regierapport').select('arbeitstag,erfasst_vom_buero').eq('id', id).maybeSingle();
      const hh = he ? null : (h as { arbeitstag: string | null; erfasst_vom_buero: boolean } | null);
      setHerkunft({ arbeitstag: arbeitstagVon({ arbeitstag: hh?.arbeitstag ?? null, tagesmeldung: rp.tagesmeldung }), vomBuero: !!hh?.erfasst_vom_buero });
    }
    // Unterschrift getrennt laden: ohne die Spalten (0062 nicht eingespielt) bleibt die Seite wie bisher
    if (rp.status === 'bestaetigt') {
      const { data: u } = await c.from('regierapport').select('unterschrieben_von,unterschrift_pfad').eq('id', id).maybeSingle();
      const us = u as { unterschrieben_von: string | null; unterschrift_pfad: string | null } | null;
      if (us?.unterschrieben_von && us.unterschrift_pfad) {
        const { data: s } = await c.storage.from('anhaenge').createSignedUrl(us.unterschrift_pfad, 300);
        setUnterschrift({ von: us.unterschrieben_von, pfad: us.unterschrift_pfad, url: s?.signedUrl ?? null });
      } else setUnterschrift(null);
    } else setUnterschrift(null);
  }, [id]);

  useEffect(() => {
    void laden();
  }, [laden]);

  const basis = useMemo(
    () => positionen.filter((p) => p.tarif_code !== 'materialmiete').reduce((s, p) => s + p.betrag_rappen, 0),
    [positionen],
  );
  const mieteZeile = positionen.find((p) => p.tarif_code === 'materialmiete');
  const etappeZeile = positionen.find((p) => p.tarif_code === 'etappe');
  const fahrzeugZeile = positionen.find((p) => p.tarif_code === 'lieferwagen_35');
  const entwurf = rapport?.status === 'entwurf';
  const summeZeilen = basis + (mieteZeile?.betrag_rappen ?? 0);
  const total = entwurf ? rund5(summeZeilen) : totalAnzeige(summeZeilen, rapport?.betrag_rappen);
  const rundung = total - summeZeilen;

  /**
   * Änderungen an Positionen. Seit Migration 0056 (Prüfung 28.11.2026) führt die DATENBANK Miete und Total in derselben
   * Transaktion nach (Total = Zeilen, auf 5 Rappen). Hier nur noch: jede Anfrage auf Fehler prüfen, während einer
   * Änderung alle Knöpfe sperren (vorher legte ein Doppelklick Etappe/Lieferwagen doppelt an) und danach neu laden.
   * Die Nachführung im Browser bleibt als Rückfall, falls 0056 noch nicht eingespielt ist — sie rechnet gleich.
   */
  const [arbeitet, setArbeitet] = useState(false);
  async function aendern(schritt: () => Promise<{ error: { message: string } | null }>) {
    if (!supabase || !id || !entwurf || arbeitet) return;
    setArbeitet(true);
    setFehler('');
    try {
      const { error } = await schritt();
      if (error) {
        setFehler('Nicht gespeichert: ' + error.message);
        return;
      }
      await betragAktualisieren();
    } finally {
      setArbeitet(false);
      void laden();
    }
  }

  async function betragAktualisieren() {
    if (!supabase || !id) return;
    const { data: p } = await supabase
      .from('regie_position')
      .select('id,tarif_code,betrag_rappen')
      .eq('regierapport_id', id);
    const zeilen = p ?? [];
    const neuBasis = zeilen
      .filter((x) => x.tarif_code !== 'materialmiete')
      .reduce((s, x) => s + x.betrag_rappen, 0);
    const miete = zeilen.find((x) => x.tarif_code === 'materialmiete');
    let totalNeu = neuBasis;
    if (miete) {
      const neu = materialmiete(neuBasis);
      totalNeu += neu;
      if (neu !== miete.betrag_rappen) {
        const { error } = await supabase.from('regie_position').update({ betrag_rappen: neu, ansatz_rappen: neu }).eq('id', miete.id);
        if (error) setFehler('Materialmiete nicht nachgeführt: ' + error.message);
      }
    }
    const { error } = await supabase.from('regierapport').update({ betrag_rappen: rund5(totalNeu) }).eq('id', id);
    if (error) setFehler('Total nicht nachgeführt: ' + error.message);
  }

  async function etappeUmschalten() {
    const c = supabase;
    if (!c || !id) return;
    await aendern(async () =>
      etappeZeile
        ? c.from('regie_position').delete().eq('id', etappeZeile.id)
        : c.from('regie_position').insert({
            regierapport_id: id,
            tarif_code: 'etappe',
            bezeichnung: 'Etappenzuschlag',
            menge_hundertstel: 100,
            ansatz_rappen: ETAPPE_MIN_RAPPEN,
            betrag_rappen: ETAPPE_MIN_RAPPEN,
          }),
    );
  }

  /** Der Lieferwagen ist im Regiefall eine Preisposition wie eine Arbeitsstunde — und wird heute leicht vergessen. */
  async function fahrzeugUmschalten() {
    const c = supabase;
    if (!c || !id) return;
    const ansatz = tarifNachCode('lieferwagen_35').ansatz_rappen;
    await aendern(async () =>
      fahrzeugZeile
        ? c.from('regie_position').delete().eq('id', fahrzeugZeile.id)
        : c.from('regie_position').insert({
            regierapport_id: id,
            tarif_code: 'lieferwagen_35',
            bezeichnung: 'Lieferwagen bis 3,5 t · 1.0 h',
            menge_hundertstel: 100,
            ansatz_rappen: ansatz,
            betrag_rappen: ansatz,
          }),
    );
  }

  /**
   * «Wie viel davon ist Regie?» — das entscheidet der Bauführer, nicht das System.
   * Stunden pro Position in Halbstundenschritten anpassen; Betrag rechnet nach Tarif.
   */
  async function stundenAnpassen(p: Position, deltaHundertstel: number) {
    const c = supabase;
    if (!c || !id) return;
    const menge = Math.max(0, p.menge_hundertstel + deltaHundertstel);
    if (menge === p.menge_hundertstel) return;
    const betrag = positionBetrag({ code: p.tarif_code, bezeichnung: p.bezeichnung, mengeHundertstel: menge, ansatzRappen: p.ansatz_rappen });
    // Beschriftung = Menge: «0.83 h», «8.75 h», «9.3 h» (vorher immer eine Stelle → «0.8 h» neben Menge 0.83)
    const h = menge / 100;
    const text = Math.abs(h * 10 - Math.round(h * 10)) < 1e-6 ? h.toFixed(1) : h.toFixed(2);
    const bezeichnung = p.bezeichnung.replace(/\d+(\.\d+)? h$/, `${text} h`);
    await aendern(async () => c.from('regie_position').update({ menge_hundertstel: menge, betrag_rappen: betrag, bezeichnung }).eq('id', p.id));
  }

  // Franken von Hand (04.12.2026, Amir: «man soll selber auch ändern können»): nur im Entwurf, nicht die Materialmiete
  // (rechnet die Datenbank aus den übrigen Zeilen, 0056). Total und Miete führt die Datenbank danach selbst nach.
  // Ändert man später die Stunden mit − / +, gilt wieder der Tarif.
  const [betragEdit, setBetragEdit] = useState<{ id: string; text: string } | null>(null);
  async function betragSetzen(p: Position, text: string) {
    setBetragEdit(null);
    const c = supabase;
    if (!c || !id) return;
    const zahl = Number(text.replace(/fr\.?|chf|'|\s/gi, '').replace(',', '.'));
    if (!Number.isFinite(zahl) || zahl < 0 || zahl > 999_999) { setFehler('Betrag nicht verstanden — z. B. 60.50'); return; }
    const rappen = Math.round(zahl * 100);
    if (rappen === p.betrag_rappen) return;
    await aendern(async () => c.from('regie_position').update({ betrag_rappen: rappen }).eq('id', p.id));
  }

  async function mieteUmschalten() {
    const c = supabase;
    if (!c || !id) return;
    const betrag = materialmiete(basis);
    await aendern(async () =>
      mieteZeile
        ? c.from('regie_position').delete().eq('id', mieteZeile.id)
        : c.from('regie_position').insert({
            regierapport_id: id,
            tarif_code: 'materialmiete',
            bezeichnung: 'Materialmiete 9 %',
            menge_hundertstel: 100,
            ansatz_rappen: betrag,
            betrag_rappen: betrag,
          }),
    );
  }

  async function anhangWaehlen(e: ChangeEvent<HTMLInputElement>) {
    const datei = e.target.files?.[0];
    if (!supabase || !id || !datei) return;
    // Eindeutiger Pfad pro Upload: der Bucket erlaubt kein Überschreiben (Belege bleiben).
    // Im Ordner des Rapports (0042) — `<id>/…` direkt im Eimer liess die Speicher-Regel nie zu.
    const pfad = `rapporte/${id}/${Date.now()}-${datei.name.replace(/[^\w.-]+/g, '_')}`;
    const { error } = await supabase.storage.from('anhaenge').upload(pfad, datei, { upsert: false });
    if (error && !/already exists|409/i.test(error.message)) {
      setFehler('Anhang: ' + error.message);
      return;
    }
    const { error: vermerk } = await supabase.from('regierapport').update({ anhang_pfad: pfad }).eq('id', id);
    if (vermerk) {
      setFehler('Anhang hochgeladen, aber nicht am Rapport vermerkt: ' + vermerk.message);
      return;
    }
    void laden();
  }

  async function senden() {
    if (!supabase || !id) return;
    setFehler('');
    if (!empfaenger.trim().includes('@')) {
      setFehler('E-Mail der Bauleitung eintragen.');
      return;
    }
    setSendet(true);
    // Ungespeicherter Leistungsbeschrieb geht sonst nicht mit (die Function liest ihn aus der Datenbank): zuerst speichern,
    // gleich wie der Knopf «Speichern». Scheitert das, wird nicht gesendet (T-4, 03.12.2026).
    const beschriebText = beschrieb.trim();
    if (rapport?.status === 'entwurf' && beschriebText !== (rapport.beschrieb ?? '')) {
      const quelle = beschriebInfo.startsWith('Vorschlag aus') ? 'ki' : 'hand';
      const { error: e } = await supabase.from('regierapport').update({ beschrieb: beschriebText || null, beschrieb_quelle: beschriebText ? quelle : null }).eq('id', id);
      if (e) {
        setSendet(false);
        setFehler('Nicht gesendet: Der Text «Was gemacht wurde» konnte nicht gespeichert werden (' + e.message + ').');
        return;
      }
    }
    const { data, error } = await supabase.functions.invoke('regierapport-senden', {
      body: { regierapport_id: id, empfaenger_email: empfaenger.trim() },
    });
    // Bei einem Fehlerstatus steckt der Grund im Antworttext, nicht in error.message — 400/403/502/500 und «kein Netz»
    // je mit einem verständlichen Satz (lib/funktionsfehler.ts), nie still und nie «non-2xx status code».
    const text = await funktionsFehlerText(data, error, 'Nicht gesendet');
    setSendet(false);
    if (text) {
      setFehler(text);
      return;
    }
    void laden();
  }

  // Nachfrage nach abgelaufener Frist (04.12.2026, Amir): Mail mit neuer Frist (heute + Frist des Kunden). Der Server
  // schaltet erst nach erfolgreichem Versand um (Stand «versendet», neue frist_bis) und schreibt es in den Verlauf.
  const [nachfrageLaeuft, setNachfrageLaeuft] = useState(false);
  const [nachfrageInfo, setNachfrageInfo] = useState('');
  async function nachfragen() {
    if (!supabase || !rapport || nachfrageLaeuft) return;
    setNachfrageLaeuft(true);
    setNachfrageInfo('');
    const { data, error } = await supabase.functions.invoke('regierapport-senden', { body: { regierapport_id: rapport.id, modus: 'erinnerung', nachfrage: true } });
    const text = await funktionsFehlerText(data, error, 'Nachfrage nicht gesendet');
    setNachfrageLaeuft(false);
    if (text || !data?.ok) { setNachfrageInfo(text ?? 'Nachfrage nicht gesendet.'); return; }
    setNachfrageInfo(`Nachfrage gesendet ✓ — neue Frist bis ${data.neue_frist ? lang(ausIso(data.neue_frist)) : '…'}`);
    void laden();
  }

  function linkKopieren() {
    if (!rapport) return;
    void navigator.clipboard
      .writeText(`${window.location.origin}/b/${rapport.link_token}`)
      .then(() => {
        setKopiert(true);
        setTimeout(() => setKopiert(false), 2000);
      });
  }

  // T-51: zwei Fassungen zur Wahl (lib/regie_fassung.ts), Hooks vor dem frühen Ausstieg
  const ort = useLocation();
  const fassung = regieFassung(ort.search);
  const mitlaufen = useMitlaufen();

  if (!rapport || zustand !== 'bereit') {
    return (
      <Shell zurueck schmal>
        {zustand === 'fehlt' || !supabase || !id ? (
          <div className="card space-y-3">
            <p className="font-display font-semibold">Dieser Regierapport existiert nicht mehr.</p>
            <p className="text-sm text-ink3">Vielleicht wurde der Entwurf verworfen oder der Link ist veraltet.</p>
            <Link to="/regie" className="btn-ghost inline-block">Zu den Regierapporten ›</Link>
          </div>
        ) : (
          <div className="card text-sm text-ink3">Lädt …</div>
        )}
      </Shell>
    );
  }

  // ---- Zustand, für beide Fassungen gleich ------------------------------------------------------------------
  const heute = iso(new Date());
  const fristAbgelaufen = rapport.status === 'frist_abgelaufen' || (rapport.status === 'versendet' && !!rapport.frist_bis && rapport.frist_bis < heute);
  const fristTage = fristAbgelaufen && rapport.frist_bis ? Math.max(1, Math.round((Date.parse(heute) - Date.parse(rapport.frist_bis)) / 86400000)) : 0;
  // Nur bei abgelaufener Frist: nachfassen statt vergessen (Bestätigen bleibt Sache des Kunden)
  const nachfrageMoeglich = fristAbgelaufen && !!rapport.empfaenger_email;
  const kundenlink = `${window.location.origin}/b/${rapport.link_token}`;
  const waLink = `https://wa.me/?text=${encodeURIComponent(`Guten Tag, der ${rapport.nummer ? `Regierapport ${rapport.nummer}` : 'Regierapport'} für ${rapport.baustelle?.bezeichnung ?? 'die Baustelle'} ist noch offen. Hier können Sie ihn ansehen und gegenzeichnen: ${kundenlink}`)}`;
  // Offen ist eine Rückfrage, solange nach ihr nicht nochmals gesendet wurde — auch wenn der Rapport wieder Entwurf ist
  const rf = [...logs].reverse().find((l) => l.ereignis === 'rueckfrage');
  const letzteSendung = [...logs].reverse().find((l) => l.ereignis === 'gesendet');
  const rueckfrageOffen = !!rf && rapport.status !== 'bestaetigt' && !(letzteSendung && letzteSendung.zeitpunkt > rf.zeitpunkt);
  const hatUrsprung = !!(rapport.tagesmeldung || rapport.zusatzauftrag || herkunft.vomBuero);

  /** Was die Status-Karte (A) bzw. -Leiste (B) oben sagt */
  const stand: { punkt: string; titel: string; satz: string; frist: boolean } = entwurf
    ? { punkt: 'bg-ink3', titel: rapport.versendet_am ? 'Zurück auf Entwurf' : 'Entwurf · noch nicht versendet', satz: 'Prüfen, dann an die Bauleitung senden. Die Mail nimmt automatisch ein PDF des Rapports mit.', frist: false }
    : rapport.status === 'bestaetigt'
      ? { punkt: 'bg-good', titel: 'Vom Kunden bestätigt', satz: rapport.bestaetigt_am ? `Am ${zeitCh(rapport.bestaetigt_am)} Uhr. Der Rapport ist abgeschlossen.` : 'Der Rapport ist abgeschlossen.', frist: false }
      : fristAbgelaufen
        ? { punkt: 'bg-accent', titel: `Frist ${fristTage > 0 ? `seit ${fristTage} ${fristTage === 1 ? 'Tag' : 'Tagen'} ` : ''}abgelaufen`, satz: 'Der Kunde hat weder bestätigt noch zurückgefragt.', frist: true }
        : rapport.status === 'rueckfrage'
          ? { punkt: 'bg-amber', titel: 'Rückfrage offen', satz: 'Die Bauleitung hat zurückgefragt. Antworten oder korrigieren, der Kundenlink bleibt gültig.', frist: false }
          : { punkt: 'bg-amber', titel: 'Beim Kunden', satz: `${rapport.frist_bis ? `Frist bis ${lang(ausIso(rapport.frist_bis))}. ` : ''}Wartet auf die Bestätigung${rapport.empfaenger_email ? ` von ${rapport.empfaenger_email}` : ''}.`, frist: false };

  const standTitel = (
    <div className="min-w-0">
      <p className="flex items-center gap-2 text-[15px] font-semibold">
        {!stand.frist && <span aria-hidden className={'h-2 w-2 shrink-0 rounded-full ' + stand.punkt} />}
        <span id="stand-titel">{stand.titel}</span>
      </p>
      <p className="mt-0.5 text-sm text-ink3">{stand.satz}</p>
    </div>
  );
  const fristStrich = stand.frist && <span className="absolute left-0 top-5 bottom-5 w-[3px] rounded-r-full bg-accent" aria-hidden="true" />;
  const fehlerZeile = fehler && <p className="text-sm font-semibold text-accent-deep">{fehler}</p>;

  // Ein Kundenlink-Knopf statt zwei (vorher «Link kopieren» in der Frist-Karte und «Kundenlink kopieren» im Verlauf)
  const kundenlinkKnopf = (
    <button type="button" onClick={linkKopieren} className="tippflaeche text-sm link">{kopiert ? 'Kopiert ✓' : 'Kundenlink kopieren'}</button>
  );
  const whatsapp = nachfrageMoeglich && <a href={waLink} target="_blank" rel="noopener" className="tippflaeche text-sm link">Per WhatsApp</a>;
  const nachfrageKnopf = (breite: string) => (
    <button type="button" className={'cta cta-accent ' + breite} disabled={nachfrageLaeuft} onClick={() => void nachfragen()}>
      {nachfrageLaeuft ? 'Sendet …' : 'Nochmals nachfragen'}
    </button>
  );
  const nachfrageHinweis = nachfrageMoeglich && <p className="text-xs text-ink3">Mail an {rapport.empfaenger_email} mit neuer Frist. Bestätigen kann weiterhin nur der Kunde.</p>;
  const nachfrageMeldung = nachfrageInfo && <p className={'text-sm font-semibold ' + (nachfrageInfo.includes('✓') ? 'text-good-deep' : 'text-accent-deep')}>{nachfrageInfo}</p>;

  /** Unterschrift aus dem Kundenlink (0062) */
  const unterschriftBild = (hoehe: string) => rapport.status === 'bestaetigt' && unterschrift && (
    <div className="rounded-mittel border border-line bg-surface px-4 pb-3 pt-2" aria-label="Unterschrift der Bauleitung">
      {unterschrift.url
        ? <img src={unterschrift.url} alt={`Unterschrift von ${unterschrift.von}`} className={'mx-auto block w-auto max-w-full object-contain ' + hoehe} />
        : <p className="py-6 text-center text-xs text-ink3">Bild lädt nicht — PDF ansehen.</p>}
      <div className="mt-1 border-t border-line-strong pt-2">
        <p className="text-sm font-semibold">{unterschrift.von}</p>
        {rapport.bestaetigt_am && <p className="text-xs text-ink3">Digital unterschrieben am {zeitCh(rapport.bestaetigt_am)} Uhr</p>}
      </div>
    </div>
  );
  const unterschriftPdf = rapport.status === 'bestaetigt' && unterschrift && (
    <button type="button" className="btn-ghost" disabled={pdfLaeuft} onClick={() => void pdfAnsehen()}>
      {pdfLaeuft ? 'Erstellt …' : 'PDF mit Unterschrift'}
    </button>
  );

  // ---- Senden (nur Entwurf) ---------------------------------------------------------------------------------
  const pdfKnopf = (
    <button type="button" className="btn-ghost shrink-0" disabled={pdfLaeuft} onClick={() => void pdfAnsehen()}>{pdfLaeuft ? 'Erstellt …' : 'PDF ansehen'}</button>
  );
  const anhangFeld = rapport.anhang_pfad ? (
    <p className="text-sm">
      📎 {rapport.anhang_pfad.split('/').pop()}{' '}
      <label className="ml-1 cursor-pointer text-xs text-steel underline">
        ersetzen
        <input type="file" className="hidden" onChange={(e) => void anhangWaehlen(e)} />
      </label>
    </p>
  ) : (
    <label className="block cursor-pointer rounded-mittel border border-dashed border-line-strong px-3.5 py-2.5 text-center text-sm text-ink3 hover:border-ink3">
      Datei wählen
      <input type="file" className="hidden" onChange={(e) => void anhangWaehlen(e)} />
    </label>
  );
  const empfaengerFeld = (
    <div className="min-w-0">
      <label className="lbl" htmlFor="empfaenger">E-Mail der Bauleitung</label>
      <input id="empfaenger" type="email" value={empfaenger} onChange={(e) => setEmpfaenger(e.target.value)} placeholder="bauleitung@firma.ch" className="field" />
    </div>
  );
  const empfaengerHinweis = <p className="text-[11px] text-ink3">Erlaubt: die hinterlegte Bauleitung, weitere Adressen des Kunden (Verwaltung → Kunden) und Adressen derselben Firma.</p>;
  const sendenKnopf = (breite = '') => (
    <button type="button" onClick={() => void senden()} disabled={sendet} className={'cta cta-accent ' + breite}>
      {sendet ? 'Sendet …' : 'Regierapport senden'}
    </button>
  );
  const betreffHinweis = (
    <p className="text-[11px] text-ink3">
      Fester Betreff «Regie {rapport.baustelle?.bezeichnung} · {rapport.baustelle?.konto_nr}», Frist läuft ab Versand 3 Tage.
    </p>
  );
  const verwerfenTeil = !rapport.versendet_am && (
    !verwerfenFrage ? (
      <button type="button" onClick={() => setVerwerfenFrage(true)} className="tippflaeche text-xs font-semibold text-ink3 underline underline-offset-2">
        Entwurf verwerfen
      </button>
    ) : (
      <div className="rounded-mittel border border-accent/40 bg-accent-soft p-3 text-sm">
        <p>Diesen Entwurf löschen? Die Meldung des Teams bleibt bestehen, du kannst später wieder einen Rapport daraus machen.</p>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <button type="button" className="btn-ghost" onClick={() => setVerwerfenFrage(false)}>Behalten</button>
          <button type="button" className="btn-ghost border-accent text-accent-deep" onClick={() => void entwurfVerwerfen()}>Verwerfen</button>
        </div>
      </div>
    )
  );

  // ---- Inhalte der Abschnitte ---------------------------------------------------------------------------------
  const ueberschrift = (titel: string, zusatz?: string, rechts?: ReactNode) => (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 className="min-w-0 text-[15px] font-semibold">
        {titel}{zusatz && <span className="font-normal text-ink3"> · {zusatz}</span>}
      </h2>
      {rechts}
    </div>
  );

  const kopf = (mitPille: boolean) => (
    <header className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="lbl mb-1">Regierapport{rapport.nummer ? ` ${rapport.nummer}` : ''}</p>
        <h1 className="text-[26px] font-semibold tracking-tight lg:text-[28px]">
          {rapport.baustelle?.bezeichnung ?? '—'}
        </h1>
        <p className="mt-1.5 flex flex-wrap items-center gap-2 text-sm text-ink3">
          {rapport.baustelle && <span className="knr">{rapport.baustelle.konto_nr}</span>}
          {herkunft.arbeitstag && <span>{`Arbeit vom ${tagKurz(herkunft.arbeitstag)}`}</span>}
          {herkunft.vomBuero && (
            <span className="rounded-full border border-steel/30 bg-steel/5 px-2 py-0.5 text-[11px] font-semibold text-steel" title="Leute und Stunden hat das Büro eingetragen — keine Meldung des Teams. Nur intern, nicht auf dem PDF.">vom Büro erfasst</span>
          )}
          {rapport.frist_bis && rapport.status === 'versendet' && (
            <span>Frist bis {lang(ausIso(rapport.frist_bis))}</span>
          )}
        </p>
      </div>
      {mitPille && (
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-xs font-medium text-ink2 shadow-[0_1px_1px_rgb(17_17_19/.03)]">
          <span aria-hidden className={'h-1.5 w-1.5 rounded-full ' + (STATUS_PUNKT[rapport.status] ?? 'bg-ink3')} />
          {STATUS_TEXT[rapport.status] ?? rapport.status}
        </span>
      )}
    </header>
  );

  // Rückfrage der Bauleitung: der Text steht im zustellung_log — zuoberst im Inhalt, sonst sieht ihn niemand
  const rueckfrageKarte = rueckfrageOffen && rf && (
    <section className="card relative overflow-hidden !p-0">
      <span aria-hidden className="absolute inset-y-0 left-0 w-[3px] bg-amber" />
      <div className="flex gap-3.5 px-5 py-4">
        <span aria-hidden className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full bg-amber-soft text-amber-deep">
          <MessageSquareText size={17} strokeWidth={2} />
        </span>
        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="text-sm font-semibold text-ink">Rückfrage der Bauleitung</p>
            <p className="text-xs tabular-nums text-ink3">{zeitstempel(rf.zeitpunkt)}</p>
          </div>
          {rf.detail?.kommentar
            ? <p className="text-[15px] leading-relaxed text-ink">«{rf.detail.kommentar}»</p>
            : <p className="text-sm text-ink3">Ohne Text.</p>}
          {rapport.status === 'entwurf' ? (
            <p className="border-t border-line pt-2.5 text-xs leading-relaxed text-ink3">
              Zurück auf Entwurf. Positionen anpassen und nochmals senden, damit ist die Rückfrage beantwortet. Nummer und Kundenlink bleiben gleich.
            </p>
          ) : (
            <div className="space-y-2.5 border-t border-line pt-2.5">
              <p className="text-xs leading-relaxed text-ink3">
                Antworten per Mail oder Telefon{rapport.empfaenger_email ? ` (${rapport.empfaenger_email})` : ''}. Stimmt alles, reicht die Antwort: der Kunde bestätigt über seinen Link. Stimmt etwas nicht: korrigieren und nochmals senden, Nummer und Link bleiben gleich.
              </p>
              <button type="button" className="btn-ghost" onClick={() => void korrigieren()}>Korrigieren — zurück auf Entwurf</button>
            </div>
          )}
        </div>
      </div>
    </section>
  );

  const positionenInhalt = (
    <>
      <div className="divide-y divide-line">
        {positionen.map((p) => (
          <div key={p.id} className="flex items-center justify-between gap-2 py-1.5 text-sm">
            <span className="min-w-0 truncate">{p.bezeichnung}</span>
            <span className="flex flex-none items-center gap-3">
              {entwurf && !FIXE_POSITIONEN.has(p.tarif_code) && (
                // − / + als eine schmale Pille mit Trennstrich (04.12.2026, statt zwei runder Einzelknöpfe)
                <span className="inline-flex h-7 items-stretch overflow-hidden rounded-full border border-line bg-surface shadow-[0_1px_2px_rgb(17_17_19/0.04)]">
                  <button type="button" onClick={() => void stundenAnpassen(p, -50)} disabled={arbeitet} className="grid w-8 place-items-center text-ink3 transition hover:bg-surface-2 hover:text-ink disabled:opacity-40" aria-label={`${p.bezeichnung}: 0.5 Stunden weniger`}><Minus size={13} strokeWidth={2.2} /></button>
                  <span className="w-px bg-line" aria-hidden="true" />
                  <button type="button" onClick={() => void stundenAnpassen(p, 50)} disabled={arbeitet} className="grid w-8 place-items-center text-ink3 transition hover:bg-surface-2 hover:text-ink disabled:opacity-40" aria-label={`${p.bezeichnung}: 0.5 Stunden mehr`}><Plus size={13} strokeWidth={2.2} /></button>
                </span>
              )}
              {entwurf && p.tarif_code !== 'materialmiete' ? (
                betragEdit?.id === p.id ? (
                  <input
                    autoFocus
                    inputMode="decimal"
                    value={betragEdit.text}
                    onChange={(e) => setBetragEdit({ id: p.id, text: e.target.value })}
                    onBlur={() => void betragSetzen(p, betragEdit.text)}
                    onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setBetragEdit(null); }}
                    aria-label={`Betrag ${p.bezeichnung} in Franken`}
                    className="h-8 w-28 rounded-mittel border border-steel/50 bg-surface px-2 text-right font-mono text-sm tabular-nums outline-none ring-2 ring-steel/15"
                  />
                ) : (
                  <button type="button" disabled={arbeitet} onClick={() => setBetragEdit({ id: p.id, text: (p.betrag_rappen / 100).toFixed(2) })}
                    title="Betrag ändern" className="group flex w-28 flex-col items-end rounded-mittel px-2 py-0.5 text-right transition hover:bg-surface-2">
                    <span className="font-mono tabular-nums underline decoration-line-strong decoration-dotted underline-offset-4 group-hover:decoration-ink3">{formatChf(p.betrag_rappen)}</span>
                    {!FIXE_POSITIONEN.has(p.tarif_code) && p.betrag_rappen !== positionBetrag({ code: p.tarif_code, bezeichnung: p.bezeichnung, mengeHundertstel: p.menge_hundertstel, ansatzRappen: p.ansatz_rappen })
                      && <span className="text-[10.5px] text-ink3">angepasst</span>}
                  </button>
                )
              ) : (
                <span className="w-28 whitespace-nowrap px-2 text-right font-mono tabular-nums">{formatChf(p.betrag_rappen)}</span>
              )}
            </span>
          </div>
        ))}
      </div>
      {entwurf && (
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => void fahrzeugUmschalten()} disabled={arbeitet} className={'chip ' + (fahrzeugZeile ? 'chip-on' : '')}>
            Lieferwagen 1 h
          </button>
          <button type="button" onClick={() => void etappeUmschalten()} disabled={arbeitet} className={'chip ' + (etappeZeile ? 'chip-on' : '')}>
            Etappenzuschlag
          </button>
          <button type="button" onClick={() => void mieteUmschalten()} disabled={arbeitet} className={'chip ' + (mieteZeile ? 'chip-on' : '')}>
            Materialmiete 9 %
          </button>
        </div>
      )}
      {rundung !== 0 && (
        <div className="mt-3 flex items-baseline justify-between text-sm text-ink3">
          <span>Rundung auf 5 Rappen</span>
          <span className="whitespace-nowrap font-mono tabular-nums">{formatChf(rundung)}</span>
        </div>
      )}
      <div className="mt-4 flex items-baseline justify-between border-t border-line pt-3">
        <span className="text-[15px] font-semibold">Total</span>
        <span className="whitespace-nowrap text-[22px] font-semibold tracking-tight tabular-nums">
          {formatChf(total)}
        </span>
      </div>
      <p className="mt-1 text-[11px] text-ink3">
        Vorgerechnet als Entscheidungshilfe — der verbindliche Beleg ist das Dokument im Anhang.
        {entwurf && ' Mit − / + nur die Stunden stehen lassen, die wirklich Zusatzarbeit waren. Betrag antippen, um ihn selbst zu ändern.'}
      </p>
    </>
  );

  // Leistungsbeschrieb: der Text, den der Bauführer in SORBA tippt — vorgeschlagen, nie ungeprüft
  const textRechts = rapport.beschrieb && <span className="shrink-0 text-[11px] text-ink3">{rapport.beschrieb_quelle === 'ki' ? 'Vorschlag, geprüft' : 'von Hand'}</span>;
  const textInhalt = (
    <div className="space-y-2">
      <textarea
        value={beschrieb}
        onChange={(e) => setBeschrieb(e.target.value)}
        rows={4}
        aria-label="Was gemacht wurde"
        placeholder="z. B. Gerüst an der Westfassade auf Wunsch der Bauleitung versetzt, 3 Mann, 1 h."
        className="field min-h-[6rem] text-sm"
      />
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn-ghost disabled:opacity-60" disabled={beschriebLaeuft} onClick={() => void beschriebVorschlagen()}>
          {beschriebLaeuft ? 'Schreibt …' : 'Text vorschlagen'}
        </button>
        <button type="button" className="btn-ghost" disabled={beschrieb.trim() === (rapport.beschrieb ?? '')} onClick={() => void beschriebSpeichern(beschriebInfo.startsWith('Vorschlag aus') ? 'ki' : 'hand')}>
          Speichern
        </button>
        {/* Kopieren ist kein dritter grauer Knopf mehr, sondern ein leiser Text-Knopf am Rand */}
        <button type="button" className="tippflaeche tbtn ml-auto disabled:opacity-40" disabled={!beschrieb.trim()} onClick={beschriebKopieren}>
          {beschriebKopiert ? 'Kopiert ✓' : 'Text kopieren'}
        </button>
      </div>
      {beschriebInfo && <p className={'text-xs ' + (beschriebInfo.includes('fehlgeschlagen') || beschriebInfo.includes('nicht möglich') ? 'font-semibold text-accent-deep' : 'text-ink2')}>{beschriebInfo}</p>}
      <p className="text-[11px] text-ink3">
        Grundlage: {rapport.tagesmeldung?.transkript ? 'Sprachnotiz des Teams, Positionen' : herkunft.vomBuero ? 'Angaben des Büros, Positionen' : 'nur die Positionen — keine Sprachnotiz vorhanden'}{rapport.zusatzauftrag ? ', Zusatzauftrag' : ''}.
        Die KI schreibt nur den Text. Zahlen kommen aus den Positionen, entscheiden tust du.
      </p>
    </div>
  );

  const bilderKnopf = (
    <label className="btn-ghost shrink-0 cursor-pointer">
      {fotoLaedt ? 'lädt …' : <><ImagePlus size={15} aria-hidden="true" /> Bilder nachreichen</>}
      <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => void fotosNachreichen(e)} />
    </label>
  );
  const bilderInhalt = rapport.foto?.length > 0
    ? <FotoGalerie pfade={rapport.foto.map((f) => f.pfad)} />
    : <p className="text-xs text-ink3">{rapport.tagesmeldung?.foto?.length ? 'Die Bilder des Teams stehen beim Ursprung.' : 'Noch keine Bilder — der Kunde will sehen, was gemacht wurde.'}</p>;

  /** Verlauf als ruhige Zeitleiste: Punkt und feine Linie, Zeit klein darunter */
  const verlaufZeilen: { key: string; text: ReactNode; zeit: string; punkt: string; extra?: ReactNode }[] = [];
  if (rapport.versendet_am && !logs.some((l) => l.ereignis === 'gesendet')) {
    verlaufZeilen.push({ key: 'verschickt', text: 'verschickt', zeit: zeitstempel(rapport.versendet_am), punkt: 'bg-line-strong' });
  }
  // Gleiche Ereignisse direkt hintereinander (z. B. der Kunde lädt die Seite dreimal) = eine Zeile mit Anzahl.
  // Gespeichert bleibt jedes einzelne — nur die Anzeige fasst zusammen.
  for (const { l, anzahl } of verlaufZusammengefasst(logs)) {
    verlaufZeilen.push({
      key: l.id,
      text: <>{l.ereignis === 'erinnert' && l.detail?.nachfrage ? 'Nachfrage gesendet' : (EREIGNIS_LABEL[l.ereignis] ?? l.ereignis)}{anzahl > 1 && <span className="text-ink3"> · {anzahl}×</span>}</>,
      zeit: zeitstempel(l.zeitpunkt),
      punkt: l.ereignis === 'bestaetigt' ? 'bg-good' : l.ereignis === 'rueckfrage' ? 'bg-amber' : 'bg-line-strong',
      extra: (
        <>
          {l.ereignis === 'erinnert' && l.detail?.neue_frist && <p className="mt-0.5 text-xs text-ink3">neue Frist bis {lang(ausIso(l.detail.neue_frist))}</p>}
          {l.ereignis === 'rueckfrage' && l.detail?.kommentar && <p className="mt-0.5 text-xs italic text-ink2">«{l.detail.kommentar}»</p>}
          {l.ereignis === 'bestaetigt' && l.detail?.unterschrieben_von && <p className="mt-0.5 text-xs text-ink2">unterschrieben von {l.detail.unterschrieben_von}</p>}
          {l.ereignis === 'bestaetigt' && l.detail?.pdf_fehler && <p className="mt-0.5 text-xs text-amber-deep">Unterschriebenes PDF nicht erstellt — «PDF mit Unterschrift» drücken</p>}
        </>
      ),
    });
  }
  const verlaufInhalt = verlaufZeilen.length === 0
    ? <p className="text-sm text-ink3">Noch keine Ereignisse.</p>
    : (
      <ol>
        {verlaufZeilen.map((z, i) => (
          <li key={z.key} className="relative flex gap-3 pb-3 last:pb-0">
            {i < verlaufZeilen.length - 1 && <span aria-hidden className="absolute bottom-0 left-[3.5px] top-4 w-px bg-line-strong/70" />}
            <span aria-hidden className={'mt-[7px] h-2 w-2 shrink-0 rounded-full ' + z.punkt} />
            <div className="min-w-0 flex-1 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span>{z.text}</span>
                <span className="text-xs tabular-nums text-ink3">{z.zeit}</span>
              </div>
              {z.extra}
            </div>
          </li>
        ))}
      </ol>
    );

  // Ursprung: woher die Zahlen kommen — Tagesmeldung des Teams und die Bestellung des Kunden
  const ursprungInhalt = (
    <div className="space-y-3">
      {herkunft.vomBuero && (() => {
        // Leute aus den Positionen (es gibt keine Meldung): jede Personen-Zeile «Name · X h»
        const leute = positionen.filter((p) => !['etappe', 'materialmiete', 'lieferwagen_35'].includes(p.tarif_code));
        const min = leute.reduce((s, p) => s + Math.round((p.menge_hundertstel * 60) / 100), 0);
        return (
          <div className="space-y-1.5 text-sm">
            <p><strong>Vom Büro erfasst</strong>{herkunft.arbeitstag && <span className="text-ink2">{` · Arbeit vom ${tagKurz(herkunft.arbeitstag)}`}</span>}</p>
            <p className="text-ink2">
              {leute.length > 0
                ? `Keine Meldung des Teams — Leute und Stunden hat das Büro eingetragen: ${leute.length} ${leute.length === 1 ? 'Person' : 'Leute'}, zusammen ${stunden(min)} h.`
                : 'Keine Meldung des Teams — Leute und Stunden hat das Büro eingetragen.'}
            </p>
            <p className="text-xs text-ink3">Diese Stunden gehen nur an den Kunden, nicht in den Lohn. Der Vermerk ist intern und steht nicht auf dem PDF.</p>
          </div>
        );
      })()}
      {rapport.tagesmeldung && (() => {
        const m = rapport.tagesmeldung;
        const meldungTotal = m.zeiteintrag.reduce((s, z) => s + z.normal_min + z.ueber_min, 0);
        return (
          <div className="space-y-1.5 text-sm">
            <p>
              <strong>Tagesmeldung {tagKurz(m.datum)}</strong>
              {m.team && <> · {m.team.bezeichnung}{m.team.chefmonteur ? ` (${m.team.chefmonteur.name})` : ''}</>}
            </p>
            <p className="text-ink2">
              Team meldet: <strong>{ABWEICHUNG_TEXT[m.abweichung_typ ?? ''] ?? 'Überstunden'}</strong>
              {m.wer_hats_gewollt && <> · {WER_TEXT[m.wer_hats_gewollt] ?? m.wer_hats_gewollt}</>}
            </p>
            {m.zeiteintrag.length > 0 && (
              <p className="text-ink2">
                {m.zeiteintrag.map((z) => `${z.mitarbeiter?.name ?? '?'} ${stunden(z.normal_min + z.ueber_min)} h`).join(' · ')}
                <span className="text-ink3"> · zusammen {stunden(meldungTotal)} h</span>
              </p>
            )}
            {m.foto?.length > 0 && (
              <div>
                <p className="mb-1 text-[11px] text-ink3">Fotos vom Team · {m.foto.length}</p>
                <FotoGalerie pfade={m.foto.map((f) => f.pfad)} />
              </div>
            )}
            {m.transkript && (
              <div className="rounded-mittel bg-ground px-3 py-2 text-ink2">
                <p className="italic">«{m.transkript}»</p>
                {m.transkript_quelle && (
                  <details className="mt-1 text-xs text-ink3">
                    <summary className="cursor-pointer">{(m.transkript_sprache ?? 'de') === 'de' ? 'So wurde es gesprochen · Text ist bereinigt' : `Original (${{ sq: 'Albanisch', pt: 'Portugiesisch', it: 'Italienisch', fr: 'Französisch', es: 'Spanisch', ar: 'Arabisch', pl: 'Polnisch', en: 'Englisch' }[m.transkript_sprache ?? ''] ?? 'andere Sprache'}) · automatisch übersetzt`}</summary>
                    <p className="mt-1 italic" dir="auto">{m.transkript_quelle}</p>
                  </details>
                )}
              </div>
            )}
            {!m.transkript && m.audio_pfad && (
              <p className="flex flex-wrap items-center gap-2 text-xs text-ink3">
                {transkriptLaeuft ? 'Text wird erstellt …' : 'Noch kein Text zur Sprachnotiz.'}
                {!transkriptLaeuft && <button type="button" className="btn-ghost px-2 py-0.5 text-xs" onClick={() => void transkribieren(m.id)}>Text erstellen</button>}
              </p>
            )}
            {m.audio_pfad && (
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => void sprachnotizAnhoeren(m.audio_pfad!)} className="btn-ghost">▶ Sprachnotiz{m.audio_sekunden ? ` · ${m.audio_sekunden} Sek.` : ''}</button>
                {audioUrl && <audio controls autoPlay src={audioUrl} className="h-8 flex-1" />}
              </div>
            )}
            {m.team && (
              <Link to={`/cockpit?woche=${m.datum}&tag=${m.datum}&team=${m.team.id}&meldung=${m.id}&rapport=${rapport.id}`} className="inline-block link">
                Diese Woche in der Wochenübersicht anschauen ›
              </Link>
            )}
          </div>
        );
      })()}
      {rapport.zusatzauftrag && (
        <div className={'text-sm ' + (rapport.tagesmeldung || herkunft.vomBuero ? 'border-t border-line pt-2.5' : '')}>
          <p>
            <strong>Bestellt von {rapport.zusatzauftrag.besteller_name}</strong> {KANAL_TEXT[rapport.zusatzauftrag.kanal] ?? rapport.zusatzauftrag.kanal}
            {' '}am {tagKurz(rapport.zusatzauftrag.bestellt_am)}
          </p>
          <p className="text-ink2">
            {taetigkeitText(rapport.zusatzauftrag.taetigkeit)}
            {rapport.zusatzauftrag.geplant_fuer && <> · geplant für {terminText(rapport.zusatzauftrag.geplant_fuer, rapport.zusatzauftrag.geplant_bis)}</>}
            {rapport.zusatzauftrag.notiz && <> · {rapport.zusatzauftrag.notiz}</>}
          </p>
          <Link to="/zusatzauftrag" className="tippflaeche mt-1 inline-block text-xs link">Zu den Zusatzaufträgen ›</Link>
        </div>
      )}
      {!rapport.tagesmeldung && !herkunft.vomBuero && (
        <p className="text-xs text-ink3">Zu diesem Rapport ist keine Tagesmeldung verknüpft (älterer Rapport).</p>
      )}
    </div>
  );

  const tarifHinweisZeile = entwurf && tarifWarnung && (
    <p className={'mb-4 rounded-xl px-4 py-3 text-sm ' + (tarifWarnung.art === 'abgelaufen' ? 'bg-accent-soft text-accent-deep' : 'bg-amber-soft text-ink')} role="status">
      {tarifWarnung.text}
    </p>
  );

  // =========================================================================================================
  // Fassung B «Kopf mit Status + zwei Spalten»
  // =========================================================================================================
  if (fassung === 'b') {
    const statusLeiste = entwurf ? (
      <section className="card space-y-4" aria-labelledby="stand-titel">
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(16rem,22rem)_auto] lg:items-end lg:gap-6">
          <div className="lg:pb-1">{standTitel}</div>
          {empfaengerFeld}
          {sendenKnopf('lg:w-auto! lg:px-8')}
        </div>
        {fehlerZeile}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line pt-3">
          <span className="flex items-center gap-3">{pdfKnopf}{pdfFertig}</span>
          <div className="flex min-w-0 items-center gap-3">
            <span className="text-sm text-ink3">Eigenes Dokument statt PDF</span>
            <div className="min-w-[9rem]">{anhangFeld}</div>
          </div>
          <div className="lg:ml-auto">{verwerfenTeil}</div>
        </div>
        <div className="space-y-0.5">{empfaengerHinweis}{betreffHinweis}</div>
      </section>
    ) : (
      <section className={'card relative space-y-3 overflow-hidden' + (stand.frist ? ' pl-6' : '')} aria-labelledby="stand-titel">
        {fristStrich}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:gap-6">
          <div className="min-w-0 flex-1">{standTitel}</div>
          {unterschrift && rapport.status === 'bestaetigt' && (
            <div className="lg:w-72">{unterschriftBild('h-14')}</div>
          )}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            {nachfrageMoeglich && nachfrageKnopf('lg:w-auto! lg:px-6')}
            {unterschriftPdf}
            {kundenlinkKnopf}
            {whatsapp}
          </div>
        </div>
        {nachfrageHinweis}
        {nachfrageMeldung}
        {pdfFertig && <p>{pdfFertig}</p>}
        {fehlerZeile}
      </section>
    );

    // Rechte Spalte: die letzte Karte wächst, damit beide Spalten gleich hoch enden
    const rechts: { key: string; titel: string; zusatz?: string; rechts?: ReactNode; inhalt: ReactNode }[] = [
      { key: 'bilder', titel: 'Bilder zum Rapport', rechts: bilderKnopf, inhalt: bilderInhalt },
    ];
    if (!entwurf) rechts.push({ key: 'verlauf', titel: 'Verlauf', inhalt: verlaufInhalt });
    if (hatUrsprung) rechts.push({ key: 'ursprung', titel: 'Ursprung', zusatz: 'Meldung und Bestellung', inhalt: ursprungInhalt });

    return (
      <Shell zurueck breitAmPc krume={rapport.nummer ?? 'Regierapport'}>
        {tarifHinweisZeile}
        <div className="space-y-6">
          {kopf(false)}
          {rueckfrageKarte}
          {statusLeiste}
          <div className="grid gap-6 lg:grid-cols-2 lg:items-stretch">
            <div className="flex min-w-0 flex-col gap-6">
              <section className="card">
                {ueberschrift('Was gemacht wurde', 'Text für Rapport und Kunde', textRechts)}
                {textInhalt}
              </section>
              <section className="card lg:flex-1">
                {ueberschrift('Positionen', 'SGUV 2026/27')}
                {positionenInhalt}
              </section>
            </div>
            <div className="flex min-w-0 flex-col gap-6">
              {rechts.map((k, i) => (
                <section key={k.key} className={'card' + (i === rechts.length - 1 ? ' lg:flex-1' : '')}>
                  {ueberschrift(k.titel, k.zusatz, k.rechts)}
                  {k.inhalt}
                </section>
              ))}
            </div>
          </div>
        </div>
      </Shell>
    );
  }

  // =========================================================================================================
  // Fassung A «Dokument + Seitenleiste» (Standard)
  // =========================================================================================================
  const statusKarte = entwurf ? (
    <section className="card space-y-4" aria-labelledby="stand-titel">
      {standTitel}
      <div className="space-y-1">{empfaengerFeld}{empfaengerHinweis}</div>
      {sendenKnopf()}
      {fehlerZeile}
      {betreffHinweis}
      <div className="space-y-2 border-t border-line pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm text-ink2">PDF, das mitgeht</span>
          <span className="flex items-center gap-3">{pdfFertig}{pdfKnopf}</span>
        </div>
        <div>
          <p className="lbl">Eigenes Dokument statt PDF (optional)</p>
          {anhangFeld}
        </div>
      </div>
      {verwerfenTeil && <div className="border-t border-line pt-3">{verwerfenTeil}</div>}
    </section>
  ) : (
    <section className={'card relative space-y-4 overflow-hidden' + (stand.frist ? ' pl-6' : '')} aria-labelledby="stand-titel">
      {fristStrich}
      {standTitel}
      {unterschriftBild('h-24')}
      {nachfrageMoeglich && nachfrageKnopf('')}
      {unterschriftPdf}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
        {kundenlinkKnopf}
        {whatsapp}
      </div>
      {nachfrageHinweis}
      {nachfrageMeldung}
      {pdfFertig && <p>{pdfFertig}</p>}
      {fehlerZeile}
    </section>
  );

  const abschnitt = 'px-5 py-5 lg:px-7 lg:py-6';
  return (
    <Shell zurueck lesebreiteAmPc krume={rapport.nummer ?? 'Regierapport'}>
      {tarifHinweisZeile}
      <div className="space-y-6">
        {kopf(true)}
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start xl:grid-cols-[minmax(0,1fr)_380px] xl:gap-8 2xl:grid-cols-[minmax(0,1fr)_400px]">
          {/* Links der Rapport, wie er gelesen wird: was gemacht wurde, was es kostet, die Bilder */}
          <div className="min-w-0 space-y-6">
            {rueckfrageKarte}
            <article className="card !p-0" aria-label="Regierapport">
              <section className={abschnitt}>
                {ueberschrift('Was gemacht wurde', 'Text für Rapport und Kunde', textRechts)}
                {textInhalt}
              </section>
              <section className={'border-t border-line ' + abschnitt}>
                {ueberschrift('Positionen', 'SGUV 2026/27')}
                {positionenInhalt}
              </section>
              <section className={'border-t border-line ' + abschnitt}>
                {ueberschrift('Bilder zum Rapport', undefined, bilderKnopf)}
                {bilderInhalt}
              </section>
            </article>
          </div>
          {/* Rechts schmal und mitlaufend: Stand und Hauptaktion, Verlauf, Ursprung */}
          <aside ref={mitlaufen.ref} style={{ top: mitlaufen.oben }} className="min-w-0 space-y-4 lg:sticky">
            {statusKarte}
            {!entwurf && (
              <section className="card">
                <p className="lbl">Verlauf</p>
                {verlaufInhalt}
              </section>
            )}
            {hatUrsprung && (
              <section className="card">
                <p className="lbl">Ursprung · Meldung und Bestellung</p>
                {ursprungInhalt}
              </section>
            )}
          </aside>
        </div>
      </div>
    </Shell>
  );
}

/**
 * Seitenleiste mitlaufen lassen (T-51): passt sie in den Bildschirm, klebt sie oben (24 px); ist sie länger, klebt sie
 * mit ihrem unteren Rand — so ist nie ein Teil unerreichbar (bei `top-6` allein verschwand das Ende einer langen Spalte).
 */
function useMitlaufen() {
  const [el, setEl] = useState<HTMLElement | null>(null);
  const [oben, setOben] = useState(24);
  useEffect(() => {
    if (!el) return;
    const rechnen = () => setOben(Math.min(24, window.innerHeight - el.offsetHeight - 24));
    rechnen();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(rechnen);
    ro?.observe(el);
    window.addEventListener('resize', rechnen);
    return () => { ro?.disconnect(); window.removeEventListener('resize', rechnen); };
  }, [el]);
  return { ref: setEl, oben };
}
