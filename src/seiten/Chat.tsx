/**
 * Baustellen-Chat und Unterlagen (T-19, Migration 0066, Schalter `funk_chat`).
 *
 *   /chat       Liste: je Baustelle die letzte Nachricht, ungelesen, Unterlagen. Büro: alle mit Chat oder heute ±2 Wochen
 *               eingeplant, dazu Suche nach jeder Baustelle. Teamgerät/Chefmonteur: die Baustellen des Teams.
 *   /chat/:id   Eine Baustelle: «Nachrichten» (neueste unten, Zeit und Absender, Fotos, Dateien) und «Unterlagen»
 *               (Büro legt ab, Team öffnet).
 *
 * Senden geht immer über die Warteschlange (db.ts) — auch ohne Netz; die Nachricht steht sofort da mit «wartet» und
 * geht hinaus, sobald Netz da ist. Nachrichteninhalt, Baustelle und Dateinamen bleiben in der albanischen Oberfläche wie
 * geschrieben (`data-bleibt-deutsch`).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowUp, Camera, CheckCheck, Clock, Eye, EyeOff, FileText, Image as BildIcon, MessagesSquare, Paperclip, Search, Undo2, Upload } from 'lucide-react';
import { Shell } from '../ui/Shell';
import { Segment } from '../ui/Segment';
import { supabase } from '../lib/supabase';
import { useAnsicht, type Ansicht } from '../lib/ansicht';
import { zugang } from '../lib/zugang';
import { fotoVerkleinern } from '../lib/foto';
import { chatDateiLesen, chatNochmals, enqueueChat, flushNachSupabase, wartendeChat, warteschlangeBeobachten, type ChatPayload } from '../lib/db';
import { posteingangLaden } from '../lib/posteingang';
import { vorratLesen, vorratSchreiben } from '../lib/vorrat';
import {
  absenderText, bildLinks, chatPfad, dateiPruefen, endung, gelesenSetzen, groesseText, istEigene, listenZeit, nachTagen,
  nachrichtenLaden, SCHNELL_ANTWORTEN, spaeterGesendet, titelAusName, uebersichtLaden, uhr, unterlageAblegen,
  unterlageAusblenden, unterlagenLaden, useChatLive, vorschauText, zurueckziehbar, zurueckziehen, zusammenfuehren,
  MAX_BYTES, type ChatNachricht, type ChatZeile, type Ich, type Unterlage,
} from '../lib/chat';

const TEAM_KEY = 'teamgeraet-team-id';

/** Wer schaut: Büro oder das Team des Geräts. Chefmonteur ohne gewähltes Team: null (erst auf der Startseite wählen). */
function ichFuer(ansicht: Ansicht | null): Ich | null {
  if (ansicht === 'bauf' || ansicht === 'sekretariat') return { seite: 'buero' };
  if (ansicht === 'chef') {
    let team: string | null = null;
    try { team = localStorage.getItem(TEAM_KEY); } catch { /* privater Modus */ }
    return team ? { seite: 'team', team } : null;
  }
  return null;
}
const teamVon = (ich: Ich | null) => (ich?.seite === 'team' ? ich.team : null);

function Hinweis({ ton = 'amber', children }: { ton?: 'amber' | 'grau'; children: ReactNode }) {
  return (
    <p className={'rounded-[12px] px-4 py-2.5 text-[13px] leading-snug ' + (ton === 'amber' ? 'border border-amber/40 bg-amber-soft text-amber-deep' : 'bg-surface-2 text-ink2')} role="status">
      {children}
    </p>
  );
}

function OhneTeam() {
  return (
    <Shell>
      <div className="card space-y-3">
        <p className="text-[15px] font-semibold">Zuerst das Team wählen</p>
        <p className="text-sm text-ink3">Der Chat zeigt die Baustellen deines Teams.</p>
        <Link to="/" className="btn-ghost">Zur Startseite</Link>
      </div>
    </Shell>
  );
}

// ── Liste ────────────────────────────────────────────────────────────────────────────────────

function ZeileChat({ z, jetzt }: { z: ChatZeile; jetzt: Date }) {
  const neu = z.ungelesen > 0;
  const vorschau = z.letzte_am ? vorschauText(z.letzte_art, z.letzte_art === 'foto' ? null : z.letzte_text, z.letzte_text) : null;
  return (
    <li>
      <Link to={`/chat/${z.baustelle_id}`} className="flex items-start gap-3 px-4 py-3.5 transition-colors hover:bg-surface-2">
        <span className={'mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-full ' + (neu ? 'bg-accent-soft text-accent-deep' : 'bg-surface-2 text-ink3')}>
          <MessagesSquare size={17} strokeWidth={1.8} aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex items-baseline justify-between gap-3">
            <span className="min-w-0 truncate" data-bleibt-deutsch>
              <span className="knr mr-1.5">{z.konto_nr}</span>
              <span className={'text-[15px] ' + (neu ? 'font-semibold text-ink' : 'font-medium text-ink')}>{z.bezeichnung ?? z.adresse ?? 'Baustelle'}</span>
            </span>
            {z.letzte_am && <span className={'shrink-0 text-[11.5px] ' + (neu ? 'font-semibold text-accent-deep' : 'text-ink3')}>{listenZeit(z.letzte_am, jetzt)}</span>}
          </span>
          <span className="mt-0.5 flex items-center gap-2">
            <span className={'min-w-0 flex-1 truncate text-[13.5px] ' + (neu ? 'text-ink2' : 'text-ink3')}>
              {z.letzte_am
                ? (z.letzte_zurueck
                  ? <span className="italic">Nachricht zurückgezogen</span>
                  : <><span>{z.letzte_von}: </span><span data-bleibt-deutsch>{vorschau}</span></>)
                : <span>{z.eingeplant ? 'Heute eingeplant — noch keine Nachricht' : 'Noch keine Nachricht'}</span>}
            </span>
            {z.unterlagen > 0 && (
              <span className="inline-flex shrink-0 items-center gap-0.5 text-[11.5px] text-ink3" title="Unterlagen">
                <Paperclip size={12} aria-hidden="true" />{z.unterlagen}
              </span>
            )}
            {neu && (
              <span className="grid h-[20px] min-w-[20px] shrink-0 place-items-center rounded-full bg-accent px-1.5 text-[11px] font-semibold text-white" aria-label={`${z.ungelesen} ungelesen`}>
                {z.ungelesen > 99 ? '99+' : z.ungelesen}
              </span>
            )}
          </span>
        </span>
      </Link>
    </li>
  );
}

/** Suchtext für PostgREST: nur Buchstaben, Ziffern, Leerzeichen, Punkt und Bindestrich (Komma/Klammern brächen `.or()`). */
const suchSicher = (s: string) => s.replace(/[^\p{L}\p{N}\s.-]/gu, '').trim().slice(0, 40);

export function ChatListe() {
  const ansicht = useAnsicht();
  const ich = ichFuer(ansicht);
  const team = teamVon(ich);
  const [liste, setListe] = useState<ChatZeile[] | null>(() => vorratLesen<ChatZeile[]>(`chatliste:${team ?? 'buero'}`));
  const [offline, setOffline] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [suche, setSuche] = useState('');
  const [weitere, setWeitere] = useState<{ id: string; konto_nr: string; bezeichnung: string | null }[]>([]);
  const jetzt = new Date();

  const laden = useCallback(async () => {
    if (!ich) return;
    const r = await uebersichtLaden(team);
    setListe(r.liste);
    setOffline(r.offline || !navigator.onLine);
    setFehler(r.offline ? null : r.fehler);
  }, [team, ich?.seite]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void laden(); }, [laden]);
  useChatLive(null, laden);

  // Büro: jede Baustelle der Firma finden, auch ohne Chat — «Chat beginnen»
  const q = suchSicher(suche);
  useEffect(() => {
    if (ich?.seite !== 'buero' || q.length < 2 || !supabase) { setWeitere([]); return; }
    let weg = false;
    const t = setTimeout(() => {
      void supabase!.from('baustelle').select('id,konto_nr,bezeichnung').or(`konto_nr.ilike.%${q}%,bezeichnung.ilike.%${q}%`).order('konto_nr').limit(8)
        .then(({ data }) => { if (!weg) setWeitere((data ?? []) as typeof weitere); });
    }, 250);
    return () => { weg = true; clearTimeout(t); };
  }, [q, ich?.seite]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!ich) return <OhneTeam />;
  const ql = q.toLowerCase();
  const gefiltert = (liste ?? []).filter((z) => !ql || z.konto_nr.toLowerCase().includes(ql) || (z.bezeichnung ?? '').toLowerCase().includes(ql) || (z.adresse ?? '').toLowerCase().includes(ql));
  const zusaetzlich = weitere.filter((b) => !(liste ?? []).some((z) => z.baustelle_id === b.id));
  const ungelesen = (liste ?? []).reduce((s, z) => s + z.ungelesen, 0);

  return (
    <Shell schmal>
      <div className="space-y-5">
        <header>
          <h1 className="font-display text-2xl font-semibold">Baustellen-Chat</h1>
          <p className="text-sm text-ink3">
            {ich.seite === 'buero' ? 'Nachrichten, Fotos und Unterlagen je Baustelle — mit den Chefmonteuren.' : 'Nachrichten und Unterlagen vom Büro — je Baustelle.'}
            {/* ein Textknoten, damit die albanische Oberfläche ihn als Ganzes findet (E-12) */}
            {ungelesen > 0 && <> · <span className="font-semibold text-accent-deep">{`${ungelesen} ungelesen`}</span></>}
          </p>
        </header>

        {offline && <Hinweis>Ohne Netz — gezeigt wird der letzte Stand.</Hinweis>}
        {fehler && !offline && <Hinweis><span>Liste konnte nicht geladen werden.</span> {fehler}</Hinweis>}

        {ich.seite === 'buero' && (
          <label className="relative block">
            <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-ink3" aria-hidden="true" />
            <input className="field pl-10" type="search" value={suche} onChange={(e) => setSuche(e.target.value)} placeholder="Baustelle oder Konto-Nr. suchen" aria-label="Baustelle suchen" />
          </label>
        )}

        {liste === null ? (
          <p className="card text-sm text-ink3">Lädt …</p>
        ) : gefiltert.length === 0 && zusaetzlich.length === 0 ? (
          <div className="card flex items-start gap-3">
            <MessagesSquare size={20} className="mt-0.5 shrink-0 text-ink3" aria-hidden="true" />
            <p className="text-sm text-ink2">
              {q ? 'Keine Baustelle gefunden.' : ich.seite === 'buero'
                ? 'Noch kein Chat. Eine Baustelle suchen und die erste Nachricht schreiben — der Chefmonteur des eingeplanten Teams sieht sie am Handy.'
                : 'Hier erscheinen die Baustellen, auf denen euer Team eingeplant ist.'}
            </p>
          </div>
        ) : (
          <ul className="card divide-y divide-line overflow-hidden p-0">
            {gefiltert.map((z) => <ZeileChat key={z.baustelle_id} z={z} jetzt={jetzt} />)}
          </ul>
        )}

        {zusaetzlich.length > 0 && (
          <section aria-label="Weitere Baustellen">
            <h2 className="mb-1.5 px-1 text-xs font-medium text-ink3">Weitere Baustellen — Chat beginnen</h2>
            <ul className="card divide-y divide-line overflow-hidden p-0">
              {zusaetzlich.map((b) => (
                <li key={b.id}>
                  <Link to={`/chat/${b.id}`} className="flex items-center gap-2 px-4 py-3 text-[14.5px] transition-colors hover:bg-surface-2">
                    <span className="knr">{b.konto_nr}</span>
                    <span className="min-w-0 flex-1 truncate">{b.bezeichnung ?? ''}</span>
                    <span className="text-ink3" aria-hidden="true">›</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </Shell>
  );
}

// ── Eine Baustelle ───────────────────────────────────────────────────────────────────────────

interface Kopf { id: string; konto_nr: string; bezeichnung: string | null; strasse: string | null; plz: string | null; ort: string | null }

function Blase({ n, eigen, ich, konto, jetzt, bild, mitAbsender, onZurueck, onNochmals }: {
  n: ChatNachricht; eigen: boolean; ich: Ich; konto: string | null; jetzt: Date; bild?: string; mitAbsender: boolean;
  onZurueck: (n: ChatNachricht) => void; onNochmals: (n: ChatNachricht) => void;
}) {
  const weg = !!n.zurueckgezogen_am;
  const andererTeam = ich.seite === 'team' && n.seite === 'team' && !eigen;
  return (
    <div className={'flex flex-col ' + (eigen ? 'items-end' : 'items-start')}>
      {mitAbsender && !eigen && (
        <span className={'mb-1 px-1 text-[11.5px] font-semibold ' + (n.seite === 'buero' ? 'text-steel' : 'text-ink2')}>
          {absenderText(n)}{andererTeam ? ' · anderes Team' : ''}
        </span>
      )}
      <div
        className={
          'max-w-[85%] rounded-[16px] border px-3.5 py-2 shadow-[0_1px_2px_rgb(17_17_19/0.04)] sm:max-w-[75%] ' +
          (eigen ? 'rounded-tr-[6px] border-steel/15 bg-steel-soft' : 'rounded-tl-[6px] border-line bg-surface') +
          (weg ? ' opacity-70' : '')
        }
      >
        {n.art === 'foto' && (bild
          ? <a href={bild} target="_blank" rel="noreferrer" className="-mx-1.5 mb-1 mt-0.5 block overflow-hidden rounded-[11px] bg-ground">
              <img src={bild} alt="Foto im Chat" className={'max-h-72 w-full object-cover ' + (weg ? 'grayscale' : '')} loading="lazy" />
            </a>
          : <span className="-mx-1.5 mb-1 mt-0.5 grid h-32 w-48 place-items-center rounded-[11px] bg-ground text-ink3"><BildIcon size={22} aria-hidden="true" /></span>)}
        {n.art === 'datei' && (
          <a href={bild ?? undefined} target="_blank" rel="noreferrer" className={'-mx-0.5 my-0.5 flex items-center gap-2.5 rounded-[11px] bg-surface/70 py-1 pr-1 ' + (bild ? '' : 'pointer-events-none')}>
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-accent-deep"><FileText size={18} aria-hidden="true" /></span>
            <span className="min-w-0">
              <span className={'block truncate text-[14px] font-medium ' + (weg ? 'line-through' : '')} data-bleibt-deutsch>{n.datei_name}</span>
              <span className="block text-[11.5px] text-ink3">{groesseText(n.datei_groesse)}{bild ? ' · öffnen' : ''}</span>
            </span>
          </a>
        )}
        {n.text && (
          <p className={'whitespace-pre-wrap break-words text-[15px] leading-snug text-ink ' + (weg ? 'line-through decoration-ink3' : '')} dir="auto" data-bleibt-deutsch>{n.text}</p>
        )}
        <span className="mt-0.5 flex items-center justify-end gap-1.5 text-[10.5px] text-ink3">
          {weg && <span className="font-medium">zurückgezogen</span>}
          {!n.lokal && spaeterGesendet(n) && <span>{`geschrieben ${uhr(n.geschrieben_am)} ·`}</span>}
          <span className="tabular-nums">{uhr(n.lokal ? n.geschrieben_am : n.erstellt_am)}</span>
          {n.lokal
            ? (n.lokal.fehler ? null : <Clock size={11} className="text-amber-deep" aria-label="wartet" />)
            : eigen && <CheckCheck size={12} className="text-steel" aria-label="gesendet" />}
        </span>
      </div>
      {n.lokal?.fehler && (
        <p className="mt-1 max-w-[85%] text-right text-[11.5px] text-amber-deep">
          <span>Nicht gesendet:</span> {n.lokal.fehler}{' '}
          <button type="button" className="font-semibold underline" onClick={() => onNochmals(n)}>Nochmals</button>
        </p>
      )}
      {n.lokal && !n.lokal.fehler && <span className="mt-0.5 px-1 text-[11px] text-amber-deep">wartet — geht raus, sobald Netz da ist</span>}
      {zurueckziehbar(n, konto, jetzt) && (
        <button type="button" onClick={() => onZurueck(n)} className="mt-0.5 inline-flex items-center gap-1 px-1 text-[11px] font-semibold text-ink3 hover:text-ink">
          <Undo2 size={11} aria-hidden="true" /> Zurückziehen
        </button>
      )}
    </div>
  );
}

function Unterlagen({ baustelle, buero, liste, links, offline, onNeu }: {
  baustelle: string; buero: boolean; liste: Unterlage[] | null; links: Record<string, string>; offline: boolean; onNeu: () => void;
}) {
  const [datei, setDatei] = useState<File | null>(null);
  const [titel, setTitel] = useState('');
  const [laeuft, setLaeuft] = useState(false);
  const [meldung, setMeldung] = useState<{ text: string; ok: boolean } | null>(null);
  const [alteZeigen, setAlteZeigen] = useState(false);
  const eingabe = useRef<HTMLInputElement | null>(null);

  function waehlen(f: File | null) {
    setMeldung(null);
    if (!f) { setDatei(null); return; }
    const p = dateiPruefen(f);
    if (!p.ok) { setMeldung({ text: p.fehler, ok: false }); return; }
    if (f.size > MAX_BYTES) { setMeldung({ text: `Zu gross (${groesseText(f.size)}) — höchstens 20 MB.`, ok: false }); return; }
    setDatei(f);
    setTitel(titelAusName(f.name));
  }

  async function ablegen() {
    if (!datei) return;
    setLaeuft(true);
    const f = await unterlageAblegen(baustelle, datei, titel);
    setLaeuft(false);
    if (f) { setMeldung({ text: f, ok: false }); return; }
    setMeldung({ text: `«${titel || datei.name}» ist abgelegt — das Team sieht es am Handy.`, ok: true });
    setDatei(null);
    setTitel('');
    if (eingabe.current) eingabe.current.value = '';
    onNeu();
  }

  async function umschalten(u: Unterlage) {
    const f = await unterlageAusblenden(u.id, !u.ausgeblendet_am);
    if (f) setMeldung({ text: f, ok: false });
    onNeu();
  }

  const sichtbar = (liste ?? []).filter((u) => !u.ausgeblendet_am);
  const ausgeblendet = (liste ?? []).filter((u) => u.ausgeblendet_am);
  const zeile = (u: Unterlage) => {
    const link = links[u.datei_pfad];
    const pdf = /pdf/i.test(u.datei_typ ?? '') || /\.pdf$/i.test(u.datei_name);
    return (
      <li key={u.id} className={'flex items-center gap-3 px-4 py-3 ' + (u.ausgeblendet_am ? 'opacity-60' : '')}>
        <span className={'grid h-10 w-10 shrink-0 place-items-center rounded-[10px] ' + (pdf ? 'bg-accent-soft text-accent-deep' : 'bg-steel-soft text-steel')}>
          {pdf ? <FileText size={18} aria-hidden="true" /> : <BildIcon size={18} aria-hidden="true" />}
        </span>
        <a href={link} target="_blank" rel="noreferrer" className={'min-w-0 flex-1 ' + (link ? '' : 'pointer-events-none')}>
          <span className="block truncate text-[14.5px] font-medium text-ink" data-bleibt-deutsch>{u.titel}</span>
          <span className="block truncate text-[11.5px] text-ink3">
            <span data-bleibt-deutsch>{u.datei_name}</span> · {groesseText(u.datei_groesse)} · {listenZeit(u.erstellt_am, new Date())}{u.von_name ? ` · ${u.von_name}` : ''}
          </span>
        </a>
        {buero
          ? <button type="button" onClick={() => void umschalten(u)} className="grid h-9 w-9 shrink-0 place-items-center rounded-[11px] bg-surface-2 text-ink2 hover:text-ink" aria-label={u.ausgeblendet_am ? 'Wieder einblenden' : 'Ausblenden'} title={u.ausgeblendet_am ? 'Wieder einblenden' : 'Ausblenden — das Team sieht sie nicht mehr, gelöscht wird nichts'}>
              {u.ausgeblendet_am ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
            </button>
          : link && <span className="shrink-0 text-[12px] font-semibold text-steel">Öffnen</span>}
      </li>
    );
  };

  return (
    <div className="space-y-4">
      {buero && (
        <section className="card space-y-3">
          <p className="text-[15px] font-semibold">Unterlage ablegen</p>
          <p className="text-[13px] text-ink3">Pläne, PDFs, Fotos — bis 20 MB. Der Chefmonteur des eingeplanten Teams öffnet sie am Handy.</p>
          {offline ? <Hinweis>Zum Ablegen braucht es Netz.</Hinweis> : (
            <>
              <input ref={eingabe} type="file" className="block w-full text-[13px] text-ink2 file:mr-3 file:rounded-full file:border-0 file:bg-surface-2 file:px-4 file:py-2 file:text-[13px] file:font-semibold file:text-ink"
                accept="application/pdf,image/*,.dwg,.dxf,.doc,.docx,.xls,.xlsx,.txt" onChange={(e) => waehlen(e.target.files?.[0] ?? null)} aria-label="Datei wählen" />
              {datei && (
                <>
                  <label className="block">
                    <span className="lbl">Titel</span>
                    <input className="field" value={titel} maxLength={120} onChange={(e) => setTitel(e.target.value)} />
                  </label>
                  <button type="button" className="cta flex items-center justify-center gap-2" disabled={laeuft || !titel.trim()} onClick={() => void ablegen()}>
                    <Upload size={17} aria-hidden="true" /> {laeuft ? 'Wird abgelegt …' : `Ablegen (${groesseText(datei.size)})`}
                  </button>
                </>
              )}
            </>
          )}
          {meldung && <p className={'text-[13px] ' + (meldung.ok ? 'text-good-deep' : 'text-accent-deep')} role="status">{meldung.text}</p>}
        </section>
      )}

      {liste === null ? <p className="card text-sm text-ink3">Lädt …</p>
        : sichtbar.length === 0 && ausgeblendet.length === 0 ? (
          <div className="card flex items-start gap-3">
            <FileText size={20} className="mt-0.5 shrink-0 text-ink3" aria-hidden="true" />
            <p className="text-sm text-ink2">{buero ? 'Noch keine Unterlagen zu dieser Baustelle.' : 'Das Büro hat noch keine Unterlagen abgelegt.'}</p>
          </div>
        ) : (
          <>
            {sichtbar.length > 0 && <ul className="card divide-y divide-line overflow-hidden p-0">{sichtbar.map(zeile)}</ul>}
            {buero && ausgeblendet.length > 0 && (
              <div>
                <button type="button" className="px-1 text-xs font-semibold text-ink3 hover:text-ink" onClick={() => setAlteZeigen((x) => !x)}>
                  {alteZeigen ? 'Ausgeblendete verbergen' : `${ausgeblendet.length} ausgeblendet — zeigen`}
                </button>
                {alteZeigen && <ul className="card mt-2 divide-y divide-line overflow-hidden p-0">{ausgeblendet.map(zeile)}</ul>}
              </div>
            )}
          </>
        )}
      {!buero && offline && (liste?.length ?? 0) > 0 && <p className="px-1 text-[12px] text-ink3">Ohne Netz — zum Öffnen braucht es Netz.</p>}
    </div>
  );
}

export function ChatBaustelle() {
  const { id = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const ansicht = useAnsicht();
  const ich = ichFuer(ansicht);
  const team = teamVon(ich);
  const konto = zugang()?.user ?? null;
  const tab: 'nachrichten' | 'unterlagen' = params.get('tab') === 'unterlagen' ? 'unterlagen' : 'nachrichten';

  const [kopf, setKopf] = useState<Kopf | null>(() => vorratLesen<Kopf>(`baustelle:${id}`));
  const [server, setServer] = useState<ChatNachricht[] | null>(() => vorratLesen<ChatNachricht[]>(`chat:${id}`));
  const [lokal, setLokal] = useState<ChatNachricht[]>([]);
  const [lokalBilder, setLokalBilder] = useState<Record<string, string>>({});
  const [links, setLinks] = useState<Record<string, string>>({});
  const [unterlagen, setUnterlagen] = useState<Unterlage[] | null>(() => vorratLesen<Unterlage[]>(`unterlagen:${id}`));
  const [offline, setOffline] = useState(!navigator.onLine);
  const [fehler, setFehler] = useState<string | null>(null);
  const [anzahl, setAnzahl] = useState(200);
  const [mehr, setMehr] = useState(false);
  const [text, setText] = useState('');
  const [sendFehler, setSendFehler] = useState<string | null>(null);
  const [frage, setFrage] = useState<ChatNachricht | null>(null);
  const [jetzt, setJetzt] = useState(() => new Date());
  const ende = useRef<HTMLDivElement | null>(null);
  const erstesMal = useRef(true);
  const kamera = useRef<HTMLInputElement | null>(null);
  const anhang = useRef<HTMLInputElement | null>(null);
  const feld = useRef<HTMLTextAreaElement | null>(null);

  // Kopf der Baustelle (jede Rolle der Firma liest Baustellen)
  useEffect(() => {
    if (!supabase || !id) return;
    void supabase.from('baustelle').select('id,konto_nr,bezeichnung,strasse,plz,ort').eq('id', id).maybeSingle().then(({ data }) => {
      if (data) { setKopf(data as Kopf); vorratSchreiben(`baustelle:${id}`, data); }
    });
  }, [id]);

  const lokalLaden = useCallback(async () => {
    const w = await wartendeChat(id);
    const z = zugang();
    const liste: ChatNachricht[] = w.map(({ payload: p, erstellt, fehler: f }) => ({
      id: p.id, baustelle_id: p.baustelle_id, seite: p.seite, team_id: p.team_id, team_name: null,
      absender_konto: z?.user ?? null, absender_name: null, art: p.art, text: p.text, datei_pfad: p.datei_pfad,
      datei_name: p.datei_name, datei_typ: p.datei_typ, datei_groesse: p.datei_groesse,
      geschrieben_am: p.geschrieben_am, erstellt_am: new Date(erstellt).toISOString(), zurueckgezogen_am: null,
      lokal: f ? { fehler: f } : {},
    }));
    setLokal(liste);
    // Vorschau der wartenden Fotos direkt vom Gerät
    const bilder: Record<string, string> = {};
    for (const n of liste) {
      if (n.art !== 'foto') continue;
      const b = await chatDateiLesen(n.id);
      if (b) bilder[n.id] = URL.createObjectURL(b);
    }
    setLokalBilder((alt) => { Object.values(alt).forEach((u) => URL.revokeObjectURL(u)); return bilder; });
  }, [id]);

  const laden = useCallback(async () => {
    if (!id) return;
    const [r, u] = await Promise.all([nachrichtenLaden(id, anzahl), unterlagenLaden(id)]);
    setServer(r.liste);
    setMehr(r.mehr);
    setUnterlagen(u.liste);
    setOffline(r.offline || !navigator.onLine);
    setFehler(r.offline ? null : r.fehler);
    setJetzt(new Date());
    await lokalLaden();
    // Links für Fotos, Dateien und Unterlagen (10 Minuten gültig, beim nächsten Laden neu)
    if (!r.offline) {
      const pfade = [...r.liste.filter((n) => n.datei_pfad && n.art !== 'text').map((n) => n.datei_pfad!), ...u.liste.map((x) => x.datei_pfad)];
      setLinks(await bildLinks(pfade));
    }
    if (!r.offline && !r.fehler && document.visibilityState === 'visible') {
      void gelesenSetzen(id, team).then(() => posteingangLaden(ansicht));
    }
  }, [id, anzahl, team, ansicht, lokalLaden]);

  useEffect(() => { void laden(); }, [laden]);
  useChatLive(id, laden);
  // Die Warteschlange hat gesendet (oder es kam etwas dazu): Stand vom Gerät und vom Server neu
  useEffect(() => warteschlangeBeobachten((erg) => { void (erg && erg.gesendet > 0 ? laden() : lokalLaden()); }), [laden, lokalLaden]);
  // «Zurückziehen» verschwindet nach 5 Minuten von selbst
  useEffect(() => { const t = setInterval(() => setJetzt(new Date()), 30 * 1000); return () => clearInterval(t); }, []);

  const alle = useMemo(() => zusammenfuehren(server ?? [], lokal), [server, lokal]);
  const tage = useMemo(() => nachTagen(alle, jetzt), [alle, jetzt]);

  // Nach unten: beim ersten Laden und wenn eine neue Nachricht dazukommt
  const letzte = alle.length ? alle.reduce((a, b) => (a.erstellt_am > b.erstellt_am ? a : b)).id : '';
  useEffect(() => {
    if (tab !== 'nachrichten' || !letzte) return;
    ende.current?.scrollIntoView({ block: 'end', behavior: erstesMal.current ? 'auto' : 'smooth' });
    erstesMal.current = false;
  }, [letzte, tab]);

  if (!ich) return <OhneTeam />;

  async function senden(p: Omit<ChatPayload, 'id' | 'baustelle_id' | 'seite' | 'team_id' | 'geschrieben_am'> & { id?: string }, datei?: Blob) {
    setSendFehler(null);
    const payload: ChatPayload = {
      id: p.id ?? crypto.randomUUID(), baustelle_id: id, seite: ich!.seite, team_id: teamVon(ich),
      art: p.art, text: p.text, datei_pfad: p.datei_pfad, datei_name: p.datei_name, datei_typ: p.datei_typ, datei_groesse: p.datei_groesse,
      geschrieben_am: new Date().toISOString(),
    };
    try {
      await enqueueChat(payload, datei);
    } catch (e) {
      setSendFehler('Konnte nicht auf dem Gerät abgelegt werden: ' + (e instanceof Error ? e.message : String(e)));
      return;
    }
    await lokalLaden();
    if (supabase && navigator.onLine) void flushNachSupabase(supabase).catch(() => undefined);
  }

  async function textSenden(t: string) {
    const s = t.trim();
    if (!s) return;
    setText('');
    if (feld.current) feld.current.style.height = '';
    await senden({ art: 'text', text: s.slice(0, 4000), datei_pfad: null, datei_name: null, datei_typ: null, datei_groesse: null });
  }

  async function dateiSenden(f: File | null) {
    if (!f) return;
    const p = dateiPruefen(f);
    if (!p.ok) { setSendFehler(p.fehler); return; }
    const nid = crypto.randomUUID();
    if (p.art === 'foto') {
      let bild: Blob;
      try { bild = await fotoVerkleinern(f); } catch { setSendFehler('Das Bild liess sich nicht lesen.'); return; }
      const name = f.name.replace(/\.[a-z0-9]{1,8}$/i, '') + '.jpg';
      await senden({ id: nid, art: 'foto', text: null, datei_pfad: chatPfad(id, nid, crypto.randomUUID(), 'jpg'), datei_name: name.slice(0, 200), datei_typ: 'image/jpeg', datei_groesse: bild.size }, bild);
    } else {
      if (f.size > MAX_BYTES) { setSendFehler(`Zu gross (${groesseText(f.size)}) — höchstens 20 MB.`); return; }
      await senden({ id: nid, art: 'datei', text: null, datei_pfad: chatPfad(id, nid, crypto.randomUUID(), endung(f.name)), datei_name: f.name.slice(0, 200), datei_typ: f.type || null, datei_groesse: f.size }, f);
    }
  }

  async function zurueckBestaetigt(n: ChatNachricht) {
    setFrage(null);
    const f = await zurueckziehen(n.id);
    if (f) setSendFehler(f);
    void laden();
  }

  const titel = kopf?.bezeichnung ?? kopf?.konto_nr ?? 'Baustelle';
  const adresse = kopf ? [kopf.strasse, [kopf.plz, kopf.ort].filter(Boolean).join(' ')].filter(Boolean).join(', ') : '';
  const sichtbareUnterlagen = (unterlagen ?? []).filter((u) => ich.seite === 'buero' || !u.ausgeblendet_am).length;

  return (
    <Shell schmal krume={titel}>
      <div className="space-y-4">
        <header className="space-y-3">
          <div className="min-w-0" data-bleibt-deutsch>
            {kopf && <span className="knr">{kopf.konto_nr}</span>}
            <h1 className="font-display text-[22px] font-semibold leading-tight">{titel}</h1>
            {adresse && <p className="truncate text-sm text-ink3">{adresse}</p>}
          </div>
          <Segment
            label="Bereich"
            wert={tab}
            aendern={(w) => setParams(w === 'unterlagen' ? { tab: 'unterlagen' } : {}, { replace: true })}
            optionen={[
              { wert: 'nachrichten', text: 'Nachrichten' },
              { wert: 'unterlagen', text: <>Unterlagen{sichtbareUnterlagen > 0 && <span className="zahl opacity-60">{sichtbareUnterlagen}</span>}</> },
            ]}
          />
        </header>

        {offline && <Hinweis>Ohne Netz — gezeigt wird der letzte Stand. Neue Nachrichten gehen raus, sobald Netz da ist.</Hinweis>}
        {fehler && !offline && <Hinweis><span>Chat konnte nicht geladen werden.</span> {/Berechtigung|permission|row-level/i.test(fehler) ? 'Kein Zugang zu dieser Baustelle.' : fehler}</Hinweis>}

        {tab === 'unterlagen' ? (
          <Unterlagen baustelle={id} buero={ich.seite === 'buero'} liste={unterlagen} links={links} offline={offline} onNeu={() => void laden()} />
        ) : (
          <>
            <section aria-label="Nachrichten" className="space-y-1">
              {mehr && (
                <div className="pb-2 text-center">
                  <button type="button" className="btn-ghost text-xs" onClick={() => setAnzahl((a) => a + 200)}>Ältere Nachrichten laden</button>
                </div>
              )}
              {server === null && lokal.length === 0 ? <p className="card text-sm text-ink3">Lädt …</p>
                : alle.length === 0 ? (
                  <div className="card flex items-start gap-3">
                    <MessagesSquare size={20} className="mt-0.5 shrink-0 text-ink3" aria-hidden="true" />
                    <p className="text-sm text-ink2">
                      {ich.seite === 'buero'
                        ? 'Noch keine Nachricht. Was hier steht, sieht der Chefmonteur jedes Teams, das auf dieser Baustelle eingeplant ist — am Handy, mit Benachrichtigung.'
                        : 'Noch keine Nachricht. Was hier steht, sieht das Büro sofort.'}
                    </p>
                  </div>
                ) : tage.map((g) => (
                  <div key={g.tag} className="space-y-2">
                    <div className={'sticky top-14 z-10 flex justify-center py-1.5 ' + (ich.seite === 'buero' ? 'lg:top-2' : '')}>
                      <span className="rounded-full bg-surface/95 px-3 py-0.5 text-[11.5px] font-medium text-ink3 shadow-[0_1px_2px_rgb(17_17_19/0.06)] ring-1 ring-line">{g.tag}</span>
                    </div>
                    {g.nachrichten.map((n, i) => {
                      const vor = g.nachrichten[i - 1];
                      const eigen = istEigene(n, ich);
                      const mitAbsender = !vor || vor.seite !== n.seite || vor.team_id !== n.team_id || vor.absender_name !== n.absender_name
                        || new Date(n.erstellt_am).getTime() - new Date(vor.erstellt_am).getTime() > 15 * 60 * 1000;
                      const bild = n.lokal ? lokalBilder[n.id] : n.datei_pfad ? links[n.datei_pfad] : undefined;
                      return (
                        <Blase key={n.id} n={n} eigen={eigen} ich={ich} konto={konto} jetzt={jetzt} bild={bild} mitAbsender={mitAbsender}
                          onZurueck={setFrage} onNochmals={(x) => void chatNochmals(x.id).then(() => supabase && flushNachSupabase(supabase)).then(() => lokalLaden())} />
                      );
                    })}
                  </div>
                ))}
              <div ref={ende} />
            </section>

            {frage && (
              <div className="card space-y-2 border-line-strong" role="alertdialog" aria-label="Zurückziehen?">
                <p className="text-[14px] font-semibold">Nachricht zurückziehen?</p>
                <p className="text-[13px] text-ink3">Sie bleibt durchgestrichen sichtbar — gelöscht wird nichts.</p>
                <div className="flex gap-2">
                  <button type="button" className="btn-ghost flex-1" onClick={() => setFrage(null)}>Abbrechen</button>
                  <button type="button" className="btn-ghost flex-1 text-accent-deep" onClick={() => void zurueckBestaetigt(frage)}>Zurückziehen</button>
                </div>
              </div>
            )}

            {/* Schreiben — klebt unten, am Handy mit dem Daumen erreichbar */}
            <div className={'sticky bottom-0 z-10 -mx-5 border-t border-line bg-ground/95 px-5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-2.5 backdrop-blur ' + (ich.seite === 'buero' ? 'md:-mx-8 md:px-8 lg:-mx-12 lg:px-12' : '')}>
              {ich.seite === 'team' && (
                <div className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5 [scrollbar-width:none]">
                  {SCHNELL_ANTWORTEN.map((s) => (
                    <button key={s} type="button" className="shrink-0 rounded-full border border-line bg-surface px-3 py-1.5 text-[12.5px] font-medium text-ink2 hover:text-ink" onClick={() => void textSenden(s)}>{s}</button>
                  ))}
                </div>
              )}
              {sendFehler && <p className="mb-2 text-[12.5px] text-accent-deep" role="alert">{sendFehler}</p>}
              <div className="flex items-end gap-2">
                <input ref={kamera} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { void dateiSenden(e.target.files?.[0] ?? null); e.target.value = ''; }} />
                <input ref={anhang} type="file" accept="image/*,application/pdf,.dwg,.dxf,.doc,.docx,.xls,.xlsx,.txt" className="hidden" onChange={(e) => { void dateiSenden(e.target.files?.[0] ?? null); e.target.value = ''; }} />
                <button type="button" onClick={() => kamera.current?.click()} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink2 hover:text-ink" aria-label="Foto aufnehmen" title="Foto">
                  <Camera size={19} aria-hidden="true" />
                </button>
                <button type="button" onClick={() => anhang.current?.click()} className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-line bg-surface text-ink2 hover:text-ink" aria-label="Datei anhängen" title="Datei oder Plan (bis 20 MB)">
                  <Paperclip size={19} aria-hidden="true" />
                </button>
                <textarea
                  ref={feld}
                  rows={1}
                  value={text}
                  maxLength={4000}
                  onChange={(e) => { setText(e.target.value); e.target.style.height = ''; e.target.style.height = Math.min(e.target.scrollHeight, 160) + 'px'; }}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && window.matchMedia('(pointer: fine)').matches) { e.preventDefault(); void textSenden(text); } }}
                  placeholder="Nachricht"
                  aria-label="Nachricht schreiben"
                  className="field min-h-11 flex-1 resize-none py-2.5 leading-snug"
                />
                <button type="button" onClick={() => void textSenden(text)} disabled={!text.trim()} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-accent text-white shadow-[0_6px_14px_-6px_rgb(224_48_30/0.7)] transition disabled:bg-line-strong disabled:shadow-none" aria-label="Senden">
                  <ArrowUp size={20} strokeWidth={2.4} aria-hidden="true" />
                </button>
              </div>
            </div>
          </>
        )}
        {!kopf && !server?.length && fehler && <button type="button" className="btn-ghost" onClick={() => navigate('/chat')}>Zur Liste</button>}
      </div>
    </Shell>
  );
}
