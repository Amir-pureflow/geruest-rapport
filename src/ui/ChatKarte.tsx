import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessagesSquare } from 'lucide-react';
import { listenZeit, uebersichtLaden, ungelesenSumme, useChatLive, vorschauText, type ChatZeile } from '../lib/chat';
import { vorratLesen } from '../lib/vorrat';

/**
 * Baustellen-Chat auf der Startseite des Teams (T-19, nur mit `funk_chat`): die Baustellen mit Ungelesenem zuerst,
 * höchstens drei Zeilen, dahinter «Alle Baustellen». Ohne Netz der letzte Stand.
 */
export function ChatKarte({ team }: { team: string }) {
  const [liste, setListe] = useState<ChatZeile[]>(() => vorratLesen<ChatZeile[]>(`chatliste:${team}`) ?? []);
  const laden = useCallback(async () => { setListe((await uebersichtLaden(team)).liste); }, [team]);
  useEffect(() => { void laden(); }, [laden]);
  useChatLive(null, laden);

  const ungelesen = ungelesenSumme(liste);
  const oben = [...liste].sort((a, b) => (b.ungelesen > 0 ? 1 : 0) - (a.ungelesen > 0 ? 1 : 0)).slice(0, 3);
  const jetzt = new Date();
  return (
    <section className="card space-y-2 p-0" aria-label="Baustellen-Chat">
      <Link to="/chat" className="flex items-center justify-between gap-3 px-5 pt-4">
        <span className="flex items-center gap-2 text-[17px] font-semibold text-ink">
          <MessagesSquare size={18} className="text-ink3" aria-hidden="true" /> Baustellen-Chat
        </span>
        {ungelesen > 0
          ? <span className="rounded-full bg-accent px-2 py-0.5 text-[11.5px] font-semibold text-white">{ungelesen > 99 ? '99+' : ungelesen} neu</span>
          : <span className="text-ink3" aria-hidden="true">›</span>}
      </Link>
      {oben.length === 0 ? (
        <p className="px-5 pb-4 text-sm text-ink3">Nachrichten und Pläne vom Büro — je Baustelle.</p>
      ) : (
        <ul className="divide-y divide-line border-t border-line">
          {oben.map((z) => (
            <li key={z.baustelle_id}>
              <Link to={`/chat/${z.baustelle_id}`} className="flex items-center gap-3 px-5 py-2.5 transition-colors hover:bg-surface-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14.5px] font-medium" data-bleibt-deutsch><span className="knr mr-1.5">{z.konto_nr}</span>{z.bezeichnung ?? 'Baustelle'}</span>
                  <span className="block truncate text-[12.5px] text-ink3">
                    {z.letzte_am
                      ? (z.letzte_zurueck ? 'Nachricht zurückgezogen' : <><span>{z.letzte_von}: </span><span data-bleibt-deutsch>{vorschauText(z.letzte_art, z.letzte_art === 'foto' ? null : z.letzte_text, z.letzte_text)}</span></>)
                      : z.unterlagen > 0 ? `${z.unterlagen} Unterlage${z.unterlagen === 1 ? '' : 'n'}` : 'Noch keine Nachricht'}
                  </span>
                </span>
                {z.ungelesen > 0
                  ? <span className="grid h-[20px] min-w-[20px] place-items-center rounded-full bg-accent px-1.5 text-[11px] font-semibold text-white">{z.ungelesen > 99 ? '99+' : z.ungelesen}</span>
                  : z.letzte_am && <span className="shrink-0 text-[11.5px] text-ink3">{listenZeit(z.letzte_am, jetzt)}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {liste.length > 3 && <Link to="/chat" className="block px-5 pb-3.5 pt-1 text-xs font-semibold text-steel">Alle {liste.length} Baustellen ›</Link>}
      {liste.length > 0 && liste.length <= 3 && <div className="pb-1.5" />}
    </section>
  );
}
