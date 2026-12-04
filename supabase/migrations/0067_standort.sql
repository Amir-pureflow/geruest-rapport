-- 0067 · Live-Standort der Teams während der Arbeitszeit (T-20, 03.12.2026, Entscheid Amir:
--        «nein bitte live standort während arbeitszeit bauen!»)
--
-- Bis hier galt «Laufende Standortverfolgung — nicht bauen». Ausnahme jetzt, mit engen Grenzen (revDSG):
--   * nur mit dem Schalter `firma.funk_standort` (0061, Standard aus, bei echten Firmen setzt ihn nur PureFlow);
--   * nur das Teamgerät sendet: Chefmonteur-Zugang des Teams oder Firmen-Zugang in der Ansicht Chefmonteur — nie das
--     persönliche Handy eines Monteurs, nie ein Bauführer/Sekretariat;
--   * nur an Arbeitstagen (Kanton Bern, `arbeitstag_bern`) von Arbeitsbeginn (`arbeitsbeginn_min`, 0047) bis Feierabend
--     (`feierabend_min`, neu hier, Standard 18:00) — die Datenbank prüft das selbst, nicht nur die App;
--   * kein Verlauf: je Team genau EIN Punkt (der letzte), auf ~50 m gerundet. Älter als 15 Minuten = veraltet, nicht
--     mehr lesbar und wird gelöscht; nach Feierabend und über Nacht ist die Tabelle leer (pg_cron alle 5 Minuten, dazu
--     bei jedem Senden). Schalter aus → alle Punkte der Firma sofort weg;
--   * lesen nur das Büro der eigenen Firma (Rolle 'buero' = Firmen-Zugang, Bauführer, Sekretariat). Chefmonteur, Monteur
--     und jede andere oder unbekannte Rolle (z. B. Lagerist aus 0064) sehen nichts;
--   * schreiben nur über die Funktionen unten — direkt in die Tabelle schreibt niemand (keine Regel dafür).
--   * Pausieren: das Teamgerät kann jederzeit pausieren; das Büro sieht dann «pausiert» ohne Ort.
-- Demo: `standort_demo()` setzt in der Demo-Firma (`ist_demo`, Schalter an) erfundene Punkte bei den heutigen
-- Baustellen — auch ausserhalb der Arbeitszeit, wie die Demo-Ausnahmen in 0060/0061.
-- Beim ersten Lauf ist der Schalter bei ALLEN Firmen aus, auch in der Demo (Entscheid Amir 04.12.2026) — wer ihn danach
-- bewusst einschaltet, behält ihn auch über einen zweiten Lauf (Abschnitt 0).
-- Wiederholbar.

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 0. Erster Lauf: Live-Standort bei allen Firmen aus (E-13)
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- Bis hier hatte `funk_standort` keine Wirkung; live stand er bei der Demo-Firma We-Plan trotzdem auf an. Mit 0067 wird
-- er wirksam — darum einmal alles aus. «Erster Lauf» = die Spalte `feierabend_min` (unten neu) gibt es noch nicht; ein
-- zweiter Lauf lässt einen inzwischen bewusst eingeschalteten Schalter stehen.
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'firma' and column_name = 'feierabend_min'
  ) then
    update firma set funk_standort = false where funk_standort;
  end if;
end $$;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 1. Feierabend je Firma (Ende des Fensters, in dem der Standort geteilt wird)
-- ────────────────────────────────────────────────────────────────────────────────────────────
alter table firma add column if not exists feierabend_min int not null default 1080;
comment on column firma.feierabend_min is 'Feierabend in Minuten seit Mitternacht (Standard 1080 = 18:00) — bis dann teilt das Teamgerät den Live-Standort (0067)';
alter table firma drop constraint if exists firma_feierabend_check;
alter table firma add constraint firma_feierabend_check check (feierabend_min between 900 and 1320);

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Tabelle: ein Punkt je Team
-- ────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists standort (
  team_id   uuid primary key references team(id) on delete cascade,
  firma_id  uuid not null references firma(id) on delete cascade,
  lat       double precision,
  lon       double precision,
  genau_m   int,
  pausiert  boolean not null default false,
  zeit      timestamptz not null default now(),
  -- zufällige Kennung des Geräts (im Browser erzeugt) — keine Gerätedaten; nur damit sichtbar ist, welches Gerät sendet
  geraet    uuid,
  von_auth  uuid,
  constraint standort_punkt_check check (
    (pausiert and lat is null and lon is null)
    or (not pausiert and lat is not null and lon is not null and lat between 45.5 and 48.0 and lon between 5.5 and 11.0)
  ),
  constraint standort_genau_check check (genau_m is null or genau_m between 0 and 2000)
);
comment on table standort is 'Live-Standort (0067): je Team nur der letzte Punkt, ~50 m gerundet, nach 15 Min. veraltet, über Nacht leer. Schreiben nur über standort_melden/standort_pausieren/standort_demo.';
create index if not exists standort_firma_idx on standort (firma_id);

alter table standort enable row level security;
-- Keine Rechte für Unangemeldete; Angemeldete nur lesen (die Regel unten filtert), geschrieben wird über Funktionen
revoke all on standort from anon;
revoke insert, update, delete, truncate on standort from authenticated;
grant select on standort to authenticated;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 3. Hilfen: Fenster offen? Schalter an?
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- Die «_intern»-Fassungen nehmen jede Firma und sind nur für die Funktionen hier (security definer) und den Zeitplan
-- (pg_cron hat keine Sitzung, also keine eigene Firma). Die App bekommt nur die Fassungen ohne «_intern»: sie
-- antworten nur für die EIGENE Firma, für jede andere `false` — sonst liesse sich über die API Arbeitszeit und
-- Schalter fremder Firmen abfragen.
create or replace function standort_fenster_offen_intern(p_firma uuid, p_jetzt timestamptz default now())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((
    select arbeitstag_bern((p_jetzt at time zone 'Europe/Zurich')::date)
       and (extract(hour from p_jetzt at time zone 'Europe/Zurich') * 60 + extract(minute from p_jetzt at time zone 'Europe/Zurich'))
           between f.arbeitsbeginn_min and f.feierabend_min - 1
      from firma f where f.id = p_firma), false);
$$;

create or replace function standort_an_intern(p_firma uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select f.funk_standort and f.aktiv from firma f where f.id = p_firma), false);
$$;

revoke all on function standort_fenster_offen_intern(uuid, timestamptz) from public, anon, authenticated;
revoke all on function standort_an_intern(uuid) from public, anon, authenticated;

-- Für die App und die Leseregel: nur die eigene Firma (aus der Sitzung), sonst false
create or replace function standort_fenster_offen(p_firma uuid, p_jetzt timestamptz default now())
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_firma is not null and p_firma = aktuelle_firma() and standort_fenster_offen_intern(p_firma, p_jetzt);
$$;

create or replace function standort_an(p_firma uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select p_firma is not null and p_firma = aktuelle_firma() and standort_an_intern(p_firma);
$$;

revoke all on function standort_fenster_offen(uuid, timestamptz) from public, anon;
revoke all on function standort_an(uuid) from public, anon;
grant execute on function standort_fenster_offen(uuid, timestamptz) to authenticated;
grant execute on function standort_an(uuid) to authenticated;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 4. Lesen: nur Büro der eigenen Firma, nur mit Schalter, nur frische Punkte (pausiert: nur heute)
-- ────────────────────────────────────────────────────────────────────────────────────────────
drop policy if exists standort_buero_lesen on standort;
create policy standort_buero_lesen on standort for select to authenticated
  using (
    firma_id = aktuelle_firma()
    and aktuelle_rolle() = 'buero'
    and standort_an(firma_id)
    -- nach Feierabend sieht das Büro nichts mehr, auch bevor das Aufräumen gelaufen ist (Demo-Firma ausgenommen)
    and (standort_fenster_offen(firma_id) or exists (select 1 from firma f where f.id = firma_id and f.ist_demo))
    and (
      (not pausiert and zeit > now() - interval '15 minutes')
      or (pausiert and (zeit at time zone 'Europe/Zurich')::date = heute_ch())
    )
  );

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 5. Aufräumen: veraltete Punkte, nach Feierabend, Schalter aus
-- ────────────────────────────────────────────────────────────────────────────────────────────
create or replace function standort_aufraeumen()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare n int;
begin
  delete from standort s
   using firma f
   where f.id = s.firma_id
     and (
          not f.funk_standort or not f.aktiv
       or (not s.pausiert and s.zeit < now() - interval '15 minutes')
       or (s.zeit at time zone 'Europe/Zurich')::date < heute_ch()
       -- nach Feierabend und am Wochenende/Feiertag: weg (die Demo-Firma behält ihre Beispielpunkte bis sie veralten)
       or (not f.ist_demo and not standort_fenster_offen_intern(f.id))
     );
  get diagnostics n = row_count;
  -- Punkte ohne Firma (z. B. nach Löschen mit abgeschalteten Auslösern)
  delete from standort s where not exists (select 1 from firma f where f.id = s.firma_id);
  return n;
end;
$$;
revoke all on function standort_aufraeumen() from public, anon, authenticated;

-- Schalter aus → alle Punkte der Firma sofort weg
create or replace function standort_schalter_aus()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if not new.funk_standort or not new.aktiv then
    delete from standort where firma_id = new.id;
  end if;
  return null;
end;
$$;
drop trigger if exists standort_schalter_aus on firma;
create trigger standort_schalter_aus after update of funk_standort, aktiv on firma
  for each row when (old.funk_standort is distinct from new.funk_standort or old.aktiv is distinct from new.aktiv)
  execute function standort_schalter_aus();

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 6. Senden und pausieren (nur das Teamgerät, nur mit Schalter, nur in der Arbeitszeit)
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- Darf dieser Zugang für dieses Team senden? Chefmonteur-Zugang des Teams (Chefmonteur oder festes Mitglied) oder der
-- Firmen-Zugang (Teamgerät ohne Person). Nie Bauführer/Sekretariat mit eigenem Konto, nie Monteur, nie andere Rollen.
create or replace function standort_darf_senden(p_team uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_firma uuid := aktuelle_firma();
  v_rolle text := aktuelle_rolle();
  v_person uuid := eigene_person();
  v_team_firma uuid;
begin
  if v_firma is null then
    raise exception 'Nicht angemeldet.' using errcode = '42501';
  end if;
  select t.firma_id into v_team_firma from team t where t.id = p_team and t.aktiv;
  if v_team_firma is null or v_team_firma <> v_firma then
    raise exception 'Dieses Team gibt es hier nicht.' using errcode = '42501';
  end if;
  if not standort_an_intern(v_firma) then
    raise exception 'Live-Standort ist für diese Firma nicht eingeschaltet.' using errcode = '42501';
  end if;
  if v_rolle = 'chef' and v_person is not null and (
       exists (select 1 from team t where t.id = p_team and t.chefmonteur_id = v_person)
    or exists (select 1 from team_mitglied tm where tm.team_id = p_team and tm.mitarbeiter_id = v_person and tm.bis is null)
  ) then
    return v_firma;
  end if;
  if v_rolle = 'buero' and exists (
    select 1 from benutzer b where b.auth_user_id = auth.uid() and b.mitarbeiter_id is null and b.ansicht is null
  ) then
    return v_firma; -- Firmen-Zugang = Teamgerät
  end if;
  raise exception 'Den Standort sendet nur das Teamgerät.' using errcode = '42501';
end;
$$;
revoke all on function standort_darf_senden(uuid) from public, anon, authenticated;

create or replace function standort_melden(p_team uuid, p_lat double precision, p_lon double precision, p_genau int default null, p_geraet uuid default null)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_firma uuid := standort_darf_senden(p_team);
  v_lat double precision;
  v_lon double precision;
  v_genau int;
  v_zeit timestamptz := now();
begin
  if not standort_fenster_offen_intern(v_firma) then
    raise exception 'Ausserhalb der Arbeitszeit wird kein Standort gespeichert.' using errcode = 'RPS01';
  end if;
  if p_lat is null or p_lon is null or p_lat = 'NaN'::float8 or p_lon = 'NaN'::float8 then
    raise exception 'Kein Ort.' using errcode = '22023';
  end if;
  -- Auf ~50 m runden (0.0005° ≈ 55 m Nord-Süd, 38 m Ost-West) — genug für «welche Baustelle», nicht mehr
  v_lat := round((p_lat / 0.0005)::numeric) * 0.0005;
  v_lon := round((p_lon / 0.0005)::numeric) * 0.0005;
  v_genau := case when p_genau is null then null else least(2000, greatest(10, (round(p_genau / 10.0) * 10)::int)) end;
  perform standort_aufraeumen();
  insert into standort (team_id, firma_id, lat, lon, genau_m, pausiert, zeit, geraet, von_auth)
  values (p_team, v_firma, v_lat, v_lon, v_genau, false, v_zeit, p_geraet, auth.uid())
  on conflict (team_id) do update
    set firma_id = excluded.firma_id, lat = excluded.lat, lon = excluded.lon, genau_m = excluded.genau_m,
        pausiert = false, zeit = excluded.zeit, geraet = excluded.geraet, von_auth = excluded.von_auth;
  return v_zeit;
end;
$$;

create or replace function standort_pausieren(p_team uuid, p_geraet uuid default null)
returns timestamptz
language plpgsql
security definer
set search_path = public
as $$
declare
  v_firma uuid := standort_darf_senden(p_team);
  v_zeit timestamptz := now();
begin
  if not standort_fenster_offen_intern(v_firma) then
    raise exception 'Ausserhalb der Arbeitszeit wird kein Standort gespeichert.' using errcode = 'RPS01';
  end if;
  perform standort_aufraeumen();
  -- Pausiert = kein Ort mehr in der Datenbank, nur der Hinweis fürs Büro
  insert into standort (team_id, firma_id, lat, lon, genau_m, pausiert, zeit, geraet, von_auth)
  values (p_team, v_firma, null, null, null, true, v_zeit, p_geraet, auth.uid())
  on conflict (team_id) do update
    set firma_id = excluded.firma_id, lat = null, lon = null, genau_m = null, pausiert = true, zeit = excluded.zeit,
        geraet = excluded.geraet, von_auth = excluded.von_auth;
  return v_zeit;
end;
$$;

revoke all on function standort_melden(uuid, double precision, double precision, int, uuid) from public, anon;
revoke all on function standort_pausieren(uuid, uuid) from public, anon;
grant execute on function standort_melden(uuid, double precision, double precision, int, uuid) to authenticated;
grant execute on function standort_pausieren(uuid, uuid) to authenticated;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 7. Demo: erfundene Punkte bei den heutigen Baustellen (nur Demo-Firma, nur Büro, nur mit Schalter)
-- ────────────────────────────────────────────────────────────────────────────────────────────
create or replace function standort_demo()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_firma uuid := aktuelle_firma();
  n int;
begin
  if v_firma is null or aktuelle_rolle() is distinct from 'buero'
     or not coalesce((select ist_demo from firma where id = v_firma), false) then
    raise exception 'Beispiel-Standorte gibt es nur in der Demo-Firma.' using errcode = '42501';
  end if;
  if not standort_an_intern(v_firma) then
    raise exception 'Live-Standort ist für diese Firma nicht eingeschaltet.' using errcode = '42501';
  end if;
  delete from standort where firma_id = v_firma;
  with je_team as (
    -- ein Ort je Team: die Baustelle mit dem frühesten Beginn
    select distinct on (j.team_id) j.team_id, b.lat, b.lon, t.bezeichnung
      from jahresplan j
      join team t on t.id = j.team_id and t.aktiv and t.firma_id = v_firma
      join baustelle b on b.id = j.baustelle_id and b.lat is not null and b.lon is not null
     where j.firma_id = v_firma and heute_ch() between j.von and j.bis
     order by j.team_id, j.beginn_min nulls last, j.id
  ), heute as (
    -- jedes sechste Team (das fünfte, elfte …) steht als «pausiert» da — so sieht man in der Vorführung beides
    select team_id, lat, lon, row_number() over (order by bezeichnung) as nr from je_team
  )
  insert into standort (team_id, firma_id, lat, lon, genau_m, pausiert, zeit, geraet, von_auth)
  select team_id, v_firma,
         case when nr % 6 = 5 then null else round(((lat + ((abs(hashtext(team_id::text)) % 7) - 3) * 0.0003) / 0.0005)::numeric) * 0.0005 end,
         case when nr % 6 = 5 then null else round(((lon + ((abs(hashtext(team_id::text || 'o')) % 7) - 3) * 0.0004) / 0.0005)::numeric) * 0.0005 end,
         case when nr % 6 = 5 then null else 30 end,
         nr % 6 = 5,
         now() - make_interval(mins => (1 + (abs(hashtext(team_id::text)) % 9))::int),
         null, auth.uid()
    from heute;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function standort_demo() from public, anon;
grant execute on function standort_demo() to authenticated;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 8. Zeitplan: alle 5 Minuten aufräumen (falls pg_cron da ist — sonst räumt jedes Senden auf, lesen filtert)
-- ────────────────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('standort_aufraeumen', '*/5 * * * *', $job$select public.standort_aufraeumen();$job$);
  else
    raise notice 'pg_cron fehlt: standort_aufraeumen() läuft nur beim Senden; lesen zeigt trotzdem nur frische Punkte.';
  end if;
end $$;

notify pgrst, 'reload schema';
