import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ANSICHT_LABEL, festeAnsicht, useAnsicht, type Ansicht } from '../lib/ansicht';
import { ChevronRight, ChevronDown, LayoutDashboard, CalendarDays, CalendarRange, Download, Settings, PhoneCall, FileText, BarChart3, CalendarPlus, ArrowLeftRight, LogOut, Map as KarteIcon, Bell, Inbox, Package, MessagesSquare, Sparkles, NotebookText, type LucideIcon } from 'lucide-react';
import { einstellungen, funktion } from '../lib/einstellungen';
import { abmelden, ungesendet } from '../lib/konto';
import { eigeneFirma } from '../lib/einstellungen';
import { empfaengerFuer, usePosteingang } from '../lib/posteingang';
import { SpracheKnopf } from './SpracheKnopf';
import { useNeuKarten } from './neuKarten';
import { neuZeigen } from '../lib/neu';
import { StandortTeilen } from './StandortTeilen';
import { Wisch } from './Wisch';
import { Daten } from './Daten';

/**
 * Bildmarke: Gerüst als Netz — zwei Stiele, zwei Lagen, eine Strebe, und an den Knoten leuchtende Punkte
 * (die Daten, die die App verbindet). Roter Verlauf mit Lichtstreif (index.css `.marke`).
 */
export function Marke({ className = 'h-7 w-7' }: { className?: string }) {
  return (
    <span className={'marke ' + className} aria-hidden="true">
      <svg viewBox="0 0 24 24" className="relative h-[64%] w-[64%]" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round">
        <path d="M6 3.5v17M18 3.5v17" strokeWidth="2" opacity="0.95" />
        <path d="M6 9h12M6 15h12" strokeWidth="2" opacity="0.95" />
        <path d="M6 15l12-6" strokeWidth="1.6" opacity="0.7" />
        <circle cx="6" cy="9" r="1.9" fill="#fff" stroke="none" />
        <circle cx="18" cy="15" r="1.9" fill="#fff" stroke="none" />
        <circle cx="12" cy="12" r="1.4" fill="#ffd9d2" stroke="none" className="marke-knoten" />
      </svg>
    </span>
  );
}

/** Wortmarke «Rapporto» (Name seit 15.09.) — überall gleich, damit die App wiedererkennbar bleibt. Das «o» im roten Verlauf. */
export function Wortmarke({ gross = false }: { gross?: boolean }) {
  return (
    <span className={'font-semibold tracking-[-0.02em] ' + (gross ? 'text-2xl' : 'text-[15px]')}>
      Rapport<span className="wortmarke-akzent">o</span>
    </span>
  );
}

/** Kürzel aus dem Firmennamen für den runden Knopf: «Gerüst GmbH» wird «GG», «We-Plan» wird «WP». */
function kuerzel(name: string): string {
  const teile = name.split(/[\s-]+/).filter(Boolean);
  return (teile.slice(0, 2).map((t) => t[0]).join('') || '?').toUpperCase();
}

/**
 * Wer ist angemeldet und bei welcher Firma.
 *
 * Ein Knopf mit Kürzel, Firma und Rolle; dahinter die zwei Dinge, die man damit tut: Ansicht
 * wechseln und abmelden. Am Handy bleibt nur das Kürzel sichtbar, der Rest würde die Kopfzeile
 * sprengen. Vorher standen Firma, Rolle und «Abmelden» als drei lose Teile nebeneinander.
 *
 * `platz` sagt, wohin das Menü aufgeht: in der Kopfzeile nach unten und rechtsbündig, unten in
 * der Seitenleiste nach oben und linksbündig. Sonst läuft es aus dem Bild.
 */
function Konto({ ansicht, platz = 'kopf', schmal = false }: { ansicht: Ansicht; platz?: 'kopf' | 'leiste'; schmal?: boolean }) {
  const [offen, setOffen] = useState(false);
  /** Noch nicht gesendete Meldungen beim Tipp auf «Abmelden» — dann erst nachfragen (13.10.2026) */
  const [wartet, setWartet] = useState<number | null>(null);
  const huelle = useRef<HTMLDivElement | null>(null);
  const firma = eigeneFirma();
  // «Neu in Rapporto» (T-21) wieder aufrufen — nur, wenn es für diese Ansicht etwas Neues gibt
  const neu = useNeuKarten().length > 0;

  async function abmeldenFragen() {
    if (wartet === null) {
      const n = await ungesendet();
      if (n > 0) { setWartet(n); return; }
    }
    await abmelden();
    location.replace('/');
  }

  useEffect(() => { if (!offen) setWartet(null); }, [offen]);

  useEffect(() => {
    if (!offen) return;
    const zu = (ev: MouseEvent) => { if (huelle.current && !huelle.current.contains(ev.target as Node)) setOffen(false); };
    const esc = (ev: KeyboardEvent) => { if (ev.key === 'Escape') setOffen(false); };
    document.addEventListener('mousedown', zu);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', zu); document.removeEventListener('keydown', esc); };
  }, [offen]);

  const name = firma?.name ?? 'Angemeldet';
  return (
    <div ref={huelle} className="relative">
      <button
        type="button"
        onClick={() => setOffen((o) => !o)}
        aria-expanded={offen}
        aria-haspopup="menu"
        className={
          'flex max-w-[13rem] items-center gap-2 rounded-mittel border px-1.5 py-1 transition-colors ' + (schmal ? 'gap-0 ' : '') +
          (offen ? 'border-line-strong bg-surface-2' : 'border-line bg-surface hover:bg-surface-2')
        }
      >
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-surface-3 text-[11px] font-semibold tracking-tight text-ink2">
          <Daten>{kuerzel(name)}</Daten>
        </span>
        <span className={'hidden min-w-0 text-left ' + (schmal ? '' : 'sm:block')}>
          <span className="block truncate text-[12.5px] font-medium leading-tight text-ink"><Daten>{name}</Daten></span>
          <span className="block truncate text-[11px] leading-tight text-ink3">{ANSICHT_LABEL[ansicht]}</span>
        </span>
        {!schmal && <ChevronDown size={14} className={'shrink-0 text-ink3 transition-transform ' + (offen ? 'rotate-180' : '')} aria-hidden="true" />}
      </button>

      {offen && (
        <div
          role="menu"
          className={
            'absolute z-30 w-60 rounded-gross border border-line bg-surface p-1.5 shadow-[0_8px_24px_rgb(17_17_19/0.10)] ' +
            (platz === 'leiste' ? 'bottom-full left-0 mb-1.5' : 'right-0 mt-1.5')
          }
        >
          <div className="px-2.5 pb-1.5 pt-1">
            <p className="truncate text-[13px] font-semibold text-ink"><Daten>{name}</Daten></p>
            <p className="text-[11px] text-ink3">angemeldet als {ANSICHT_LABEL[ansicht]}</p>
          </div>
          <div className="my-1 border-t border-line" />
          {/* Persönlicher Zugang (0033): nur eine Ansicht, also nichts zu wechseln */}
          {!festeAnsicht() && <Link
            to="/ansicht"
            role="menuitem"
            onClick={() => setOffen(false)}
            className="flex items-center gap-2.5 rounded-klein px-2.5 py-2 text-[13px] text-ink2 transition-colors hover:bg-ground hover:text-ink"
          >
            <ArrowLeftRight size={15} strokeWidth={1.8} className="text-ink3" aria-hidden="true" />
            Ansicht wechseln
          </Link>}
          {neu && <button
            type="button"
            role="menuitem"
            onClick={() => { setOffen(false); neuZeigen(); }}
            className="flex w-full items-center gap-2.5 rounded-klein px-2.5 py-2 text-left text-[13px] text-ink2 transition-colors hover:bg-ground hover:text-ink"
          >
            <Sparkles size={15} strokeWidth={1.8} className="text-ink3" aria-hidden="true" />
            Was ist neu
          </button>}
          {/* Wartet noch etwas auf dem Gerät, erst sagen: es geht erst wieder raus, wenn diese Firma angemeldet ist */}
          {wartet !== null && (
            <p className="mx-1 my-1 rounded-klein bg-amber-soft px-2.5 py-2 text-[12px] leading-snug text-amber-deep" role="alert">
              Noch {wartet} Meldung{wartet === 1 ? '' : 'en'} nicht gesendet — trotzdem abmelden? Sie bleiben auf diesem Gerät und gehen raus, sobald diese Firma wieder angemeldet ist.
            </p>
          )}
          <button
            type="button"
            role="menuitem"
            onClick={() => void abmeldenFragen()}
            className="flex w-full items-center gap-2.5 rounded-klein px-2.5 py-2 text-left text-[13px] text-accent-deep transition-colors hover:bg-accent-soft"
          >
            <LogOut size={15} strokeWidth={1.8} aria-hidden="true" />
            {wartet !== null ? 'Trotzdem abmelden' : 'Abmelden'}
          </button>
        </div>
      )}
    </div>
  );
}

/** Zahl der neuen Einträge auf Glocke und Menüeintrag: rot, weil jemand hinschauen muss; ab 10 «9+». */
function Zahl({ n, className = '' }: { n: number; className?: string }) {
  if (n <= 0) return null;
  return (
    <span className={'grid h-[18px] min-w-[18px] place-items-center rounded-full bg-accent px-1 text-[10.5px] font-semibold leading-none text-white ' + className}>
      {n > 9 ? '9+' : n}
    </span>
  );
}

/**
 * Glocke (Posteingang, 24.10.2026): in der Kopfzeile, neben dem Konto — am Handy und auf dem iPad; am PC steht der
 * Posteingang in der Seitenleiste. Fehlt die Tabelle (0051 nicht eingespielt), gibt es keine Glocke.
 */
function Glocke({ ansicht }: { ansicht: Ansicht }) {
  const p = usePosteingang(ansicht);
  const { pathname } = useLocation();
  if (p.fehlt || !empfaengerFuer(ansicht)) return null;
  const an = pathname === '/posteingang';
  return (
    <Link
      to="/posteingang"
      aria-label={p.neu > 0 ? `Posteingang, ${p.neu} neu` : 'Posteingang'}
      aria-current={an ? 'page' : undefined}
      className={'relative grid h-9 w-9 place-items-center rounded-mittel border transition-colors ' + (an ? 'border-line-strong bg-surface-2' : 'border-line bg-surface hover:bg-surface-2')}
    >
      <Bell size={17} strokeWidth={1.8} className="text-ink2" aria-hidden="true" />
      <Zahl n={p.neu} className="absolute -right-1.5 -top-1.5" />
    </Link>
  );
}

/**
 * Büro-Ansichten (Bauführer, Sekretariat) laufen am PC: ab «lg» eine Seitenleiste mit allen
 * Bereichen, der Inhalt wird breit. Baustellen-Ansichten (Chefmonteur, Monteur) bleiben
 * die Handy-Spalte — dort ist das Gerät das Telefon (Entscheid 09.09.).
 *
 * iPad (Bauführer 20.09.): zwischen Handy und PC («md», iPad hochkant) bekommen die Büro-Ansichten
 * eine quer scrollbare Bereichsleiste unter der Kopfzeile und eine breitere Spalte; iPad quer ist «lg».
 */
const BUERO: Ansicht[] = ['bauf', 'sekretariat'];

interface NavEintrag { zu: string; label: string; icon?: LucideIcon; zahl?: number }
interface NavGruppe { titel?: string; eintraege: NavEintrag[] }

/**
 * Gleiche Ordnung für beide Büro-Ansichten: erst das Tägliche, dann die Daten.
 *
 * Was zu sehen ist, hängt an den Firmen-Schaltern (`src/lib/einstellungen.ts`, Entscheid 02.10.2026):
 * `MODUS_ERFASSUNG = regie` bringt Zusatzauftrag, Regierapporte, Auswertung und Planung zurück,
 * `MODUS_SEKRETARIAT = voll` gibt dem Sekretariat dieselben Bereiche wie dem Bauführer.
 */
export function navFuer(a: 'bauf' | 'sekretariat'): NavGruppe[] {
  const e = einstellungen();
  const regie = e.erfassung === 'regie';
  // Sekretariat im Modus «stunden»: nur Stunden und Stammdaten (Entscheid 17.09.)
  if (a === 'sekretariat' && e.sekretariat !== 'voll') {
    return [
      { eintraege: [{ zu: '/', label: 'Übersicht', icon: LayoutDashboard }] },
      {
        titel: 'Stunden & Daten',
        eintraege: [
          { zu: '/export', label: 'Export', icon: Download },
          ...(funktion('material') ? [{ zu: '/material', label: 'Material', icon: Package }] : []),
          // Bautagebuch (T-69, 0076) — nur mit Schalter funk_bautagebuch
          ...(funktion('bautagebuch') ? [{ zu: '/bautagebuch', label: 'Bautagebuch', icon: NotebookText }] : []),
          { zu: '/verwaltung', label: 'Verwaltung', icon: Settings },
        ],
      },
    ];
  }
  return [
    { eintraege: [{ zu: '/', label: 'Übersicht', icon: LayoutDashboard }] },
    {
      titel: 'Tagesgeschäft',
      eintraege: [
        { zu: '/heute', label: 'Tagesübersicht', icon: CalendarDays },
        { zu: '/cockpit', label: 'Wochenübersicht', icon: CalendarRange },
        // Materialliste (T-17): nur mit der Zusatzfunktion `funk_material`
        ...(funktion('material') ? [{ zu: '/material', label: 'Material', icon: Package }] : []),
        // Zusatzauftrag: der Kunde bestellt am Telefon — seit 08.10.2026 auch ohne Regie (Rapport dann in SORBA);
        // seit 13.10.2026 zuunterst (Amir)
        { zu: '/zusatzauftrag', label: 'Zusatzauftrag', icon: PhoneCall },
        // Baustellen-Chat und Unterlagen (T-19, 0066) — nur mit Schalter funk_chat
        ...(funktion('chat') ? [{ zu: '/chat', label: 'Baustellen-Chat', icon: MessagesSquare }] : []),
      ],
    },
    ...(regie
      ? [{
          titel: 'Regie',
          eintraege: [
            { zu: '/regie', label: 'Regierapporte', icon: FileText },
            { zu: '/auswertung', label: 'Auswertung', icon: BarChart3 },
          ],
        }]
      : []),
    {
      titel: 'Planung & Daten',
      eintraege: [
        // Export gehört dem Sekretariat — beim Bauführer entfernt (04.10.2026, Amir)
        ...(a === 'sekretariat' ? [{ zu: '/export', label: 'Export', icon: Download }] : []),
        // Planung seit 09.10.2026 auch ohne Regie (Amir: der Bauführer plant die Teams)
        { zu: '/planung', label: 'Planung', icon: CalendarPlus },
        // Tageskarte (24.10.2026): wo die Teams an einem Tag sind
        { zu: '/karte', label: 'Karte', icon: KarteIcon },
        // Bautagebuch (T-69, 0076): je Baustelle und Zeitraum als PDF — nur mit Schalter funk_bautagebuch
        ...(funktion('bautagebuch') ? [{ zu: '/bautagebuch', label: 'Bautagebuch', icon: NotebookText }] : []),
        { zu: '/verwaltung', label: 'Verwaltung', icon: Settings },
      ],
    },
    // «Erfassung (Teamgerät)» nicht mehr im Menü des Bauführers (09.10.2026, Amir: «hat nichts mit dem Bauführer zu tun»)
  ];
}

/**
 * Eintrag der Seitenleiste. Von 1024 bis 1199 px nur das Symbol (T-36: sonst schnitt die breite Leiste Planung und
 * Woche ab) — der Name steht dann als Hinweis daneben, sobald man darauf zeigt oder mit Tab hinkommt, und für
 * Bildschirmleser im Link selbst.
 */
function NavLink({ e, aktiv }: { e: NavEintrag; aktiv: boolean }) {
  return (
    <Link
      to={e.zu}
      aria-current={aktiv ? 'page' : undefined}
      className={
        'nav-link group/nav flex items-center gap-2.5 rounded-mittel px-3 py-[7px] text-[14px] [@media(max-height:760px)]:py-[5px] max-[1200px]:h-10 max-[1200px]:w-10 max-[1200px]:justify-center max-[1200px]:px-0 ' +
        (aktiv ? 'nav-link-on font-medium text-accent-deep' : 'font-normal text-ink2 hover:bg-surface-2 hover:text-ink')
      }
    >
      {e.icon && <e.icon size={17} strokeWidth={1.8} className={'shrink-0 ' + (aktiv ? 'text-accent' : 'text-ink3')} aria-hidden="true" />}
      <span className="max-[1200px]:sr-only">{e.label}</span>
      {!!e.zahl && <Zahl n={e.zahl} className="ml-auto max-[1200px]:absolute max-[1200px]:-right-1 max-[1200px]:-top-1 max-[1200px]:ml-0" />}
      <span className="nav-tipp" aria-hidden="true">{e.label}</span>
    </Link>
  );
}

/** Seitentitel je Pfad — für die Brotkrumen oben. Unbekannte Segmente (IDs) bekommen `krume` aus der Seite. */
const TITEL: Record<string, string> = {
  '/': 'Übersicht',
  '/heute': 'Tagesübersicht',
  '/cockpit': 'Wochenübersicht',
  '/export': 'Export',
  '/verwaltung': 'Verwaltung',
  '/erfassung': 'Erfassung',
  '/ansicht': 'Ansicht wählen',
  // nur im Regie-Modus erreichbar, die Brotkrumen brauchen die Namen trotzdem
  '/zusatzauftrag': 'Zusatzauftrag',
  '/regie': 'Regierapporte',
  '/regie/neu': 'Neuer Rapport',
  '/auswertung': 'Auswertung',
  '/planung': 'Planung',
  '/karte': 'Karte',
  '/posteingang': 'Posteingang',
  '/material': 'Material',
  '/chat': 'Baustellen-Chat',
  '/bautagebuch': 'Bautagebuch',
};

/** Brotkrumen: Übersicht › Wochenübersicht. Jede Stufe ist anklickbar, die letzte nicht. */
function Brotkrumen({ pathname, krume }: { pathname: string; krume?: string }) {
  const teile = pathname.split('/').filter(Boolean);
  if (teile.length === 0) return null;
  const stufen: { zu: string; label: string }[] = [{ zu: '/', label: TITEL['/'] }];
  let pfad = '';
  for (const t of teile) {
    pfad += '/' + t;
    stufen.push({ zu: pfad, label: TITEL[pfad] ?? (pfad === pathname && krume ? krume : t.length > 12 ? 'Detail' : t) });
  }
  return (
    <nav aria-label="Pfad" className="mb-4 flex flex-wrap items-center gap-1 text-[13px] text-ink3">
      {stufen.map((s, i) => {
        const letzte = i === stufen.length - 1;
        return (
          <span key={s.zu} className="flex items-center gap-1">
            {i > 0 && <ChevronRight size={14} className="text-ink3/60" aria-hidden="true" />}
            {letzte
              ? <span className="font-medium text-ink" aria-current="page">{s.label}</span>
              : <Link to={s.zu} className="tippflaeche rounded-md px-1 py-0.5 transition-colors hover:bg-surface-2 hover:text-ink">{s.label}</Link>}
          </span>
        );
      })}
    </nav>
  );
}

/**
 * App-Rahmen. `schmal`: Formulare und Detailseiten bleiben auch am PC eine Lesespalte. `breit`: die ganze Breite neben der
 * Seitenleiste (Planung — Mehmeti 11.10.2026: «ein bisschen breiter»; seit T-49 auch die Tagesübersicht, vorher `mittel`
 * mit höchstens 1200 px). `breitAmPc`: Handy und iPad wie Standard, am PC dieselbe Breite wie `breit` (T-49, Amir 06.12.2026:
 * jede Büroseite am PC breit — Übersicht, Verwaltung, Regierapport, Auswertung). `krume`: Name der Detailseite im Pfad oben.
 * `vollbild`: Büro am PC (ab lg) ohne Rand und ohne Pfad — die Seite füllt alles neben der Seitenleiste selbst aus
 * (Baustellen-Chat, T-22: Liste, Gespräch und Infos nebeneinander; Amir 04.12.2026: «sieht aus wie Handyformat»).
 */
export function Shell({
  children,
  zurueck = false,
  krume,
  schmal = false,
  breit = false,
  vollbild = false,
  breitAbPc = false,
  breitAmPc = false,
  board = false,
}: {
  children: ReactNode;
  /** Früher der Knopf «‹ Übersicht» — heute zeigen alle Seiten ausser der Startseite die Brotkrumen. Bleibt für die Aufrufer. */
  zurueck?: boolean;
  schmal?: boolean;
  breit?: boolean;
  vollbild?: boolean;
  /** Handy und iPad wie Standard, am PC (ab lg) breit bis 1204 px mit 40 px Rand — Zusatzaufträge als Tabelle (T-26, Konzept B). */
  breitAbPc?: boolean;
  /** Handy und iPad wie Standard, am PC (ab lg) die ganze Breite neben der Seitenleiste, ab 2xl höchstens 1760 px (T-49). */
  breitAmPc?: boolean;
  /**
   * Kommissionier-Board (Material, T-29): am PC (ab lg) die ganze Breite — auch für den Lageristen, der sonst die
   * Handy-Spalte hat (die Spalten je Tag brauchen Platz). Handy und iPad bleiben eine Spalte (Tagesplan).
   */
  board?: boolean;
  krume?: string;
}) {
  const ansicht = useAnsicht();
  const { pathname } = useLocation();
  const buero = ansicht !== null && BUERO.includes(ansicht);
  const nav = ansicht === 'bauf' || ansicht === 'sekretariat' ? navFuer(ansicht) : null;
  // Posteingang in der Seitenleiste (PC) gleich unter der Übersicht, mit der Zahl der neuen Einträge
  const post = usePosteingang(ansicht);
  const leiste = nav && !post.fehlt && empfaengerFuer(ansicht)
    ? [{ ...nav[0], eintraege: [...nav[0].eintraege, { zu: '/posteingang', label: 'Posteingang', icon: Inbox, zahl: post.neu }] }, ...nav.slice(1)]
    : nav;
  const istAktiv = (zu: string) => {
    const pfad = zu.split('?')[0];
    return pfad === '/' ? pathname === '/' : pathname === pfad || pathname.startsWith(pfad + '/');
  };

  const wechsel = ansicht && <Konto ansicht={ansicht} />;
  const wechselLeiste = ansicht && <Konto ansicht={ansicht} platz="leiste" />;

  return (
    <div className={'min-h-screen ' + (buero ? 'buero-raster' : '')}>
      {/* Auch im Vollbild (Baustellen-Chat) die normale Seitenleiste mit Text — wie auf allen Seiten (04.12.2026, Amir) */}
      {buero && nav && (
        <aside className="hidden lg:sticky lg:top-0 lg:z-30 lg:flex lg:h-dvh lg:flex-col lg:overflow-hidden lg:border-r lg:border-line lg:bg-ground lg:px-4 lg:py-6 [@media(max-height:860px)]:lg:py-4 max-[1200px]:items-center max-[1200px]:px-0">
          <Link to="/" className="flex shrink-0 items-center gap-2.5 px-2" aria-label="Zur Übersicht">
            <Marke />
            <span className="max-[1200px]:hidden"><Wortmarke /></span>
          </Link>
          {/* Niedrige Bildschirme (Laptop, Zoom): Leiste läuft nie über die Höhe hinaus — sonst scrollte die ganze Seite und
              unter Vollbild-Seiten (Chat) erschien der Hintergrund. Abstände werden enger, notfalls scrollt nur die Liste
              (erst ab 1200 px: darunter nur Symbole mit seitlichem Hinweis, den ein Scrollbereich abschneiden würde). */}
          <nav className="-mx-1 mt-8 flex min-h-0 flex-1 flex-col gap-6 px-1 min-[1200px]:overflow-y-auto [scrollbar-width:none] max-[1200px]:items-center max-[1200px]:gap-3 [@media(max-height:860px)]:mt-5 [@media(max-height:860px)]:gap-3.5" aria-label="Bereiche">
            {(leiste ?? nav).map((g, i) => (
              <div key={g.titel ?? i} className="max-[1200px]:flex max-[1200px]:flex-col max-[1200px]:items-center">
                {g.titel && <p className="mb-1 px-3 text-xs font-medium text-ink3 max-[1200px]:sr-only">{g.titel}</p>}
                {i > 0 && <span className="mb-3 hidden h-px w-6 bg-line max-[1200px]:block" aria-hidden="true" />}
                <div className="flex flex-col gap-0.5">
                  {g.eintraege.map((e) => <NavLink key={e.zu} e={e} aktiv={istAktiv(e.zu)} />)}
                </div>
              </div>
            ))}
          </nav>
          <div className="shrink-0 px-2 pt-6 [@media(max-height:860px)]:pt-3">
            <span className="max-[1200px]:hidden">{wechselLeiste}</span>
            <span className="hidden max-[1200px]:block">{ansicht && <Konto ansicht={ansicht} platz="leiste" schmal />}</span>
          </div>
        </aside>
      )}

      <div className="min-w-0">
        <header className={'appbar sticky top-0 z-20 ' + (buero ? 'lg:hidden' : '')}>
          <div className={'mx-auto flex h-14 max-w-md items-center justify-between px-5 ' + (buero ? 'md:max-w-3xl md:px-6' : board ? 'md:max-w-2xl md:px-8 lg:max-w-[1440px] lg:px-10' : '')}>
            <Link to="/" className="flex items-center gap-2.5" aria-label="Zur Übersicht">
              <Marke />
              <Wortmarke />
            </Link>
            <span className="flex items-center gap-1.5">
              {/* Baustelle: Oberfläche auf Albanisch (Testfassung 19.11.2026, lib/albanisch.ts) */}
              {(ansicht === 'chef' || ansicht === 'monteur' || ansicht === 'lager') && <SpracheKnopf />}
              {ansicht && <Glocke ansicht={ansicht} />}
              {wechsel}
            </span>
          </div>
          {/* Live-Standort (T-20, 0067): nur Teamgerät (Ansicht Chefmonteur) und nur mit Schalter — sonst nicht eingebunden,
              kein Code fragt dann den Ort ab. Sitzt im klebenden Kopf: «wird geteilt» bleibt beim Scrollen sichtbar. */}
          {ansicht === 'chef' && funktion('standort') && <StandortTeilen />}
          {buero && nav && (
            /* iPad hochkant: alle Bereiche in einer Leiste, quer scrollbar — am Handy reichen die Karten der Startseite, am PC die Seitenleiste */
            <nav className="hidden border-t border-line/70 md:block lg:hidden" aria-label="Bereiche">
              {/* Wischbar mit weichem Rand und Pfeil (T-36: «Baustellen…» war ohne Hinweis abgeschnitten) */}
              <Wisch className="mx-auto max-w-3xl px-4" innen="py-1.5">
              <div className="flex w-max gap-1 px-2">
                {nav.flatMap((g) => g.eintraege).map((e) => {
                  const aktiv = istAktiv(e.zu);
                  return (
                    <Link key={e.zu} to={e.zu} aria-current={aktiv ? 'page' : undefined} className={'nav-link flex shrink-0 items-center gap-1.5 rounded-mittel px-3 py-1.5 text-[13px] ' + (aktiv ? 'nav-link-on font-medium text-accent-deep' : 'text-ink2 hover:bg-surface-2 hover:text-ink')}>
                      {e.icon && <e.icon size={15} strokeWidth={1.8} className={aktiv ? 'text-accent' : 'text-ink3'} aria-hidden="true" />}
                      {e.label}
                    </Link>
                  );
                })}
              </div>
              </Wisch>
            </nav>
          )}
        </header>
        <main
          className={
            'seite-rein mx-auto w-full max-w-md px-5 py-6 ' +
            (buero
              ? (vollbild ? 'md:max-w-3xl md:px-8 md:py-8 lg:max-w-none lg:p-0'
                : schmal ? 'md:max-w-2xl md:px-8 md:py-8 lg:px-12 lg:py-12'
                : breit ? 'md:max-w-none md:px-8 md:py-8 lg:px-10 lg:py-10 2xl:max-w-[1760px]'
                : breitAmPc ? 'md:max-w-3xl md:px-8 md:py-8 lg:max-w-none lg:px-10 lg:py-9 2xl:max-w-[1760px]'
                : breitAbPc ? 'md:max-w-3xl md:px-8 md:py-8 lg:max-w-[1204px] lg:px-10 lg:py-9'
                : board ? 'md:max-w-3xl md:px-8 md:py-8 lg:max-w-none lg:px-10 lg:py-9 2xl:max-w-[1760px]'
                : 'md:max-w-3xl md:px-8 md:py-8 lg:max-w-5xl lg:px-12 lg:py-12')
              : board ? 'md:max-w-2xl md:px-8 md:py-8 lg:max-w-[1440px] lg:px-10 lg:py-9' : '')
          }
        >
          {(zurueck || pathname !== '/') && (vollbild && buero
            ? <div className="lg:hidden"><Brotkrumen pathname={pathname} krume={krume} /></div>
            : <Brotkrumen pathname={pathname} krume={krume} />)}
          {children}
        </main>
      </div>
    </div>
  );
}
