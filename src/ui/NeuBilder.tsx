/**
 * Bilder der Einführung «Neu in Rapporto» (T-21): kleine Nachbauten der echten Bedienelemente — dieselben Farben,
 * Radien, Schatten und Wörter wie auf der Seite, auf der man die Funktion findet. Keine Fotos, keine Symbole von der
 * Stange. Jedes Bild bewegt sich einmal kurz (Unterschrift zieht sich, Haken setzen sich), «Weniger Bewegung» zeigt
 * gleich den Endstand (index.css `.neu-*`).
 *
 * Alles hier ist Schmuck: `aria-hidden`, nicht bedienbar. Baustellen und Namen bleiben deutsch (`data-bleibt-deutsch`),
 * Knopfwörter laufen durch die albanische Oberfläche wie auf der echten Seite.
 */
import type { ReactNode } from 'react';
import { Check, Download, FileText, Mail, MessageCircle, Minus, Pause, Plus, Repeat, Send } from 'lucide-react';
import type { NeuBild } from '../lib/neu';

function Blatt({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <div className={'neu-blatt relative rounded-[16px] bg-white shadow-[0_1px_2px_rgb(17_17_19/0.05),0_22px_44px_-22px_rgb(17_17_19/0.32)] ' + className}>{children}</div>;
}

/** Leise Beschriftung wie `.lbl`, nur kleiner */
const Klein = ({ children, className = '' }: { children: ReactNode; className?: string }) => (
  <p className={'text-[10.5px] font-medium text-ink3 ' + className}>{children}</p>
);

/** Kontonummer wie `.knr` */
const Knr = ({ n }: { n: string }) => <span className="knr text-[10.5px]!">{n}</span>;

/** Eine Unterschrift, die sich zieht (Strichlänge per pathLength=1) */
function Unterschrift({ className = '', d }: { className?: string; d: string }) {
  return (
    <svg viewBox="0 0 240 64" className={className} fill="none" aria-hidden="true">
      <path d={d} pathLength={1} className="neu-strich" stroke="#1a1917" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
const SIGNATUR_HUBER =
  'M10 44 C 14 18, 22 14, 24 40 C 26 58, 32 18, 38 20 C 44 22, 40 50, 48 48 C 56 46, 60 26, 66 30 C 72 34, 66 50, 76 48 ' +
  'C 86 46, 88 22, 94 24 C 100 26, 92 54, 104 50 C 114 46, 116 34, 124 38 C 132 42, 126 52, 136 48 C 150 42, 154 28, 164 32 ' +
  'C 174 36, 170 48, 182 44 C 198 38, 212 30, 232 26 M 58 56 C 104 52, 166 54, 226 46';
const SIGNATUR_KELLER =
  'M12 40 C 18 16, 26 20, 22 34 C 18 46, 34 30, 40 36 C 46 42, 52 22, 58 28 C 64 34, 58 46, 70 42 C 84 36, 86 20, 92 26 ' +
  'C 98 32, 94 44, 106 40 C 120 34, 124 24, 132 30 C 140 36, 136 46, 150 40 C 168 32, 186 30, 214 28';

// ── Büro ────────────────────────────────────────────────────────────────────

function BildUnterschrift() {
  return (
    <div className="relative">
      <Blatt className="w-[272px] p-4 pb-7">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-semibold text-ink">Regierapport 1042</p>
          <span className="inline-flex items-center gap-1 rounded-full bg-good-soft px-2 py-0.5 text-[10.5px] font-semibold text-good-deep"><Check size={11} strokeWidth={2.6} />bestätigt</span>
        </div>
        <p className="mt-0.5 text-[11px] text-ink3" data-bleibt-deutsch>Eigerplatz 5, Bern</p>
        <Klein className="mt-3">Bestätigt durch</Klein>
        <Unterschrift className="-mb-1 h-[52px] w-full" d={SIGNATUR_HUBER} />
        <div className="border-t border-line pt-1.5">
          <p className="text-[12px] font-semibold text-ink" data-bleibt-deutsch>Marco Huber</p>
          <p className="text-[10px] leading-snug text-ink3">Digital unterschrieben am 03.12.2026, 14:32 Uhr</p>
        </div>
      </Blatt>
      <span className="neu-auf neu-v5 absolute -bottom-5 -right-5 inline-flex items-center gap-1.5 rounded-full border border-[rgb(26_25_23/0.1)] bg-white px-3.5 py-2 text-[12px] font-semibold text-ink shadow-[0_1px_2px_rgb(17_17_19/0.06),0_12px_24px_-10px_rgb(17_17_19/0.3)]">
        <Download size={13} strokeWidth={2.2} className="text-accent" />PDF mit Unterschrift
      </span>
    </div>
  );
}

function BildNachtrag() {
  return (
    <Blatt className="w-[284px] p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[13px] font-semibold text-ink">Nachtrag</p>
        <span className="relative inline-grid text-[10.5px] font-semibold">
          <span className="neu-weg neu-v4 col-start-1 row-start-1 rounded-full bg-surface-2 px-2 py-0.5 text-ink3">wartet auf Unterschrift</span>
          <span className="neu-dazu neu-v4 col-start-1 row-start-1 inline-flex items-center justify-center gap-1 rounded-full bg-good-soft px-2 py-0.5 text-good-deep"><Check size={11} strokeWidth={2.6} />unterschrieben</span>
        </span>
      </div>
      <Klein className="mt-2.5">Was genau?</Klein>
      <p className="mt-1 rounded-[10px] bg-surface-2 px-2.5 py-2 text-[11.5px] leading-snug text-ink2" data-bleibt-deutsch>Zusätzliche Lage an der Nordfassade, mit Bordbrettern.</p>
      <p className="mt-1.5 text-[10.5px] text-ink3">Gewünschter Termin · Mi 9.12.</p>
      <div className="mt-2.5 rounded-[12px] border border-dashed border-line-strong px-2 pt-1">
        <Unterschrift className="h-[40px] w-full" d={SIGNATUR_KELLER} />
      </div>
      <p className="mt-1 text-[10.5px] text-ink3">Name in Druckschrift · <span className="font-semibold text-ink2" data-bleibt-deutsch>Sandra Keller</span></p>
      <span className="cta mt-2.5 py-2! text-[12px]!">Unterschreiben und bestätigen</span>
    </Blatt>
  );
}

const MATERIAL = [
  { text: 'Rahmen 2.0 m', menge: '12' },
  { text: 'Beläge 3.07 m', menge: '20' },
  { text: 'Konsolen 0.73 m', menge: '8' },
  { text: 'Bordbretter', menge: '' },
];

function HakenFeld({ an, v }: { an: boolean; v: number }) {
  return an
    ? <span className={'neu-haken neu-v' + v + ' grid h-[18px] w-[18px] shrink-0 place-items-center rounded-[6px] bg-good text-white'}><Check size={12} strokeWidth={3} /></span>
    : <span className="h-[18px] w-[18px] shrink-0 rounded-[6px] border border-line" />;
}

function MaterialListe({ teilen = false }: { teilen?: boolean }) {
  const erledigt = [true, true, false, false];
  return (
    <div className="relative">
      <Blatt className="w-[284px] p-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-[12.5px]"><span className="font-semibold text-ink">Team 2</span><span className="text-ink3" data-bleibt-deutsch> · Luan Berisha</span><span className="text-ink3"> · 6:40</span></p>
          <span className="flex items-center gap-1.5">
            <span className="font-mono text-[11px] tabular-nums text-ink3">2/4</span>
            {teilen && <span className="grid h-6 w-6 place-items-center rounded-full border border-line bg-surface-2 text-ink2"><Send size={11} /></span>}
          </span>
        </div>
        <p className="mt-0.5 flex items-baseline gap-1.5 text-[11.5px] text-ink2" data-bleibt-deutsch><Knr n="903673" />Viktoriastrasse 12, Bern</p>
        <div className="mt-2.5 space-y-[7px]">
          {MATERIAL.map((m, i) => (
            <div key={m.text} className="flex items-center gap-2.5">
              <HakenFeld an={erledigt[i]} v={2 + i * 2} />
              <span className={'flex min-w-0 flex-1 items-baseline gap-2 text-[12.5px] ' + (erledigt[i] ? 'text-ink3 line-through decoration-ink3/50' : 'text-ink')} data-bleibt-deutsch>
                <span className="w-5 shrink-0 text-right font-mono tabular-nums text-ink3">{m.menge}</span>{m.text}
              </span>
            </div>
          ))}
        </div>
        <span className="cta cta-good mt-3 inline-flex w-auto! items-center gap-1.5 px-3! py-1.5! text-[11.5px]!"><Check size={13} strokeWidth={2.4} />Alles bereit</span>
      </Blatt>
      {teilen && (
        <div className="neu-auf neu-v6 absolute -right-7 top-9 w-[148px] rounded-[12px] border border-line bg-white p-1 text-[11.5px] shadow-[0_14px_30px_-12px_rgb(17_17_19/0.35)]">
          <p className="flex items-center gap-2 rounded-[8px] px-2 py-1.5 text-ink"><Mail size={13} className="text-ink3" />Per Mail</p>
          <p className="flex items-center gap-2 rounded-[8px] bg-surface-2 px-2 py-1.5 text-ink"><MessageCircle size={13} className="text-ink3" />Per WhatsApp</p>
        </div>
      )}
    </div>
  );
}

function BildSerien() {
  const wochen = [
    { kw: 'KW 50', tage: ['7.', '8.', '9.', '10.', '11.'], feiertag: false },
    { kw: 'KW 51', tage: ['14.', '15.', '16.', '17.', '18.'], feiertag: false },
    { kw: 'KW 52', tage: ['21.', '22.', '23.', '24.', '25.'], feiertag: true },
  ];
  return (
    <Blatt className="w-[308px] p-3.5">
      <div className="flex items-center justify-between gap-2 px-0.5">
        <p className="text-[12.5px] font-semibold text-ink">Team 4</p>
        <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-[10.5px] font-semibold text-ink2"><Repeat size={11} strokeWidth={2.2} />Jede Woche · Fr</span>
      </div>
      <div className="mt-2 grid grid-cols-[34px_repeat(4,minmax(0,1fr))_minmax(0,2.1fr)] gap-x-1 gap-y-1.5 text-[9.5px] text-ink3">
        <span />
        {['Mo', 'Di', 'Mi', 'Do', 'Fr'].map((t) => <span key={t} className="text-center font-medium">{t}</span>)}
        {wochen.map((w, wi) => (
          <Zeile key={w.kw} kw={w.kw}>
            {w.tage.map((t, i) => {
              const fr = i === 4;
              if (fr && w.feiertag) {
                return (
                  <span key={t} className="neu-auf grid h-9 place-items-center rounded-[8px] bg-surface-2 px-0.5 text-center leading-tight text-ink3" style={{ animationDelay: `${0.25 + wi * 0.18}s` }}>
                    <span><span className="block text-[8.5px] font-semibold">Weihnachten</span><span className="block text-[8px]">ausgelassen</span></span>
                  </span>
                );
              }
              if (fr) {
                return (
                  <span key={t} className="neu-auf relative flex h-9 flex-col justify-center overflow-hidden rounded-[8px] border border-line bg-white pl-2 pr-1 text-left shadow-[0_1px_2px_rgb(40_30_20/0.05)]" style={{ animationDelay: `${0.25 + wi * 0.18}s` }}>
                    <span className="absolute inset-y-0 left-0 w-[3px] bg-steel" />
                    <span className="text-[9.5px] font-bold leading-none text-ink">13:00</span>
                    <span className="truncate text-[8.5px] font-semibold leading-tight text-ink2">Gerüstkontrolle</span>
                    <Repeat size={8} strokeWidth={2.4} className="absolute right-1 top-1 text-ink3/70" />
                  </span>
                );
              }
              return <span key={t} className="grid h-9 place-items-center rounded-[8px] border border-dashed border-line-strong/60 text-[9px] text-ink3/80">{t}</span>;
            })}
          </Zeile>
        ))}
      </div>
      <p className="mt-2.5 rounded-[10px] bg-amber-soft px-2.5 py-1.5 text-[10.5px] leading-snug text-amber-deep">Fr 25.12. ist Weihnachten — wird ausgelassen.</p>
    </Blatt>
  );
}
function Zeile({ kw, children }: { kw: string; children: ReactNode }) {
  return (<><span className="self-center text-[9.5px] font-medium">{kw}</span>{children}</>);
}

/** Kleines gezeichnetes Baustellenfoto: Fassade mit Gerüst (Stiele, Lagen, Streben) */
function GeruestFoto() {
  return (
    <svg viewBox="0 0 160 92" preserveAspectRatio="xMidYMid slice" className="block h-[84px] w-[200px] max-w-full" aria-hidden="true">
      <defs>
        <linearGradient id="neu-himmel" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#dbe8f5" /><stop offset="1" stopColor="#f3efe8" /></linearGradient>
      </defs>
      <rect width="160" height="92" fill="url(#neu-himmel)" />
      <rect x="30" y="20" width="100" height="72" fill="#e8dccb" />
      {[0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => <rect key={`${r}-${c}`} x={40 + c * 23} y={28 + r * 20} width="12" height="12" rx="1" fill="#c9d6e2" />))}
      <g stroke="#8a867e" strokeWidth="1.6" strokeLinecap="round">
        {[24, 52, 80, 108, 136].map((x) => <line key={x} x1={x} y1="14" x2={x} y2="92" />)}
        {[24, 44, 64, 84].map((y) => <line key={y} x1="24" y1={y} x2="136" y2={y} />)}
        <line x1="24" y1="84" x2="52" y2="64" strokeWidth="1.2" /><line x1="80" y1="64" x2="108" y2="44" strokeWidth="1.2" />
      </g>
      <g fill="#e0301e">{[44, 64, 84].map((y) => <rect key={y} x="24" y={y - 2.4} width="112" height="2.4" opacity="0.55" />)}</g>
    </svg>
  );
}

function ChatBlase({ eigen, children, absender, zeit, v }: { eigen: boolean; children: ReactNode; absender?: string; zeit: string; v: number }) {
  return (
    <div className={'neu-auf neu-v' + v + ' flex flex-col ' + (eigen ? 'items-end' : 'items-start')}>
      {absender && <span className={'mb-0.5 px-1 text-[10px] font-semibold ' + (absender.startsWith('Büro') ? 'text-steel' : 'text-ink2')}>{absender}</span>}
      <div className={'max-w-[88%] rounded-[14px] border px-2.5 py-1.5 text-[11.5px] leading-snug shadow-[0_1px_2px_rgb(17_17_19/0.04)] ' + (eigen ? 'rounded-tr-[5px] border-steel/15 bg-steel-soft' : 'rounded-tl-[5px] border-line bg-surface')}>
        {children}
        <span className="mt-0.5 block text-right text-[9px] text-ink3">{zeit}</span>
      </div>
    </div>
  );
}

function PdfChip() {
  return (
    <span className="my-0.5 flex items-center gap-2 rounded-[9px] bg-white/70 py-0.5 pr-1">
      <span className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px] bg-accent-soft text-accent-deep"><FileText size={13} /></span>
      <span className="min-w-0"><span className="block truncate text-[11px] font-semibold text-ink" data-bleibt-deutsch>Gerüstplan Etappe 2.pdf</span><span className="block text-[9.5px] text-ink3">PDF · 1.2 MB</span></span>
    </span>
  );
}

function ChatKopf() {
  return (
    <div className="space-y-2 border-b border-line px-3 pb-2.5 pt-3">
      <p className="flex items-baseline gap-1.5 text-[12.5px] font-semibold text-ink" data-bleibt-deutsch>Eigerplatz 5, Bern <Knr n="903512" /></p>
      <span className="grid grid-cols-2 schiene p-[3px]! text-[10.5px] font-semibold">
        <button type="button" tabIndex={-1} className="schiene-an px-2 py-0.5">Nachrichten</button>
        <button type="button" tabIndex={-1} className="px-2 py-0.5">Unterlagen</button>
      </span>
    </div>
  );
}

function BildChatBuero() {
  return (
    <Blatt className="w-[300px] overflow-hidden">
      <ChatKopf />
      <div className="space-y-2 bg-ground/60 px-3 py-2.5">
        <ChatBlase eigen={false} absender="Team 2 · Luan Berisha" zeit="15:42" v={2}>
          <span className="-mx-1 mb-1 mt-0.5 block overflow-hidden rounded-[9px]"><GeruestFoto /></span>
          <span data-bleibt-deutsch>Nordseite steht, Anker gesetzt.</span>
        </ChatBlase>
        <ChatBlase eigen zeit="15:48" v={5}>
          <PdfChip />
          <span data-bleibt-deutsch>Danke! Hier der Plan für Etappe 2.</span>
        </ChatBlase>
      </div>
    </Blatt>
  );
}

function BildChatChef() {
  return (
    <Blatt className="w-[300px] overflow-hidden">
      <ChatKopf />
      <div className="space-y-2 bg-ground/60 px-3 pb-2 pt-2.5">
        <ChatBlase eigen zeit="15:42" v={2}>
          <span className="-mx-1 mb-1 mt-0.5 block overflow-hidden rounded-[9px]"><GeruestFoto /></span>
          <span data-bleibt-deutsch>Nordseite steht, Anker gesetzt.</span>
        </ChatBlase>
        <ChatBlase eigen={false} absender="Büro · Bauführer" zeit="15:48" v={5}>
          <span data-bleibt-deutsch>Danke! Der Plan für Etappe 2 liegt unter Unterlagen.</span>
        </ChatBlase>
      </div>
      <div className="neu-auf neu-v7 flex gap-1.5 overflow-hidden border-t border-line px-3 py-2">
        {['Verstanden', 'Erledigt', 'Wir sind unterwegs'].map((t) => (
          <span key={t} className="shrink-0 rounded-full border border-line bg-white px-2.5 py-1 text-[10.5px] font-semibold text-ink2">{t}</span>
        ))}
      </div>
    </Blatt>
  );
}

/** Gezeichneter Kartenausschnitt (hell wie die swisstopo-Basiskarte): Strassen, Aare, Park */
function KarteGrund() {
  return (
    <svg viewBox="0 0 300 196" className="absolute inset-0 h-full w-full" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="300" height="196" fill="#f2efe9" />
      <path d="M-10 150 C 50 120, 90 170, 150 140 S 250 110, 320 140 L 320 196 L -10 196 Z" fill="#dcebf7" />
      <path d="M-10 150 C 50 120, 90 170, 150 140 S 250 110, 320 140" fill="none" stroke="#c4dbef" strokeWidth="1.5" />
      <path d="M196 18 C 236 8, 276 30, 268 62 C 260 90, 214 86, 200 66 C 188 50, 176 26, 196 18 Z" fill="#e2efdf" />
      <g stroke="#ffffff" strokeLinecap="round" fill="none">
        <path d="M-10 70 L 320 46" strokeWidth="9" /><path d="M70 -10 L 104 206" strokeWidth="7" /><path d="M150 -10 C 160 60, 170 100, 214 206" strokeWidth="6" />
        <path d="M-10 108 L 140 96 L 320 92" strokeWidth="5" /><path d="M230 -10 L 246 206" strokeWidth="4" />
      </g>
      <g stroke="#e4ded3" strokeLinecap="round" fill="none" strokeWidth="1">
        <path d="M-10 70 L 320 46" strokeWidth="10" opacity="0.5" />
      </g>
      <g fill="#e6e1d8">
        {[[20, 20, 34, 24], [118, 18, 22, 20], [20, 80, 30, 14], [176, 70, 24, 16], [112, 110, 22, 18], [262, 96, 30, 22]].map(([x, y, w, h]) => <rect key={`${x}-${y}`} x={x} y={y} width={w} height={h} rx="2" />)}
      </g>
    </svg>
  );
}

function TeamPunkt({ x, y, text, v, blass = false, pause = false }: { x: number; y: number; text: string; v: number; blass?: boolean; pause?: boolean }) {
  return (
    <span className={'neu-auf neu-v' + v + ' absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center'} style={{ left: x, top: y }}>
      <span className={'mb-1 whitespace-nowrap rounded-full border border-[rgb(17_17_19/0.12)] bg-white px-2 py-0.5 text-[10px] font-semibold shadow-[0_6px_14px_-8px_rgb(17_17_19/0.5)] ' + (pause ? 'text-ink3' : 'text-ink')}>{text}</span>
      <span className="relative grid h-3.5 w-3.5 place-items-center">
        {!pause && !blass && <span className="neu-puls absolute inset-0 rounded-full bg-steel/40" />}
        <span className={'relative h-3.5 w-3.5 rounded-full border-2 border-white shadow-[0_2px_6px_rgb(17_17_19/0.3)] ' + (pause ? 'bg-ink3' : blass ? 'bg-steel/55' : 'bg-steel')} />
      </span>
    </span>
  );
}

function BildStandortBuero() {
  return (
    <Blatt className="h-[196px] w-[300px] overflow-hidden">
      <KarteGrund />
      <span className="absolute left-2.5 top-2.5 inline-flex items-center gap-1.5 rounded-full bg-white/95 px-2.5 py-1 text-[10.5px] font-semibold text-ink shadow-[0_2px_8px_-2px_rgb(17_17_19/0.25)]">
        <span className="h-2 w-2 rounded-full bg-steel" />Live-Standort · heute
      </span>
      <span className="absolute grid h-6 w-6 place-items-center rounded-[8px] border-2 border-white bg-ink text-white shadow-[0_6px_16px_-8px_rgb(17_17_19/0.6)]" style={{ left: 38, top: 126 }}>
        <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round"><path d="M4 11 12 4l8 7v9H4z" /></svg>
      </span>
      <TeamPunkt x={118} y={70} text="Team 2 · vor 3 Min." v={2} />
      <TeamPunkt x={226} y={112} text="Team 1 · vor 1 Min." v={4} />
      <TeamPunkt x={86} y={150} text="Team 4 · pausiert" v={6} pause />
    </Blatt>
  );
}

function BildStandortChef() {
  return (
    <Blatt className="w-[292px] overflow-hidden">
      <div className="flex h-10 items-center gap-2 border-b border-line px-3">
        <span className="marke h-5 w-5 rounded-[6px]!" />
        <span className="text-[12px] font-semibold tracking-[-0.02em]">Rapport<span className="wortmarke-akzent">o</span></span>
      </div>
      <div className="neu-auf neu-v2 flex items-center gap-2 border-b border-good/25 bg-good-soft px-3 py-2 text-[11px]">
        <span className="neu-gruen-puls" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-good-deep">Standort wird geteilt (Arbeitszeit)</span>
          <span className="block text-[9.5px] text-ink3"><span>bis 18:00</span> · <span>Nicht mehr teilen</span></span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line-strong bg-white px-2 py-0.5 text-[10px] font-semibold text-ink2"><Pause size={10} />Pausieren</span>
      </div>
      <div className="space-y-2 bg-ground/60 p-3">
        <div className="rounded-[12px] bg-white p-2.5 shadow-[0_1px_2px_rgb(17_17_19/0.05)]">
          <p className="text-[10px] font-medium text-ink3">Heute</p>
          <p className="text-[12.5px] font-semibold text-ink" data-bleibt-deutsch>Eigerplatz 5, Bern</p>
          <div className="mt-2 h-1.5 w-2/3 rounded-full bg-surface-2" /><div className="mt-1.5 h-1.5 w-1/2 rounded-full bg-surface-2" />
        </div>
      </div>
    </Blatt>
  );
}

function BildNachfrage() {
  return (
    <Blatt className="w-[300px] overflow-hidden p-4 pl-5">
      <span className="absolute bottom-4 left-0 top-4 w-[3px] rounded-r-full bg-accent" />
      <p className="text-[13.5px] font-semibold text-ink">Frist seit 3 Tagen abgelaufen</p>
      <p className="mt-0.5 text-[11.5px] text-ink3">Der Kunde hat weder bestätigt noch zurückgefragt.</p>
      <div className="mt-3 flex items-center gap-3">
        <span className="cta cta-accent w-auto! px-3.5! py-2! text-[11.5px]!">Nochmals nachfragen</span>
        <span className="text-[11.5px] font-semibold text-steel">Per WhatsApp</span>
      </div>
      <p className="mt-2 text-[10px] text-ink3" data-bleibt-deutsch>Mail an bauleitung@keller-bau.ch mit neuer Frist.</p>
      <p className="neu-auf neu-v6 mt-2 rounded-[10px] bg-good-soft px-2.5 py-1.5 text-[11px] font-semibold text-good-deep">Nachfrage gesendet ✓ — Frist bis Fr 11.12.</p>
    </Blatt>
  );
}

function BildBetrag() {
  return (
    <Blatt className="w-[304px] p-4">
      <Klein>Positionen</Klein>
      <div className="mt-1 divide-y divide-line/70">
        <Position text="Gerüstbauer · 7.0 h" betrag="Fr. 476.00" pille />
        <Position text="Lieferwagen" betrag="Fr. 95.00" />
        <div className="flex items-center justify-between gap-2 py-1.5 text-[11.5px]">
          <span className="min-w-0 truncate text-ink">Etappenzuschlag</span>
          <span className="flex flex-col items-end">
            <span className="neu-feld flex h-7 w-[92px] items-center justify-end rounded-[9px] border border-steel/50 bg-white px-2 font-mono text-[11.5px] tabular-nums text-ink ring-2 ring-steel/15">60.50<span className="ki-cursor ml-px h-3! w-[1.5px]!" /></span>
            <span className="neu-auf neu-v6 mt-0.5 text-[9.5px] text-ink3">angepasst</span>
          </span>
        </div>
      </div>
      <div className="mt-1 flex items-center justify-between border-t border-line pt-2 text-[12.5px] font-semibold">
        <span>Total</span><span className="font-mono tabular-nums">Fr. 631.50</span>
      </div>
    </Blatt>
  );
}
function Position({ text, betrag, pille = false }: { text: string; betrag: string; pille?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 py-1.5 text-[11.5px]">
      <span className="min-w-0 truncate text-ink">{text}</span>
      <span className="flex items-center gap-2.5">
        {pille && (
          <span className="inline-flex h-6 items-stretch overflow-hidden rounded-full border border-line bg-surface shadow-[0_1px_2px_rgb(17_17_19/0.04)]">
            <span className="grid w-6 place-items-center text-ink3"><Minus size={11} strokeWidth={2.2} /></span>
            <span className="w-px bg-line" />
            <span className="grid w-6 place-items-center text-ink3"><Plus size={11} strokeWidth={2.2} /></span>
          </span>
        )}
        <span className="w-[92px] px-2 text-right font-mono tabular-nums underline decoration-line-strong decoration-dotted underline-offset-4">{betrag}</span>
      </span>
    </div>
  );
}

function BildAufgeraeumt() {
  const zellen: { h: string; s: 'frei' | 'gruen' | 'gelb' | 'leer' }[][] = [
    [{ h: '8.4', s: 'frei' }, { h: '8.4', s: 'frei' }, { h: '9.5', s: 'gelb' }, { h: '8.4', s: 'gruen' }, { h: '', s: 'leer' }],
    [{ h: '8.4', s: 'frei' }, { h: '8.0', s: 'frei' }, { h: '8.4', s: 'gruen' }, { h: '8.4', s: 'gruen' }, { h: '', s: 'leer' }],
  ];
  const strich = { frei: 'bg-good', gruen: 'bg-steel', gelb: 'bg-amber', leer: '' };
  return (
    <Blatt className="w-[304px] p-3.5">
      <div className="grid grid-cols-[52px_repeat(5,minmax(0,1fr))] gap-1.5 text-[9.5px] font-medium text-ink3">
        <span />
        {['Mo', 'Di', 'Mi', 'Do', 'Fr'].map((t) => <span key={t} className="text-center">{t}</span>)}
        {zellen.map((reihe, r) => (
          <Zeile2 key={r} team={`Team ${r + 1}`}>
            {reihe.map((z, i) => z.s === 'leer'
              ? <span key={i} className="h-10 rounded-[9px] border border-dashed border-line-strong/70" />
              : (
                <span key={i} className={'neu-auf relative flex h-10 flex-col justify-center rounded-[9px] border pl-2.5 text-left shadow-[0_1px_2px_rgb(17_17_19/0.04)] ' + (z.s === 'gelb' ? 'border-amber/30 bg-[#fffbf0]' : 'border-line bg-white')} style={{ animationDelay: `${0.15 + (r * 5 + i) * 0.05}s` }}>
                  <span className={'absolute bottom-2 left-0 top-2 w-[3px] rounded-r-full ' + strich[z.s]} />
                  <span className="font-mono text-[11.5px] font-bold tabular-nums text-ink">{z.h}</span>
                  <span className={'text-[8.5px] leading-none ' + (z.s === 'frei' ? 'text-good-deep' : z.s === 'gelb' ? 'text-amber-deep' : 'text-ink3')}>{z.s === 'frei' ? '✓ frei' : z.s === 'gelb' ? '>9.0 h' : 'offen'}</span>
                </span>
              ))}
          </Zeile2>
        ))}
      </div>
      <div className="mt-3 flex items-baseline justify-between rounded-[10px] bg-surface-2/70 px-2.5 py-1.5" data-bleibt-deutsch>
        <span className="text-[11.5px] font-semibold text-ink">Viktoriastrasse 12, Bern</span>
        <Knr n="903673" />
      </div>
    </Blatt>
  );
}
function Zeile2({ team, children }: { team: string; children: ReactNode }) {
  return (<><span className="self-center text-[10px] font-semibold text-ink2">{team}</span>{children}</>);
}

// ── Chefmonteur ─────────────────────────────────────────────────────────────

function BildMaterialChef() {
  return (
    <Blatt className="w-[292px] p-4">
      <span className="grid grid-cols-2 schiene p-[3px]! text-[11px] font-semibold">
        <button type="button" tabIndex={-1} className="px-2 py-1">Heute</button>
        <button type="button" tabIndex={-1} className="schiene-an px-2 py-1">Morgen</button>
      </span>
      <p className="mt-2.5 flex items-baseline gap-1.5 text-[12px] font-semibold text-ink" data-bleibt-deutsch><Knr n="903673" />Viktoriastrasse 12</p>
      <div className="mt-2 space-y-1.5">
        {MATERIAL.slice(0, 3).map((m, i) => (
          <div key={m.text} className={'neu-auf neu-v' + (1 + i * 2) + ' flex items-center gap-2'}>
            <span className="grid h-7 w-10 shrink-0 place-items-center rounded-[8px] border border-line-strong font-mono text-[11px] tabular-nums text-ink">{m.menge}</span>
            <span className="min-w-0 flex-1 truncate rounded-[8px] border border-line-strong px-2 py-1 text-[11.5px] text-ink" data-bleibt-deutsch>{m.text}</span>
          </div>
        ))}
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5">
        {['Netz', 'Bordbretter', 'Anker'].map((t) => (
          <span key={t} className="pille pille-plus px-2! py-0.5! text-[10.5px]!"><span className="pille-icon h-4! w-4!"><Plus size={10} strokeWidth={2.6} /></span><span data-bleibt-deutsch>{t}</span></span>
        ))}
      </div>
      <span className="cta mt-3 inline-flex items-center justify-center gap-1.5 py-2! text-[12px]!"><Check size={14} strokeWidth={2.4} />An das Lager senden</span>
    </Blatt>
  );
}

/** Das Bild zur Karte. */
export function NeuBildAnzeige({ bild }: { bild: NeuBild }) {
  switch (bild) {
    case 'unterschrift': return <BildUnterschrift />;
    case 'nachtrag': return <BildNachtrag />;
    case 'material-buero': return <MaterialListe />;
    case 'material-lager': return <MaterialListe teilen />;
    case 'serien': return <BildSerien />;
    case 'chat-buero': return <BildChatBuero />;
    case 'chat-chef': return <BildChatChef />;
    case 'standort-buero': return <BildStandortBuero />;
    case 'standort-chef': return <BildStandortChef />;
    case 'nachfrage': return <BildNachfrage />;
    case 'betrag': return <BildBetrag />;
    case 'aufgeraeumt': return <BildAufgeraeumt />;
    case 'material-chef': return <BildMaterialChef />;
  }
}
