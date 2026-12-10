import { useEffect, useRef, useState } from 'react';
import { Wisch } from '../../ui/Wisch';
import { Shell } from '../../ui/Shell';
import { Segment } from '../../ui/Segment';
import { Mitarbeiter } from './Mitarbeiter';
import { Teams } from './Teams';
import { Abwesenheiten } from './Abwesenheiten';
import { Kunden } from './Kunden';
import { Baustellen } from './Baustellen';
import { Demo } from './Demo';
import { DemoEinstellungen } from './DemoEinstellungen';
import { Einstellungen } from './Einstellungen';
import { funktion } from '../../lib/einstellungen';
import { istDemoFirma } from '../../lib/demo';
import { hashFuer, reiterListe, zielAusHash, type BaustellenTeil, type Reiter, type Ziel } from '../../lib/verwaltung';

/**
 * Stammdaten und Einstellungen. Seit T-70 (09.12.2026, Amir: «viel zu kompliziert und viel zu viel») fünf Reiter statt
 * acht: Kunden stehen unter «Baustellen» (Umschalter), die Material-Schnellwahl unter «Einstellungen», «Demo» nur in
 * Demo-Firmen als kleiner Zusatz. Alte Links (#kunden, #material, #demo …) führen an den neuen Ort (`zielAusHash`).
 */
export function Verwaltung() {
  const demo = istDemoFirma();
  const tabs = reiterListe({ demo });
  const [ziel, setZiel] = useState<Ziel>(() => zielAusHash(location.hash, { demo, material: funktion('material') }));
  const tab = ziel.reiter;

  // Am Handy ist die Reiter-Reihe wischbar — der gewählte Reiter soll sichtbar sein (z. B. nach #einstellungen)
  const aktiv = useRef<HTMLButtonElement>(null);
  useEffect(() => { aktiv.current?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); }, [tab]);

  function wechseln(reiter: Reiter, teil: BaustellenTeil = ziel.teil) {
    setZiel({ reiter, teil, anker: null });
    history.replaceState(null, '', hashFuer(reiter, teil));
  }

  return (
    <Shell zurueck breitAmPc>
      <div className="space-y-5">
        <header>
          <p className="lbl mb-0.5">Planung &amp; Daten</p>
          <h1 className="font-display text-2xl font-semibold">Verwaltung</h1>
        </header>
        {/* Eine waagrecht wischbare Reihe; scrollt nur in sich, nie die Seite */}
        <Wisch className="-mx-1" innen="px-1">
          <div className="inline-flex items-center gap-2" role="tablist" aria-label="Bereiche der Verwaltung">
            <div className="inline-flex schiene schiene-wisch">
              {tabs.filter((t) => !t.zusatz).map((t) => (
                <button key={t.id} ref={tab === t.id ? aktiv : undefined} type="button" role="tab" aria-selected={tab === t.id}
                  onClick={() => wechseln(t.id)} className={'text-sm ' + (tab === t.id ? 'schiene-an' : '')}>
                  {t.text}
                </button>
              ))}
            </div>
            {/* Demo-Firma: «Demo» abgesetzt — gehört nicht zu den Stammdaten */}
            {tabs.filter((t) => t.zusatz).map((t) => (
              <button key={t.id} ref={tab === t.id ? aktiv : undefined} type="button" role="tab" aria-selected={tab === t.id}
                onClick={() => wechseln(t.id)}
                className={'tippflaeche inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-medium transition '
                  + (tab === t.id ? 'border-line-strong bg-white text-ink shadow-[0_1px_2px_rgb(20_20_19/0.06)]' : 'border-dashed border-line-strong text-ink3 hover:text-ink')}>
                <span className="h-1.5 w-1.5 rounded-full bg-amber" aria-hidden="true" />{t.text}
              </button>
            ))}
          </div>
        </Wisch>
        {tab === 'mitarbeiter' && <Mitarbeiter />}
        {tab === 'teams' && <Teams />}
        {tab === 'abwesenheiten' && <Abwesenheiten />}
        {tab === 'baustellen' && (
          <div className="space-y-4">
            {/* Kunden gehören zur Baustelle — eigener Reiter war zu viel (T-70) */}
            <Segment<BaustellenTeil> label="Baustellen oder Kunden" klein wert={ziel.teil}
              optionen={[{ wert: 'baustellen', text: 'Baustellen' }, { wert: 'kunden', text: 'Kunden' }]}
              aendern={(t) => wechseln('baustellen', t)} />
            {ziel.teil === 'kunden' ? <Kunden /> : <Baustellen />}
          </div>
        )}
        {tab === 'einstellungen' && <Einstellungen anker={ziel.anker} />}
        {/* Am PC (T-30) nicht über die ganze Breite: ein Formular, keine Liste */}
        {tab === 'demo' && demo && (
          <div className="space-y-6 lg:max-w-3xl">
            <Demo />
            <DemoEinstellungen />
          </div>
        )}
      </div>
    </Shell>
  );
}
