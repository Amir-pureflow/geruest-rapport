-- 0073 · Chat: zurückgezogene Nachricht ganz weg (T-50, 06.12.2026)
--
-- Amir zieht im Baustellen-Chat ein Foto zurück — bisher blieb es grau im Verlauf stehen («· zurückgezogen») und die
-- Liste zeigte «Nachricht zurückgezogen». Amir: «wenn man zurückzieht soll es weg sein». Die App lässt zurückgezogene
-- Nachrichten im Verlauf weg (src/lib/chat.ts `sichtbar`); diese Migration zieht die Datenbank nach:
--
--   chat_uebersicht      Vorschau = letzte NICHT zurückgezogene Nachricht (Zeit, Art, Text, Absender). `letzte_zurueck`
--                        bleibt als Spalte (gleiche Rückgabe wie 0066, darum `create or replace` ohne drop, Rechte
--                        bleiben), ist aber immer false. «nachrichten» zählt nur sichtbare; eine Baustelle, deren
--                        Gespräch nur aus Zurückgezogenem besteht, zählt als «noch kein Gespräch». «ungelesen» liess
--                        Zurückgezogenes schon in 0066 weg (unverändert).
--   chat_zurueckziehen   wie 0066, dazu: das offene Posteingang-Bündel («3 neue Nachrichten · …») zählt die
--                        zurückgezogene nicht mehr; zeigte es sie als letzte Zeile, rückt die vorherige sichtbare nach;
--                        bleibt keine, verschwindet der Eintrag. Eine schon verschickte Benachrichtigung (Push) lässt
--                        sich nicht zurückholen.
--
-- Nichts wird gelöscht (Regel #8): die Zeile in chat_nachricht und die Datei im Speicher bleiben als Beleg.
-- Wiederholbar (create or replace). Signaturen, Rückgaben und Rechte wie 0066.

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 1. Liste der Chats: Vorschau ohne Zurückgezogenes
-- ────────────────────────────────────────────────────────────────────────────────────────────
create or replace function chat_uebersicht(p_team uuid default null)
returns table (
  baustelle_id uuid, konto_nr text, bezeichnung text, adresse text,
  letzte_am timestamptz, letzte_art text, letzte_text text, letzte_von text, letzte_seite text, letzte_zurueck boolean,
  ungelesen integer, nachrichten integer, unterlagen integer, eingeplant boolean)
language plpgsql
stable
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  f uuid := aktuelle_firma();
  v_leser text := coalesce(p_team::text, 'buero');
  h date := heute_ch();
begin
  if f is null or aktuelle_rolle() is null or aktuelle_rolle() not in ('buero', 'chef') then return; end if;
  if p_team is null and not ist_buero() then return; end if;
  if p_team is not null and not exists (
       select 1 from team t where t.id = p_team and t.firma_id = f
          and (ist_buero() or (aktuelle_rolle() = 'chef' and t.chefmonteur_id = eigene_person()))) then
    return;
  end if;
  return query
  with kandidaten as (
    select b.id from baustelle b
     where b.firma_id = f and (
       case when p_team is null then
              exists (select 1 from chat_nachricht n where n.baustelle_id = b.id and n.zurueckgezogen_am is null)
           or exists (select 1 from baustelle_unterlage u where u.baustelle_id = b.id)
           or exists (select 1 from jahresplan j where j.baustelle_id = b.id and j.von <= h + 14 and j.bis >= h - 14)
       else chat_team_auf_baustelle(p_team, b.id) and (
              exists (select 1 from jahresplan j where j.baustelle_id = b.id and j.team_id = p_team and j.von <= h + 30 and j.bis >= h - 30)
           or exists (select 1 from tagesmeldung m where m.baustelle_id = b.id and m.team_id = p_team and m.datum >= h - 30)
           or exists (select 1 from chat_nachricht n where n.baustelle_id = b.id and n.zurueckgezogen_am is null))
       end)
  )
  select b.id, b.konto_nr, b.bezeichnung, nullif(concat_ws(', ', b.strasse, nullif(concat_ws(' ', b.plz, b.ort), '')), ''),
         l.erstellt_am, l.art, l.text_kurz, l.von, l.seite, false,
         coalesce((select count(*)::int from chat_nachricht n
                    where n.baustelle_id = b.id and n.zurueckgezogen_am is null
                      and n.absender_konto is distinct from auth.uid()
                      and (case when p_team is null then n.seite = 'team' else (n.seite = 'buero' or n.team_id is distinct from p_team) end)
                      and n.erstellt_am > coalesce((select g.gelesen_bis from chat_gelesen g
                                                     where g.konto = auth.uid() and g.baustelle_id = b.id and g.leser = v_leser), '-infinity'::timestamptz)), 0),
         coalesce((select count(*)::int from chat_nachricht n where n.baustelle_id = b.id and n.zurueckgezogen_am is null), 0),
         coalesce((select count(*)::int from baustelle_unterlage u where u.baustelle_id = b.id and (p_team is null or u.ausgeblendet_am is null)), 0),
         exists (select 1 from jahresplan j where j.baustelle_id = b.id and (p_team is null or j.team_id = p_team) and j.von <= h and j.bis >= h)
    from kandidaten k
    join baustelle b on b.id = k.id
    left join lateral (
      select n.erstellt_am, n.art, n.seite,
             case when n.art = 'text' then left(n.text, 140) else n.datei_name end as text_kurz,
             coalesce(case when n.seite = 'team' then n.team_name end, n.absender_name, 'Büro') as von
        from chat_nachricht n
       where n.baustelle_id = b.id and n.zurueckgezogen_am is null
       order by n.erstellt_am desc limit 1) l on true
   order by l.erstellt_am desc nulls last, b.konto_nr
   limit 200;
end;
$$;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Posteingang: das offene Bündel zählt die zurückgezogene Nachricht nicht mehr
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- Ein Bündel (chat_posteingang_buendel, 0066) gehört zu Baustelle und Empfänger und wurde vor oder mit der Nachricht
-- angelegt (erstellt_am ≤ Nachricht). Gezählt hat es die Nachricht, wenn sie für den Empfänger war: Büro ← Team,
-- Team ← Büro oder anderes Team (wie chat_nach_neu). Nur intern (aus chat_zurueckziehen), für niemanden aufrufbar.
create or replace function chat_posteingang_zurueck(p_nachricht uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  n chat_nachricht;
  e posteingang;
  l chat_nachricht;
  rest integer;
begin
  select * into n from chat_nachricht where id = p_nachricht;
  if n.id is null then return; end if;
  for e in
    select * from posteingang p
     where p.firma_id = n.firma_id and p.art = 'chat' and p.bezug_id = n.baustelle_id
       and p.buendel is not null and p.erstellt_am <= n.erstellt_am
       and ((p.an = 'buero' and n.seite = 'team') or (p.an = 'team' and p.team_id is distinct from n.team_id))
     for update
  loop
    rest := coalesce((e.inhalt ->> 'anzahl')::int, 1) - 1;
    -- die letzte sichtbare Nachricht dieses Bündels für diesen Empfänger
    select * into l from chat_nachricht m
     where m.baustelle_id = n.baustelle_id and m.zurueckgezogen_am is null and m.erstellt_am >= e.erstellt_am
       and (case when e.an = 'buero' then m.seite = 'team' else m.team_id is distinct from e.team_id end)
     order by m.erstellt_am desc limit 1;
    if rest <= 0 or l.id is null then
      delete from posteingang where id = e.id;
    else
      update posteingang
         set inhalt = (inhalt - 'von' - 'person' - 'text' - 'nachricht_art' - 'letzte_am')
                      || jsonb_strip_nulls(jsonb_build_object(
                           'von', coalesce(case when l.seite = 'team' then l.team_name end, l.absender_name, 'Büro'),
                           'person', case when l.seite = 'team' then l.absender_name end,
                           'text', case l.art when 'text' then left(l.text, 140) when 'foto' then 'Foto' else 'Datei: ' || l.datei_name end,
                           'nachricht_art', l.art, 'letzte_am', l.erstellt_am))
                      || jsonb_build_object('anzahl', rest)
       where id = e.id;
    end if;
  end loop;
end;
$$;
revoke all on function chat_posteingang_zurueck(uuid) from public, anon, authenticated;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 3. Zurückziehen (wie 0066) + Posteingang nachführen
-- ────────────────────────────────────────────────────────────────────────────────────────────
create or replace function chat_zurueckziehen(p_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  n chat_nachricht;
begin
  select * into n from chat_nachricht where id = p_id and firma_id = aktuelle_firma() for update;
  if n.id is null or not chat_darf(n.baustelle_id) then
    raise exception 'Nachricht nicht gefunden' using errcode = 'P0002';
  end if;
  if n.absender_konto is distinct from auth.uid() then
    raise exception 'Nur wer geschrieben hat, kann zurückziehen.' using errcode = '42501';
  end if;
  if n.zurueckgezogen_am is not null then return n.zurueckgezogen_am; end if;
  if n.erstellt_am < now() - interval '5 minutes' then
    raise exception 'Zurückziehen geht nur in den ersten 5 Minuten.' using errcode = 'RPC11';
  end if;
  update chat_nachricht set zurueckgezogen_am = now() where id = p_id;
  -- Posteingang darf das Zurückziehen nie verhindern (wie chat_nach_neu)
  begin
    perform chat_posteingang_zurueck(p_id);
  exception when others then
    raise warning 'Posteingang (chat zurück): %', sqlerrm;
  end;
  return now();
end;
$$;

-- Rechte wie 0066 (create or replace lässt sie stehen; hier nochmals festgehalten)
revoke all on function chat_zurueckziehen(uuid) from public, anon;
revoke all on function chat_uebersicht(uuid) from public, anon;
grant execute on function chat_zurueckziehen(uuid) to authenticated;
grant execute on function chat_uebersicht(uuid) to authenticated;

notify pgrst, 'reload schema';
