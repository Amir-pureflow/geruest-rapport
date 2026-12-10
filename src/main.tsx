import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import './index.css';
import { registerSW } from 'virtual:pwa-register';
import { Start } from './seiten/Start';
import { Ansicht } from './seiten/Ansicht';
import { Anmelden } from './seiten/Anmelden';
import { Erfassung } from './seiten/Erfassung';
import { Cockpit } from './seiten/Cockpit';
import { Tag } from './seiten/Tag';
import { Export } from './seiten/Export';
import { Verwaltung } from './seiten/verwaltung/Verwaltung';
// Posteingang (24.10.2026): klein und fürs Teamgerät ohne Netz — nicht nachladen
import { Posteingang } from './seiten/Posteingang';
import { empfaengerFuer } from './lib/posteingang';
// Materialliste (T-17): Teamgerät meldet auch ohne Netz — nicht nachladen
import { Material } from './seiten/Material';
// Regie-Seiten: nur erreichbar, wenn die Firma mit Regie arbeitet (Firmen-Schalter MODUS_ERFASSUNG).
// Nachgeladen, damit der Start schnell bleibt — und gleich nach dem Start im Hintergrund vorgeladen (siehe vorladen()),
// damit der erste Klick auf «Regierapporte» nicht erst auf den Code warten muss (08.10.2026: weisses Aufblitzen).
import { lazy, Suspense } from 'react';
const NACHLADEN = {
  zusatzauftrag: () => import('./seiten/Zusatzauftrag'),
  regieListe: () => import('./seiten/RegieListe'),
  regieDetail: () => import('./seiten/RegieDetail'),
  regieVorschau: () => import('./seiten/RegieVorschau'),
  regieErstellen: () => import('./seiten/RegieErstellen'),
  auswertung: () => import('./seiten/Auswertung'),
  planung: () => import('./seiten/Planung'),
  // Tageskarte (24.10.2026) — MapLibre lädt erst die Seite, wenn sie gezeigt wird
  karte: () => import('./seiten/Karte'),
  bestaetigung: () => import('./seiten/Bestaetigung'),
  nachtragLink: () => import('./seiten/NachtragLink'),
  // Baustellen-Chat (T-19, funk_chat)
  chat: () => import('./seiten/Chat'),
  // Bautagebuch (T-69, funk_bautagebuch)
  bautagebuch: () => import('./seiten/Bautagebuch'),
};
const Zusatzauftrag = lazy(() => NACHLADEN.zusatzauftrag().then((m) => ({ default: m.Zusatzauftrag })));
const RegieListe = lazy(() => NACHLADEN.regieListe().then((m) => ({ default: m.RegieListe })));
const RegieDetail = lazy(() => NACHLADEN.regieDetail().then((m) => ({ default: m.RegieDetail })));
const RegieVorschau = lazy(() => NACHLADEN.regieVorschau().then((m) => ({ default: m.RegieVorschau })));
const RegieErstellen = lazy(() => NACHLADEN.regieErstellen().then((m) => ({ default: m.RegieErstellen })));
const Auswertung = lazy(() => NACHLADEN.auswertung().then((m) => ({ default: m.Auswertung })));
const Planung = lazy(() => NACHLADEN.planung().then((m) => ({ default: m.Planung })));
const Tageskarte = lazy(() => NACHLADEN.karte().then((m) => ({ default: m.Karte })));
const Bestaetigung = lazy(() => NACHLADEN.bestaetigung().then((m) => ({ default: m.Bestaetigung })));
const NachtragLink = lazy(() => NACHLADEN.nachtragLink().then((m) => ({ default: m.NachtragLink })));
const ChatListe = lazy(() => NACHLADEN.chat().then((m) => ({ default: m.ChatListe })));
const ChatBaustelle = lazy(() => NACHLADEN.chat().then((m) => ({ default: m.ChatBaustelle })));
const Bautagebuch = lazy(() => NACHLADEN.bautagebuch().then((m) => ({ default: m.Bautagebuch })));

/** Kundenlinks ohne Konto: /b/:token (Regierapport) und /n/:token (Nachtrag, T-9). */
function kundenlink(): boolean {
  const p = window.location.pathname;
  return p.startsWith('/b/') || p.startsWith('/n/');
}

/** Nach dem Start, wenn der Browser Luft hat: die nachgeladenen Seiten schon holen (ohne Regie nur den Zusatzauftrag). */
function vorladen(regie: boolean) {
  const los = () => {
    void NACHLADEN.zusatzauftrag().catch(() => undefined);
    if (!regie) return;
    for (const [k, f] of Object.entries(NACHLADEN)) if (k !== 'zusatzauftrag') void f().catch(() => undefined);
  };
  if ('requestIdleCallback' in window) (window as unknown as { requestIdleCallback: (f: () => void) => void }).requestIdleCallback(los);
  else setTimeout(los, 1500);
}

/**
 * Büro (Ansicht mit Planung): die Tageskarte schon vorbereiten — Seite, MapLibre, Worker, Stil von swisstopo —, damit sie
 * beim Öffnen sofort steht. Teamgeräte haben keine Planung und laden nichts davon (MapLibre ist gross); am Handy
 * (Bauführer unterwegs, Mobilnetz) auch nicht — nur am PC-Bildschirm.
 */
function karteVorladen() {
  if (!window.matchMedia('(min-width: 1024px)').matches) return;
  const los = () => {
    void NACHLADEN.karte().catch(() => undefined);
    void import('./ui/kartenstil').then((k) => k.vorwaermen()).catch(() => undefined);
  };
  // Erst nach dem Start der Übersicht, damit deren Daten Vorrang haben
  setTimeout(() => {
    if ('requestIdleCallback' in window) (window as unknown as { requestIdleCallback: (f: () => void) => void }).requestIdleCallback(los);
    else los();
  }, 2000);
}

/** Solange eine Seite zum ersten Mal lädt: ruhiger Grund statt einer weissen Fläche. */
function SeiteLaedt() {
  return <div className="min-h-dvh bg-ground" aria-busy="true" />;
}
import { Shell } from './ui/Shell';
import { NeuEinfuehrung } from './ui/NeuEinfuehrung';
import { ansichten, ANSICHT_LABEL, ansichtSetzen } from './lib/ansicht';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { startAutoFlush, flushNachSupabase } from './lib/db';
import { supabase } from './lib/supabase';
import { seitenFuer, useAnsicht, type Ansicht as AnsichtKey } from './lib/ansicht';
import { einstellungen, einstellungenLaden } from './lib/einstellungen';
import { englischAnwenden } from './lib/englisch';
import { albanischAnwenden } from './lib/albanisch';
import { hintergrundAnwenden } from './lib/hintergrund';
import { landAnzeigeAnwenden } from './lib/land';
import { meldungsBereicheAnlegen } from './ui/Meldung';
import { abmelden, angemeldet, geraetAufraeumen, personLaden, ungesendet, zugangAusSitzung, zugangPruefen } from './lib/konto';
import { eingabeOffen, formularBeruehrt, formularVerlassen, jetztEinspielen, letzteEingabe, type Anlass } from './lib/aktualisierung';

// Regie, Zusatzaufträge, Kundenlink und Board waren vom 20.09. bis 02.10.2026 ganz draussen (Bauführer: SORBA macht das).
// Seit 02.10. gibt es sie wieder, aber nur für Firmen, die das wollen — Schalter in der Zeile der Firma
// (Verwaltung → Einstellungen). Gerüst GmbH (Arbnor) läuft ohne, We-Plan mit. Das Archiv in
// archiv/regie-und-board/ bleibt als Nachschlagewerk stehen.
//
// Seit Migration 0019 ist die Anmeldung Pflicht: eine Datenbank für alle Firmen, und die Datenbank
// zeigt nur die Zeilen der angemeldeten Firma. Ohne Anmeldung gibt es keine einzige Zeile — darum
// gibt es auch keine anonyme Sitzung mehr.

// Klassischer Hintergrund (T-40, 0072) schon vor dem ersten Bild — aus dem Stand im Gerät, ohne Aufblitzen des grauen Grunds
hintergrundAnwenden();
// Deutschland-Fassung (T-54, 0075): Begriffe und Beträge aus dem Stand im Gerät — bei CH bleibt alles aus. Der Kundenlink
// /b/ setzt das Land selbst aus der Antwort des Servers (Bestaetigung.tsx), nicht aus dem Gerät.
if (!kundenlink()) landAnzeigeAnwenden();

if (supabase) {
  const client = supabase;
  startAutoFlush(() => flushNachSupabase(client));
  // Sitzung weg (abgemeldet, Konto gelöscht, Zugang abgelaufen): zur Anmeldung, statt mit einer Oberfläche weiterzumachen,
  // in der jedes Speichern scheitert (10.10.2026). Was in der Warteschlange liegt, bleibt auf dem Gerät.
  // Team, Rolle und Zwischenspeicher gehören zur alten Anmeldung und gehen mit (13.10.2026) — wie beim Abmelden von Hand.
  let hatteSitzung = false;
  client.auth.onAuthStateChange((ereignis, sitzung) => {
    if (sitzung) hatteSitzung = true;
    if (ereignis === 'SIGNED_OUT' && hatteSitzung) { hatteSitzung = false; geraetAufraeumen(); location.replace('/'); }
  });
}

// Neue Version holen, auch wenn der Tab den ganzen Tag offen bleibt (Bauführer-PC):
// stündlich nachschauen. Handy: die installierte App läuft oft tagelang aus dem Hintergrund weiter, der Stunden-Takt
// ruht dort — darum auch beim Zurückholen in den Vordergrund nachschauen (09.10.2026: Amir sah noch die alte Erfassung).
//
// Eingespielt wird sie seit 13.10.2026 nicht mehr sofort, sondern im ruhigen Moment (lib/aktualisierung.ts): wenn die
// App in den Hintergrund geht oder man die Seite wechselt — nie mitten in einer angefangenen Tagesmeldung. Vorher lud
// `autoUpdate` die Seite neu, sobald das Handy kurz in der Tasche war, und Zeiten, Häkchen und Sprachnotiz waren weg.
let neueFassungSeit: number | null = null;
const fassungEinspielen = registerSW({
  immediate: true,
  onNeedRefresh() {
    neueFassungSeit ??= Date.now();
    if (document.visibilityState === 'hidden') neueFassungVersuchen('hintergrund');
  },
  onRegisteredSW(_url, reg) {
    if (!reg) return;
    setInterval(() => void reg.update(), 60 * 60 * 1000);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && navigator.onLine) void reg.update();
    });
  },
});

/** Wartet eine neue Fassung, und geht dabei nichts verloren? Dann jetzt (lädt die Seite neu). */
function neueFassungVersuchen(anlass: Anlass) {
  if (neueFassungSeit === null) return;
  if (!jetztEinspielen({ anlass, eingabe: eingabeOffen(), wartetSeit: neueFassungSeit, jetzt: Date.now(), letzteEingabe: letzteEingabe() })) return;
  neueFassungSeit = null;
  void fassungEinspielen(true);
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') neueFassungVersuchen('hintergrund');
});
// Getippt wird in Feldern auf jeder Seite (Verwaltung, Korrektur …): bis man die Seite wechselt, gilt das als offen
document.addEventListener('input', () => formularBeruehrt(), true);

/** Seitenwechsel: die Felder der alten Seite gibt es nicht mehr — ein guter Moment für eine wartende neue Fassung. */
function NeueFassungBeiSeitenwechsel() {
  const { pathname } = useLocation();
  useEffect(() => {
    formularVerlassen();
    neueFassungVersuchen('navigation');
    // Neue Seite beginnt oben (15.11.2026) — vorher blieb man mitten auf der alten Scrollhöhe
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

/** Link zu einer Seite, die die gewählte Ansicht nicht hat: erklären und wechseln lassen, nicht stumm umleiten. */
function FremdeSeite({ ansicht }: { ansicht: AnsichtKey }) {
  const { pathname, search } = useLocation();
  const navigiere = useNavigate();
  const seite = pathname.split('/')[1];
  const passende = ansichten().filter((a) => seitenFuer(a.key).includes(seite));
  function wechseln(zu: AnsichtKey) {
    ansichtSetzen(zu);
    navigiere(pathname + search, { replace: true });
  }
  return (
    <Shell zurueck>
      <div className="card space-y-3">
        <p className="font-display text-lg font-bold">Diese Seite gehört nicht zur Ansicht «{ANSICHT_LABEL[ansicht]}»</p>
        {passende.length > 0 ? (
          <>
            <p className="text-sm text-ink2">Sie ist Teil von: {passende.map((a) => a.titel).join(', ')}. Ansicht wechseln und dort weitermachen?</p>
            <div className="flex flex-wrap gap-2">
              {passende.map((a) => (
                <button key={a.key} type="button" className="btn-ghost" onClick={() => wechseln(a.key)}>Als {a.titel} öffnen</button>
              ))}
            </div>
          </>
        ) : (
          <p className="text-sm text-ink2">Diese Adresse gibt es nicht.</p>
        )}
        <Link to="/" className="tippflaeche block text-sm link">‹ Zur Übersicht</Link>
      </div>
    </Shell>
  );
}

/**
 * Angemeldet, aber ohne Firma. Zwei Fälle (13.10.2026): die Person ist im Büro auf inaktiv gesetzt (persönlicher Zugang,
 * 0034) — dann ein Satz ohne Technik; oder der Zugang ist gar keiner Firma zugeordnet — das betrifft nur die Einrichtung.
 */
function OhneFirma({ stand }: { stand: 'inaktiv' | 'ohne_firma' }) {
  const [email, setEmail] = useState('');
  const [offen, setOffen] = useState<number | null>(null);
  useEffect(() => { void supabase?.auth.getSession().then(({ data }) => setEmail(data.session?.user.email ?? '')); }, []);
  async function abmeldenFragen() {
    // Wartet noch etwas auf dem Gerät? Erst sagen, beim zweiten Tipp abmelden.
    if (offen === null) {
      const n = await ungesendet();
      if (n > 0) { setOffen(n); return; }
    }
    await abmelden();
    location.replace('/');
  }
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5">
      <div className="card space-y-3">
        {stand === 'inaktiv' ? (
          <>
            <p className="font-display text-lg font-bold">Dein Zugang ist nicht aktiv</p>
            <p className="text-sm text-ink2">Bitte im Büro melden. Sobald du dort wieder aktiv gesetzt bist, geht es hier weiter.</p>
            <p className="text-xs text-ink3">Angemeldet als <span className="font-mono">{email || '…'}</span></p>
          </>
        ) : (
          <>
            <p className="font-display text-lg font-bold">Dieser Zugang gehört zu keiner Firma</p>
            <p className="text-sm text-ink2">Angemeldet als <span className="font-mono">{email || '…'}</span>. Zu diesem Zugang ist keine Firma eingetragen, darum gibt es nichts zu sehen und nichts zu speichern.</p>
            <p className="text-sm text-ink3">Mit einem anderen Zugang anmelden — oder PureFlow bitten, den Zugang der Firma zuzuordnen (Tabelle «benutzer»).</p>
          </>
        )}
        {offen !== null && (
          <p className="rounded-mittel bg-amber-soft px-3 py-2 text-sm text-amber-deep">
            Noch {offen} Meldung{offen === 1 ? '' : 'en'} nicht gesendet — trotzdem abmelden? Sie bleiben auf diesem Gerät und gehen raus, sobald die Firma hier wieder angemeldet ist.
          </p>
        )}
        <button type="button" className="btn-ghost" onClick={() => void abmeldenFragen()}>{offen !== null ? 'Trotzdem abmelden' : 'Abmelden'}</button>
      </div>
    </main>
  );
}

function App() {
  const ansicht = useAnsicht();
  const [bereit, setBereit] = useState(!supabase);
  // Ohne Sitzung liefert die Datenbank leere Listen — dann lieber den Grund zeigen als «Keine Teams».
  const [sitzung, setSitzung] = useState(!supabase);
  /** Angemeldet, aber die Datenbank kennt keine Firma dazu (10.10.2026: «Team weg», «row-level security») — oder die Person ist inaktiv. */
  const [ohneFirma, setOhneFirma] = useState<'inaktiv' | 'ohne_firma' | null>(null);
  const mitKarte = sitzung && bereit && !!ansicht && seitenFuer(ansicht).includes('planung');
  useEffect(() => { if (mitKarte) karteVorladen(); }, [mitKarte]);

  /**
   * Beim Start: ist eine Firma angemeldet? Erst dann die Schalter dieser Firma laden.
   * Ohne Anmeldung liefert die Datenbank nichts, also hat auch das Laden keinen Sinn.
   */
  useEffect(() => {
    if (!supabase) return;
    void (async () => {
      const ok = await angemeldet().catch(() => false);
      setSitzung(ok);
      // Wer angemeldet ist, weiss die Sitzung auch ohne Netz — neue Meldungen tragen gleich das richtige Konto (zugang.ts)
      if (ok) await zugangAusSitzung().catch(() => undefined);
      const laden = (async () => {
        if (ok) await einstellungenLaden().catch(() => undefined);
        // Klassischer Hintergrund (T-40, 0072): jetzt nach dem frischen Stand der Firma
        hintergrundAnwenden();
        // Deutschland-Fassung (T-54): jetzt nach dem frischen Land der Firma (nicht auf den Kundenlinks)
        if (!kundenlink()) landAnzeigeAnwenden();
        // Englische Oberfläche: erst jetzt steht fest, ob es die Demo-Firma ist (lib/englisch.ts)
        englischAnwenden();
        // Baustelle auf Albanisch: Ansicht steht jetzt fest (persönlicher Zugang) — lib/albanisch.ts
        albanischAnwenden();
        // Persönlicher Zugang (0033): Ansicht und Person stehen fest, niemand muss wählen.
        if (ok) await personLaden().catch(() => undefined);
        if (ok) {
          const z = await zugangPruefen().catch(() => 'unklar' as const);
          setOhneFirma(z === 'inaktiv' || z === 'ohne_firma' ? z : null);
        }
      })();
      // Schwaches Netz (ein Balken, WLAN mit Anmeldeseite): nicht minutenlang weiss bleiben — nach 8 Sekunden mit dem
      // Stand im Gerät los (Regel #4), das Laden läuft im Hintergrund fertig.
      await Promise.race([laden, new Promise((r) => setTimeout(r, 8000))]);
      setBereit(true);
      if (ok) vorladen(einstellungen().erfassung === 'regie');
    })();
  }, []);

  if (!bereit) return null; // kurzer Moment beim Start

  // Niemand angemeldet: nur die Anmeldeseite, sonst nichts.
  // Die Kundenlinks /b/:token und /n/:token bleiben offen — die Bauleitung hat kein Konto und soll keines brauchen.
  if (!sitzung && !kundenlink()) {
    return (
      <BrowserRouter>
        <Routes>
          <Route path="*" element={<Anmelden />} />
        </Routes>
      </BrowserRouter>
    );
  }

  // Angemeldet, aber ohne Firma: sonst wären alle Listen leer und jedes Speichern meldete «row-level security».
  if (sitzung && ohneFirma && !kundenlink()) return <OhneFirma stand={ohneFirma} />;

  const hat = (seite: string) => sitzung && !!ansicht && seitenFuer(ansicht).includes(seite);

  return (
    <BrowserRouter>
      <NeueFassungBeiSeitenwechsel />
      {/* «Neu in Rapporto» (T-21): einmal nach dem Update, je Zugang und Ansicht-Gruppe; sonst über «Was ist neu» */}
      {sitzung && ansicht && !kundenlink() && <NeuEinfuehrung />}
      {/* Ein Rahmen für alle Seiten: Beim Seitenwechsel bleibt die alte Seite stehen, bis die neue da ist */}
      <Suspense fallback={<SeiteLaedt />}>
      <Routes>
        <Route path="/ansicht" element={<Ansicht />} />
        {(!ansicht || !sitzung) && <Route path="*" element={<Ansicht />} />}
        {sitzung && ansicht && <Route path="/" element={<Start />} />}
        {hat('erfassung') && <Route path="/erfassung" element={<Erfassung />} />}
        {hat('heute') && <Route path="/heute" element={<Tag />} />}
        {hat('cockpit') && <Route path="/cockpit" element={<Cockpit />} />}
        {hat('export') && <Route path="/export" element={<Export />} />}
        {hat('verwaltung') && <Route path="/verwaltung" element={<Verwaltung />} />}
        {hat('material') && <Route path="/material" element={<Material />} />}
        {sitzung && empfaengerFuer(ansicht) && <Route path="/posteingang" element={<Posteingang />} />}
        {/* Regie-Modus: Kundenlink ohne Login, Zusatzauftrag, Regierapporte, Auswertung, Planung */}
        {/* Immer, nicht nur im Regie-Modus (21.10.2026): Die Bauleitung ist nicht angemeldet, ihr Gerät kennt die Firma
            nicht — einstellungen() stand auf «wochenblatt», die Route fehlte und der Link aus der Mail zeigte «Wer bist du?». */}
        <Route path="/b/:token" element={<Bestaetigung />} />
        <Route path="/n/:token" element={<NachtragLink />} />
        {hat('zusatzauftrag') && <Route path="/zusatzauftrag" element={<Zusatzauftrag />} />}
        {hat('regie') && <Route path="/regie" element={<RegieListe />} />}
        {hat('regie') && <Route path="/regie/neu" element={<RegieVorschau />} />}
        {hat('regie') && <Route path="/regie/erstellen" element={<RegieErstellen />} />}
        {hat('regie') && <Route path="/regie/:id" element={<RegieDetail />} />}
        {hat('auswertung') && <Route path="/auswertung" element={<Auswertung />} />}
        {hat('planung') && <Route path="/planung" element={<Planung />} />}
        {hat('chat') && <Route path="/chat" element={<ChatListe />} />}
        {hat('chat') && <Route path="/chat/:id" element={<ChatBaustelle />} />}
        {/* Bautagebuch (T-69, 0076): /bautagebuch?baustelle=<id> öffnet gleich den Dialog für diese Baustelle */}
        {hat('bautagebuch') && <Route path="/bautagebuch" element={<Bautagebuch />} />}
        {/* Wer plant, sieht auch die Tageskarte (24.10.2026) */}
        {hat('planung') && <Route path="/karte" element={<Tageskarte />} />}
        {/* Das Board ist seit 06.10.2026 die Planung — alte Lesezeichen leiten weiter */}
        {hat('planung') && <Route path="/board" element={<Navigate to="/planung" replace />} />}
        {sitzung && ansicht && <Route path="*" element={<FremdeSeite ansicht={ansicht} />} />}
      </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

meldungsBereicheAnlegen();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
// Demo-Firma mit englischer Oberfläche: sofort mit dem Stand im Gerät übersetzen (lib/englisch.ts)
englischAnwenden();
// Baustelle auf Albanisch (Testfassung 19.11.2026): sofort mit der Wahl im Gerät (lib/albanisch.ts)
albanischAnwenden();
