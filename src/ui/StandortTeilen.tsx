/**
 * Live-Standort auf dem Teamgerät (T-20, 0067). Nur in der Ansicht Chefmonteur und nur mit dem Schalter
 * `funk_standort` — Shell.tsx bindet diesen Teil sonst gar nicht ein, ohne Schalter fragt kein Code den Ort ab.
 *
 * Wer sendet: das Teamgerät = das Gerät in der Ansicht Chefmonteur mit gewähltem Team (persönlicher Chefmonteur-Zugang
 * oder Firmen-Zugang). Persönliche Monteur-Handys nie (Ansicht Monteur), Büro nie.
 *
 * Wann: nur solange Rapporto offen und sichtbar ist (kein Hintergrund, kein Service Worker), nur an Arbeitstagen von
 * Arbeitsbeginn bis Feierabend der Firma, nur nach der Einwilligung auf diesem Gerät, nicht während einer Pause.
 * Alle 60 s ein ungenauer Ort (höchstens 1 Min. alt, kein GPS-Dauerbetrieb); gesendet bei mehr als 50 m Bewegung,
 * sonst alle 2 Minuten. Solange geteilt wird, steht oben dauernd «Standort wird geteilt (Arbeitszeit)».
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { MapPin, MapPinOff, Pause, Play } from 'lucide-react';
import { iso } from '../lib/datum';
import { standortFenster } from '../lib/einstellungen';
import {
  einwilligungZuruecknehmen, EINWILLIGUNG_KEY, fensterText, imFenster, PAUSE_KEY, pauseGilt, runden, sollSenden, standortZustand,
  TAKT_MS, ZU_UNGENAU_M, type Punkt,
} from '../lib/standort';
import { standortMelden, standortPausieren } from '../lib/standort_dienst';
import { uhrzeit } from '../lib/zeiten';

const TEAM_KEY = 'teamgeraet-team-id';

const lies = (k: string): string | null => { try { return localStorage.getItem(k); } catch { return null; } };
const schreib = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* privat */ } };

export function StandortTeilen() {
  const [einwilligung, setEinwilligung] = useState(() => lies(EINWILLIGUNG_KEY));
  const [pauseTag, setPauseTag] = useState(() => lies(PAUSE_KEY));
  const [team, setTeam] = useState(() => lies(TEAM_KEY));
  const [offen, setOffen] = useState(() => imFenster(new Date(), standortFenster()));
  const [blockiert, setBlockiert] = useState(false);
  const [ohneOrtung] = useState(() => typeof navigator === 'undefined' || !('geolocation' in navigator));
  /** Zuletzt angekommen (Uhrzeit) und ein kurzer Hinweis, wenn der letzte Versuch nicht ging */
  const [zuletzt, setZuletzt] = useState<number | null>(null);
  const [hinweis, setHinweis] = useState<string | null>(null);
  const letzter = useRef<{ team: string; punkt: Punkt; zeit: number } | null>(null);
  const laeuft = useRef(false);

  const heute = iso(new Date());
  const pausiert = pauseGilt(pauseTag, heute);
  const darf = !!team && offen && einwilligung === 'ja' && !pausiert && !blockiert && !ohneOrtung;
  const darfJetzt = useRef(darf);
  useEffect(() => { darfJetzt.current = darf; });

  // Ein Durchgang: Fenster und Team prüfen, nur sichtbar und erlaubt den Ort holen, bei Bedarf senden
  const takt = useCallback(() => {
    const t = lies(TEAM_KEY);
    setTeam(t);
    const f = imFenster(new Date(), standortFenster());
    setOffen(f);
    if (document.visibilityState !== 'visible' || laeuft.current) return;
    if (!t || !f || lies(EINWILLIGUNG_KEY) !== 'ja' || pauseGilt(lies(PAUSE_KEY), iso(new Date())) || !darfJetzt.current) return;
    laeuft.current = true;
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          // Wieder geprüft: zwischen Frage und Antwort kann die App verdeckt, pausiert oder das Fenster zu sein
          if (document.visibilityState !== 'visible' || !darfJetzt.current) return;
          if (pos.coords.accuracy > ZU_UNGENAU_M) { setHinweis('Ort zu ungenau — nichts gesendet.'); return; }
          const p = { lat: pos.coords.latitude, lon: pos.coords.longitude };
          const jetzt = Date.now();
          const vorher = letzter.current && letzter.current.team === t ? letzter.current : null;
          if (!sollSenden(vorher, p, jetzt)) return;
          const r = await standortMelden(t, p, pos.coords.accuracy);
          if (r.ok) {
            letzter.current = { team: t, punkt: runden(p), zeit: jetzt };
            setZuletzt(jetzt);
            setHinweis(null);
          } else {
            setHinweis(r.grund === 'netz' ? 'Kein Netz — der nächste Versuch kommt von selbst.' : r.text);
            if (r.grund === 'zeit') setOffen(false);
          }
        } finally {
          laeuft.current = false;
        }
      },
      (e) => {
        laeuft.current = false;
        // Abgelehnt: nichts erzwingen, nicht nochmals fragen — nur der Hinweis, bis jemand selbst «Nochmals» tippt
        if (e.code === e.PERMISSION_DENIED) setBlockiert(true);
        else setHinweis('Ort gerade nicht gefunden — der nächste Versuch kommt von selbst.');
      },
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 20_000 },
    );
  }, []);

  // Takt nur, solange geteilt werden darf; sichtbar werden = sofort ein Durchgang. Kein Hintergrund (Regel 0067).
  useEffect(() => {
    const sichtbar = () => { if (document.visibilityState === 'visible') takt(); };
    document.addEventListener('visibilitychange', sichtbar);
    const uhr = setInterval(takt, TAKT_MS);
    if (darf) takt();
    return () => { document.removeEventListener('visibilitychange', sichtbar); clearInterval(uhr); };
  }, [takt, darf]);

  // Browser-Recht beobachten (fragt den Ort nicht ab): blockiert → Hinweis; wieder erlaubt → weiter
  useEffect(() => {
    if (einwilligung !== 'ja' || ohneOrtung || !navigator.permissions?.query) return;
    let status: PermissionStatus | null = null;
    const pruefen = () => setBlockiert(status?.state === 'denied');
    void navigator.permissions.query({ name: 'geolocation' as PermissionName }).then((s) => { status = s; pruefen(); s.addEventListener('change', pruefen); }).catch(() => undefined);
    return () => status?.removeEventListener('change', pruefen);
  }, [einwilligung, ohneOrtung]);

  const zustand = standortZustand({ team, offen, einwilligung, ohneOrtung, blockiert, pausiert });

  async function pausieren() {
    schreib(PAUSE_KEY, heute);
    setPauseTag(heute);
    letzter.current = null;
    if (team) {
      const r = await standortPausieren(team);
      setHinweis(r.ok ? null : r.grund === 'netz' ? 'Kein Netz — das Büro sieht den letzten Ort noch höchstens 15 Minuten.' : r.text);
    }
  }
  function weiter() {
    schreib(PAUSE_KEY, null);
    setPauseTag(null);
    setHinweis(null);
  }
  function einwilligen(ja: boolean) {
    schreib(EINWILLIGUNG_KEY, ja ? 'ja' : 'nein');
    setEinwilligung(ja ? 'ja' : 'nein');
    setHinweis(null);
  }
  /** «Nicht mehr teilen»: Einwilligung zurück auf «nein», Ort in der Datenbank sofort weg (E-14) */
  async function aufhoeren() {
    setEinwilligung('nein');
    setPauseTag(null);
    letzter.current = null;
    setHinweis(await einwilligungZuruecknehmen(schreib, team, standortPausieren));
  }
  // Dezent, zweitrangig neben «Pausieren»/«Wieder teilen» — in der kleinen Zeile darunter
  const aufhoerenKnopf = (
    <button type="button" onClick={() => void aufhoeren()} className="-my-1 inline-flex min-h-6 shrink-0 items-center font-medium text-ink3 underline-offset-2 hover:text-ink2 hover:underline">
      Nicht mehr teilen
    </button>
  );

  if (zustand === 'warten') return null;
  const fenster = standortFenster();

  if (zustand === 'fragen') {
    return (
      <section className="border-b border-line bg-surface" aria-labelledby="standort-frage">
        <div className="mx-auto max-w-md space-y-3 px-5 py-4">
          <p id="standort-frage" className="flex items-center gap-2 text-[15px] font-semibold text-ink">
            <span className="grid h-8 w-8 place-items-center rounded-full bg-steel-soft text-steel"><MapPin size={16} aria-hidden="true" /></span>
            Standort fürs Büro teilen?
          </p>
          <ul className="space-y-1.5 text-sm leading-snug text-ink2">
            <li>Das Büro sieht auf der Karte, wo euer Team gerade arbeitet — auf etwa 50 Meter genau.</li>
            <li>Nur während der Arbeitszeit und nur, solange Rapporto offen ist.</li>
            <li>Kein Verlauf: gespeichert ist nur der letzte Ort. Nach Feierabend ist er gelöscht.</li>
            <li>Pausieren oder ganz aufhören geht jederzeit.</li>
          </ul>
          <p className="text-xs text-ink3">Arbeitszeit {fensterText(fenster)}</p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-ghost" onClick={() => einwilligen(false)}>Nicht teilen</button>
            <button type="button" className="cta py-2 text-sm" onClick={() => einwilligen(true)}>Einverstanden</button>
          </div>
        </div>
      </section>
    );
  }

  // Schmale Zeile unter der Kopfzeile — bleibt beim Scrollen stehen (sitzt im klebenden Kopf der Shell)
  const zeile = (inhalt: ReactNode, klasse: string) => (
    <div className={'border-b ' + klasse} role="status">
      <div className="mx-auto flex max-w-md items-center gap-2.5 px-5 py-2 text-[13px]">{inhalt}</div>
    </div>
  );

  if (zustand === 'teilt') {
    return zeile(
      <>
        <span className="standort-puls" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-good-deep">Standort wird geteilt (Arbeitszeit)</span>
          <span className="flex items-center gap-1.5 text-[11.5px] text-ink3">
            <span className="min-w-0 truncate">
              {hinweis ?? (zuletzt ? <>zuletzt gesendet <span>{uhrzeit(new Date(zuletzt).getHours() * 60 + new Date(zuletzt).getMinutes())}</span></> : <span>bis {uhrzeit(fenster.feierabend)}</span>)}
            </span>
            <span aria-hidden="true">·</span>
            {aufhoerenKnopf}
          </span>
        </span>
        <button type="button" onClick={() => void pausieren()} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line-strong bg-white px-2.5 py-1 text-xs font-semibold text-ink2 hover:bg-surface-2">
          <Pause size={12} aria-hidden="true" />Pausieren
        </button>
      </>,
      'border-good/25 bg-good-soft',
    );
  }
  if (zustand === 'pausiert') {
    return zeile(
      <>
        <Pause size={14} className="shrink-0 text-ink3" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-ink">Standort pausiert</span>
          {/* Hinweis darf umbrechen — gekürzt fehlte das Wichtige («… statt eu…») */}
          <span className="flex flex-wrap items-center gap-x-1.5 text-[11.5px] leading-snug text-ink3">
            <span className="min-w-0">{hinweis ?? 'Das Büro sieht «pausiert» statt eures Orts.'}</span>
            <span aria-hidden="true">·</span>
            {aufhoerenKnopf}
          </span>
        </span>
        <button type="button" onClick={weiter} className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line-strong bg-white px-2.5 py-1 text-xs font-semibold text-ink2 hover:bg-surface-2">
          <Play size={12} aria-hidden="true" />Wieder teilen
        </button>
      </>,
      'border-line bg-surface-2',
    );
  }
  if (zustand === 'blockiert' || zustand === 'ohne') {
    return zeile(
      <>
        <MapPinOff size={14} className="shrink-0 text-amber-deep" aria-hidden="true" />
        <span className="min-w-0 flex-1 text-amber-deep">
          <span className="block font-semibold">{zustand === 'ohne' ? 'Dieses Gerät kann keinen Standort bestimmen.' : 'Standort im Browser blockiert'}</span>
          {zustand === 'blockiert' && <span className="block text-[11.5px]">Das Büro sieht euer Team nicht auf der Karte. Freigeben in den Einstellungen des Browsers.</span>}
        </span>
        {zustand === 'blockiert' && (
          <button type="button" onClick={() => { setBlockiert(false); setHinweis(null); }} className="shrink-0 rounded-full border border-amber/40 bg-white px-2.5 py-1 text-xs font-semibold text-amber-deep">Nochmals</button>
        )}
      </>,
      'border-amber/30 bg-amber-soft',
    );
  }
  // nein: einmal abgelehnt — still, aber sichtbar und umkehrbar
  return zeile(
    <>
      <MapPinOff size={14} className="shrink-0 text-ink3" aria-hidden="true" />
      <span className="min-w-0 flex-1 text-ink3">
        <span className="block">Standort wird nicht geteilt.</span>
        {hinweis && <span className="block truncate text-[11.5px]">{hinweis}</span>}
      </span>
      <button type="button" onClick={() => einwilligen(true)} className="shrink-0 text-xs font-semibold text-steel hover:underline">Doch teilen</button>
    </>,
    'border-line bg-surface',
  );
}
