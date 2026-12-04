-- 0065 · Serien in der Planung (T-18, 04.12.2026) — Zusatzfunktion `funk_serien` (0061)
--
-- «Jeden Freitag Gerüstkontrolle bis Ende Februar»: wöchentlich an gewählten Wochentagen, alle 1 oder 2 Wochen, bis zu
-- einem Enddatum (Pflicht, höchstens 12 Monate). Gespeichert werden ECHTE Einzeleinsätze — je Tag eine Zeile in
-- `jahresplan` (von = bis) —, damit Wochenübersicht, Tagesmeldung, Karte, Wetter, Posteingang und Benachrichtigungen
-- nichts Neues lernen müssen. Verbunden sind sie über `jahresplan.serie_id` → `plan_serie` (die Regel).
--
--   * Anlegen, «dieser und alle folgenden» ändern und löschen laufen über Funktionen, je in EINER Transaktion
--     (`serie_anlegen`, `serie_aendern`, `serie_loeschen`). «Nur dieser» geht wie bisher über die Tabelle.
--   * Schreiben nur das Büro (Bauführer, Sekretariat, Firmen-Zugang) der eigenen Firma — wie die Planung (0041).
--   * Schalter aus → die Datenbank legt keine Serie an und hängt keinen Einsatz an eine Serie (auch nicht PureFlow per
--     SQL, ausser es schaltet vorher ein). Bestehende Serien bleiben bedienbar (ändern, löschen).
--   * Vergangene Serien-Einsätze werden nie verändert: die Funktionen fassen nur Tage ab heute an, ein Auslöser sperrt
--     ändern/löschen vergangener Serien-Tage für die App. Ausnahme wie 0060/0061: die Demo-Firma (`ist_demo`), dort
--     leeren «Demo laden»/«Alles leeren» alles und legen die Beispiel-Serie auch rückwirkend an.
--   * Team oder Baustelle löschen (nur ohne Belege) läuft über `team_loeschen`/`baustelle_loeschen`: alles oder nichts,
--     vergangene Serien-Tage inklusive.
--   * Der Lagerist (0064) liest keine Serien — wie die übrige Planung.
--   * `plan_verlauf` (0038) bekommt `anlass`: was eine Serien-Funktion schreibt, trägt {art, serie_id, umfang, ab} —
--     so lässt sich im Verlauf eine Serie als ein Vorgang lesen statt als 40 einzelne Änderungen.
--
-- Wiederholbar.

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 1. Die Regel
-- ────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists plan_serie (
  id            uuid primary key default gen_random_uuid(),
  firma_id      uuid not null default aktuelle_firma() references firma(id) on delete cascade,
  wochentage    smallint[] not null,
  intervall     smallint not null default 1,
  von           date not null,
  bis           date not null,
  angelegt_am   timestamptz not null default now(),
  angelegt_von  uuid default auth.uid()
);

alter table plan_serie drop constraint if exists plan_serie_wochentage_check;
alter table plan_serie add constraint plan_serie_wochentage_check
  check (cardinality(wochentage) between 1 and 7 and wochentage <@ array[1,2,3,4,5,6,7]::smallint[]);
alter table plan_serie drop constraint if exists plan_serie_intervall_check;
alter table plan_serie add constraint plan_serie_intervall_check check (intervall in (1, 2));
alter table plan_serie drop constraint if exists plan_serie_zeitraum_check;
alter table plan_serie add constraint plan_serie_zeitraum_check
  check (bis >= von and bis <= (von + interval '12 months')::date);

create index if not exists plan_serie_firma_idx on plan_serie (firma_id);

comment on table plan_serie is 'Serien in der Planung (0065): Regel einer Serie. Die Einsätze selbst sind gewöhnliche Zeilen in jahresplan mit serie_id.';

alter table jahresplan add column if not exists serie_id uuid references plan_serie(id) on delete set null;
create index if not exists jahresplan_serie_idx on jahresplan (serie_id, von) where serie_id is not null;
comment on column jahresplan.serie_id is 'Teil einer Serie (0065, funk_serien) — sonst ein gewöhnlicher Einsatz.';

-- Rechte: lesen die eigene Firma — ausser dem Lageristen (0064 sperrt ihm die Planung, `jahresplan_nicht_lager`; die
-- Bedingung läuft auch ohne 0064, dort gibt es die Rolle 'lager' einfach nicht). Geschrieben wird nur über die
-- Funktionen unten. Löschen nur beim Zurücksetzen der Demo-Firma (wie freigabe_log in 0041).
alter table plan_serie enable row level security;
drop policy if exists plan_serie_lesen on plan_serie;
create policy plan_serie_lesen on plan_serie for select to authenticated
  using (firma_id = aktuelle_firma() and aktuelle_rolle() is distinct from 'lager');
drop policy if exists plan_serie_demo_loeschen on plan_serie;
create policy plan_serie_demo_loeschen on plan_serie for delete to authenticated
  using (firma_id = aktuelle_firma() and ist_buero() and ist_demo_firma());
revoke all on plan_serie from anon;
revoke insert, update, delete on plan_serie from authenticated;
grant select, delete on plan_serie to authenticated;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Schalter: ohne funk_serien keine Serie (für alle, nicht nur die App)
-- ────────────────────────────────────────────────────────────────────────────────────────────
create or replace function serie_schalter_pruefen()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  f uuid;
begin
  if tg_table_name = 'plan_serie' then
    f := new.firma_id;
  else
    if new.serie_id is null or (tg_op = 'UPDATE' and new.serie_id is not distinct from old.serie_id) then
      return new;
    end if;
    f := new.firma_id;
  end if;
  if not coalesce((select funk_serien from firma where id = f), false) then
    raise exception 'Serien sind für diese Firma nicht eingeschaltet.' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function serie_schalter_pruefen() from public, anon, authenticated;

drop trigger if exists plan_serie_schalter on plan_serie;
create trigger plan_serie_schalter before insert or update on plan_serie
  for each row execute function serie_schalter_pruefen();
drop trigger if exists jahresplan_serie_schalter on jahresplan;
create trigger jahresplan_serie_schalter before insert or update on jahresplan
  for each row execute function serie_schalter_pruefen();

-- Verweise nur innerhalb der Firma (0041): dazu die Serie
drop trigger if exists jahresplan_firma_bezuege on jahresplan;
create trigger jahresplan_firma_bezuege before insert or update on jahresplan
  for each row execute function firma_bezuege_pruefen('team_id:team', 'baustelle_id:baustelle', 'serie_id:plan_serie');

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 3. Vergangene Serien-Tage bleiben, wie sie waren
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- Gilt für die App (authenticated/anon). Die Funktionen unten fassen ohnehin nur Tage ab heute an. Demo-Firma ausgenommen.
-- Team oder Baustelle ganz löschen (nur ohne Belege) nimmt auch vergangene Serien-Tage mit — das geht nur über
-- `team_loeschen`/`baustelle_loeschen` (Abschnitt 8), nie direkt über die Tabelle.
-- Ohne «security definer»: sonst wäre current_user der Besitzer und die Prüfung auf die App griffe nie.
create or replace function serie_vergangen_schutz()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon')
     and old.serie_id is not null
     and old.von < heute_ch()
     and not coalesce((select ist_demo from firma where id = old.firma_id), false) then
    raise exception 'Vergangene Einsätze einer Serie bleiben, wie sie waren.' using errcode = '42501';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
revoke all on function serie_vergangen_schutz() from public, anon, authenticated;

drop trigger if exists jahresplan_serie_vergangen on jahresplan;
create trigger jahresplan_serie_vergangen before update or delete on jahresplan
  for each row execute function serie_vergangen_schutz();

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 4. Verlauf (0038) mit Anlass
-- ────────────────────────────────────────────────────────────────────────────────────────────
alter table plan_verlauf add column if not exists anlass jsonb;
comment on column plan_verlauf.anlass is 'Vorgang, zu dem die Änderung gehört (0065), z. B. {"art":"serie_aendern","serie_id":…,"umfang":"folgende","ab":"2026-12-18"}; sonst leer.';

-- Fassung aus 0038, dazu `anlass` aus der Transaktion (set_config('rapporto.plan_anlass', …, true))
create or replace function plan_verlauf_schreiben()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  a jsonb := nullif(current_setting('rapporto.plan_anlass', true), '')::jsonb;
begin
  if tg_op = 'INSERT' then
    insert into plan_verlauf (firma_id, tabelle, datensatz_id, aktion, nachher, anlass)
    values (new.firma_id, tg_table_name, new.id, 'neu', to_jsonb(new), a);
    return new;
  elsif tg_op = 'UPDATE' then
    if to_jsonb(new) is distinct from to_jsonb(old) then
      insert into plan_verlauf (firma_id, tabelle, datensatz_id, aktion, vorher, nachher, anlass)
      values (new.firma_id, tg_table_name, new.id, 'geaendert', to_jsonb(old), to_jsonb(new), a);
    end if;
    return new;
  else
    insert into plan_verlauf (firma_id, tabelle, datensatz_id, aktion, vorher, anlass)
    values (old.firma_id, tg_table_name, old.id, 'geloescht', to_jsonb(old), a);
    return old;
  end if;
end;
$$;
revoke all on function plan_verlauf_schreiben() from public, anon, authenticated;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 5. Die Tage einer Regel — dieselbe Rechnung wie `serienTage` in src/lib/serie.ts
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- «Alle 2 Wochen» zählt ab der Woche (Montag) des ersten Tages. Mit Ganzzahlen statt Zeitstempeln: keine Sommerzeit.
create or replace function serie_tage(p_wochentage smallint[], p_intervall smallint, p_von date, p_bis date)
returns setof date
language sql
immutable
set search_path = public
as $$
  select p_von + i
    from generate_series(0, greatest(p_bis - p_von, -1)) i
   where extract(isodow from p_von + i)::smallint = any(p_wochentage)
     and (((p_von + i) - (p_von - (extract(isodow from p_von)::int - 1))) / 7) % greatest(p_intervall, 1) = 0
   order by 1;
$$;
grant execute on function serie_tage(smallint[], smallint, date, date) to authenticated, service_role;

-- Texte fürs Protokoll (planaenderung) — wie die App sie schreibt
create or replace function serie_feldtext(p_feld text, p_wert text)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select case
    when p_wert is null or p_wert = '' then '—'
    when p_feld = 'team' then coalesce((select bezeichnung from team where id = p_wert::uuid), '')
    when p_feld = 'baustelle' then coalesce((select trim(konto_nr || ' ' || coalesce(bezeichnung, '')) from baustelle where id = p_wert::uuid), '')
    when p_feld = 'beginn_min' then lpad((p_wert::int / 60)::text, 2, '0') || ':' || lpad((p_wert::int % 60)::text, 2, '0')
    when p_feld = 'treffpunkt' then case p_wert when 'werkhof' then 'Werkhof' when 'baustelle' then 'Baustelle' else p_wert end
    else p_wert
  end;
$$;
revoke all on function serie_feldtext(text, text) from public, anon, authenticated;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 6. Anlegen
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- p_ohne: Tage, die das Büro in der Vorschau bewusst ausgelassen hat (Feiertag, Team schon woanders).
create or replace function serie_anlegen(
  p_team uuid, p_baustelle uuid, p_wochentage smallint[], p_intervall smallint, p_von date, p_bis date,
  p_ohne date[] default '{}', p_beginn_min smallint default null, p_treffpunkt text default null, p_hinweis text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  f    uuid := aktuelle_firma();
  demo boolean;
  an   boolean;
  s    uuid;
  n    integer;
begin
  if f is null or not ist_buero() then
    raise exception 'Serien plant nur das Büro.' using errcode = '42501';
  end if;
  select ist_demo, funk_serien into demo, an from firma where id = f;
  if not coalesce(an, false) then
    raise exception 'Serien sind für diese Firma nicht eingeschaltet.' using errcode = '42501';
  end if;
  if p_von is null or p_bis is null then
    raise exception 'Bis wann? Das Enddatum fehlt.' using errcode = '22023';
  end if;
  if p_von < heute_ch() and not demo then
    raise exception 'Eine Serie beginnt frühestens heute.' using errcode = '22023';
  end if;
  if not exists (select 1 from team where id = p_team and firma_id = f)
     or not exists (select 1 from baustelle where id = p_baustelle and firma_id = f) then
    raise exception 'Team oder Baustelle gehört nicht zur Firma.' using errcode = '42501';
  end if;

  insert into plan_serie (firma_id, wochentage, intervall, von, bis)
  values (f, (select array_agg(distinct w order by w) from unnest(p_wochentage) w), coalesce(p_intervall, 1::smallint), p_von, p_bis)
  returning id into s;

  perform set_config('rapporto.plan_anlass', jsonb_build_object('art', 'serie_anlegen', 'serie_id', s)::text, true);
  insert into jahresplan (team_id, baustelle_id, von, bis, firma_id, serie_id, beginn_min, treffpunkt, hinweis)
  select p_team, p_baustelle, t, t, f, s, p_beginn_min, p_treffpunkt, nullif(trim(p_hinweis), '')
    from serie_tage(p_wochentage, coalesce(p_intervall, 1::smallint), p_von, p_bis) t
   where not (t = any(coalesce(p_ohne, '{}')));
  get diagnostics n = row_count;
  perform set_config('rapporto.plan_anlass', '', true);

  if n = 0 then
    raise exception 'Die Serie ergibt keinen einzigen Einsatz.' using errcode = '22023';
  end if;
  return jsonb_build_object('serie_id', s, 'anzahl', n);
end;
$$;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 7. Ändern und löschen: «dieser» oder «dieser und alle folgenden»
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- p_stand_team / p_stand_baustelle: so zeigt der Dialog den Einsatz. Steht er nicht mehr so da (jemand anderes hat
-- inzwischen geändert), passiert nichts — Fehlercode RPS01, die App lädt neu (Überschreibschutz wie 0049).
create or replace function serie_zeilen(p_id uuid, p_umfang text, p_stand_team uuid, p_stand_baustelle uuid)
returns setof jahresplan
language plpgsql
security definer
set search_path = public
as $$
declare
  f uuid := aktuelle_firma();
  z jahresplan;
begin
  if f is null or not ist_buero() then
    raise exception 'Die Planung ändert nur das Büro.' using errcode = '42501';
  end if;
  if p_umfang not in ('dieser', 'folgende') then
    raise exception 'Umfang «dieser» oder «folgende».' using errcode = '22023';
  end if;
  select * into z from jahresplan where id = p_id and firma_id = f for update;
  if not found or z.serie_id is null then
    raise exception 'Diesen Serien-Einsatz gibt es nicht mehr.' using errcode = 'RPS01';
  end if;
  if z.team_id is distinct from p_stand_team or z.baustelle_id is distinct from p_stand_baustelle then
    raise exception 'Diesen Einsatz hat inzwischen jemand anderes geändert.' using errcode = 'RPS01';
  end if;
  if z.von < heute_ch() then
    raise exception 'Vergangene Einsätze einer Serie bleiben, wie sie waren.' using errcode = '42501';
  end if;
  return query
    select j.* from jahresplan j
     where j.firma_id = f
       and (j.id = z.id or (p_umfang = 'folgende' and j.serie_id = z.serie_id and j.von >= z.von and j.von >= heute_ch()))
     order by j.von
       for update;
end;
$$;
revoke all on function serie_zeilen(uuid, text, uuid, uuid) from public, anon, authenticated;

create or replace function serie_aendern(
  p_id uuid, p_umfang text, p_stand_team uuid, p_stand_baustelle uuid,
  p_team uuid, p_baustelle uuid, p_beginn_min smallint default null, p_treffpunkt text default null,
  p_hinweis text default null, p_grund text default null
)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  z      jahresplan;
  n      integer := 0;
  erste  date;
  hw     text := nullif(trim(p_hinweis), '');
  grund  text;
  feld   text;
  alt    text;
  neu    text;
begin
  for z in select * from serie_zeilen(p_id, p_umfang, p_stand_team, p_stand_baustelle) loop
    if erste is null then
      erste := z.von;
      grund := coalesce(nullif(trim(p_grund), ''), case when p_umfang = 'folgende'
        then 'Serie: ab ' || to_char(erste, 'DD.MM.') || ' alle folgenden' else null end);
      perform set_config('rapporto.plan_anlass', jsonb_build_object('art', 'serie_aendern', 'serie_id', z.serie_id,
        'umfang', p_umfang, 'ab', erste)::text, true);
    end if;
    update jahresplan
       set team_id = p_team, baustelle_id = p_baustelle, beginn_min = p_beginn_min, treffpunkt = p_treffpunkt, hinweis = hw
     where id = z.id;
    -- Terminhistorie wie in der App: je geändertes Feld eine Zeile
    foreach feld in array array['team', 'baustelle', 'beginn_min', 'treffpunkt', 'hinweis'] loop
      alt := case feld when 'team' then z.team_id::text when 'baustelle' then z.baustelle_id::text
        when 'beginn_min' then z.beginn_min::text when 'treffpunkt' then z.treffpunkt else z.hinweis end;
      neu := case feld when 'team' then p_team::text when 'baustelle' then p_baustelle::text
        when 'beginn_min' then p_beginn_min::text when 'treffpunkt' then p_treffpunkt else hw end;
      if alt is distinct from neu then
        insert into planaenderung (jahresplan_id, feld, alt, neu, geaendert_von, grund)
        values (z.id, feld, serie_feldtext(feld, alt), serie_feldtext(feld, neu), auth.uid(), grund);
      end if;
    end loop;
    n := n + 1;
  end loop;
  perform set_config('rapporto.plan_anlass', '', true);
  return n;
end;
$$;

create or replace function serie_loeschen(p_id uuid, p_umfang text, p_stand_team uuid, p_stand_baustelle uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  ids   uuid[];
  s     uuid;
  erste date;
  n     integer;
begin
  select array_agg(id order by von), min(serie_id::text)::uuid, min(von) into ids, s, erste
    from serie_zeilen(p_id, p_umfang, p_stand_team, p_stand_baustelle);
  perform set_config('rapporto.plan_anlass', jsonb_build_object('art', 'serie_loeschen', 'serie_id', s,
    'umfang', p_umfang, 'ab', erste)::text, true);
  delete from planaenderung where jahresplan_id = any(ids);
  delete from jahresplan where id = any(ids);
  get diagnostics n = row_count;
  perform set_config('rapporto.plan_anlass', '', true);
  return n;
end;
$$;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 8. Team oder Baustelle löschen — samt allen Einsätzen, in EINER Transaktion
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- Löschen geht nur ohne Belege (Verwaltung prüft vorher; hängt inzwischen doch eine Meldung daran, hält der
-- Fremdschlüssel das Löschen auf — 23503 — und ALLES bleibt stehen, auch Einsätze und Terminhistorie).
-- Vorher löschte die App Einsätze, Historie, Mitglieder und Team in einzelnen Anfragen: an einem vergangenen
-- Serien-Tag sperrte `serie_vergangen_schutz` (42501), das Team blieb stehen, die Terminhistorie war schon weg.
-- Als Funktion (security definer) greift der Schutz für die App hier nicht — gewollt: wer das Team löscht, löscht
-- seine ganze Planung. Nur das Büro der eigenen Firma. Rückgabe: 1 = gelöscht, 0 = gibt es nicht (mehr).
create or replace function team_loeschen(p_team uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  f uuid := aktuelle_firma();
  n integer;
begin
  if f is null or not ist_buero() then
    raise exception 'Teams verwaltet das Büro.' using errcode = '42501';
  end if;
  if not exists (select 1 from team where id = p_team and firma_id = f) then
    return 0;
  end if;
  perform set_config('rapporto.plan_anlass', jsonb_build_object('art', 'team_loeschen', 'team_id', p_team)::text, true);
  delete from planaenderung where jahresplan_id in (select id from jahresplan where team_id = p_team and firma_id = f);
  delete from jahresplan where team_id = p_team and firma_id = f;
  delete from team_mitglied where team_id = p_team;
  delete from team where id = p_team and firma_id = f;
  get diagnostics n = row_count;
  perform set_config('rapporto.plan_anlass', '', true);
  return n;
end;
$$;

create or replace function baustelle_loeschen(p_baustelle uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  f uuid := aktuelle_firma();
  n integer;
begin
  if f is null or not ist_buero() then
    raise exception 'Baustellen verwaltet das Büro.' using errcode = '42501';
  end if;
  if not exists (select 1 from baustelle where id = p_baustelle and firma_id = f) then
    return 0;
  end if;
  perform set_config('rapporto.plan_anlass', jsonb_build_object('art', 'baustelle_loeschen', 'baustelle_id', p_baustelle)::text, true);
  delete from planaenderung where jahresplan_id in (select id from jahresplan where baustelle_id = p_baustelle and firma_id = f);
  delete from jahresplan where baustelle_id = p_baustelle and firma_id = f;
  delete from baustelle where id = p_baustelle and firma_id = f;
  get diagnostics n = row_count;
  perform set_config('rapporto.plan_anlass', '', true);
  return n;
end;
$$;

revoke all on function team_loeschen(uuid) from public, anon;
revoke all on function baustelle_loeschen(uuid) from public, anon;
grant execute on function team_loeschen(uuid) to authenticated;
grant execute on function baustelle_loeschen(uuid) to authenticated;

revoke all on function serie_anlegen(uuid, uuid, smallint[], smallint, date, date, date[], smallint, text, text) from public, anon;
revoke all on function serie_aendern(uuid, text, uuid, uuid, uuid, uuid, smallint, text, text, text) from public, anon;
revoke all on function serie_loeschen(uuid, text, uuid, uuid) from public, anon;
grant execute on function serie_anlegen(uuid, uuid, smallint[], smallint, date, date, date[], smallint, text, text) to authenticated;
grant execute on function serie_aendern(uuid, text, uuid, uuid, uuid, uuid, smallint, text, text, text) to authenticated;
grant execute on function serie_loeschen(uuid, text, uuid, uuid) to authenticated;

notify pgrst, 'reload schema';
