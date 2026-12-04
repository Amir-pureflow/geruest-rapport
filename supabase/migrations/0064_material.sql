-- ════════════════════════════════════════════════════════════════════════════════════════════
-- 0064 · Materialliste und Rolle «Lagerist» (T-17, 04.12.2026) — Zusatzfunktion `funk_material` (0061)
-- ════════════════════════════════════════════════════════════════════════════════════════════
--
-- Ausbaustufe für eine neue Gerüstbaufirma. Der Chefmonteur meldet pro Baustelle, was er heute oder morgen vom Lager
-- braucht (Positionen als Text, Menge freiwillig, Schnellauswahl aus den Favoriten der Firma). Der Lagerist — neue
-- Rolle mit eigenem Login — sieht nur diese Listen und hakt Positionen oder die ganze Liste ab. Büro und Bauführer sehen
-- die Listen auch und dürfen abhaken.
--
--   material_favorit   Favoriten der Firma (Bezeichnung + Reihenfolge), pflegt das Büro in der Verwaltung
--   materialliste      eine Liste: Baustelle, Team, Tag, Bemerkung, erledigt (wann, wer)
--   materialposition   Zeilen der Liste: Bezeichnung, Menge (Text, freiwillig), erledigt
--
-- Schreiben NUR über Funktionen (in einer Transaktion, idempotent — Regel #5, die Liste trägt die id vom Gerät):
--   materialliste_speichern(jsonb)  Chefmonteur legt an oder ändert, bis das Lager abgehakt hat (Büro nur in der Demo)
--   materialliste_loeschen(uuid)    Chefmonteur zieht zurück, solange nichts abgehakt ist (Büro nur in der Demo)
--   material_abhaken(uuid, uuid, boolean)  Lagerist und Büro: eine Position oder die ganze Liste, auch zurück
-- Schalter `funk_material` aus → keine Anlage, kein Abhaken, keine Favoriten, kein Lager-Konto (Fehlercode 42501).
-- Ausnahme Demo-Firma (`ist_demo`), wie 0060/0061.
--
-- Rolle «lager» (`benutzer.ansicht = 'lager'`, `aktuelle_rolle()` liefert 'lager'):
--   - Konto über die Kontenverwaltung (konto_anlegen/konto_rolle) — nur mit Schalter (oder Demo).
--   - schreibt nirgends ausser über `material_abhaken` (die Regeln aus 0041 erlauben nur Büro/Chefmonteur);
--   - LIEST keine Stunden, keine Regie, keine Personaldaten: RESTRICTIVE-Regeln für die Rolle auf allen Tabellen mit
--     solchen Daten, die eigene Person ausgenommen; im Speicher `anhaenge` (Sprachnotizen, Fotos, PDFs) gar nichts.
--     Lesen darf sie: firma, benutzer (eigene Zeile), baustelle, team, die Material-Tabellen.
--   - verwaltet keine Konten (`konten_recht`).
-- Wiederholbar.

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 1. Neue Rolle in `benutzer`
-- ────────────────────────────────────────────────────────────────────────────────────────────
alter table benutzer drop constraint if exists benutzer_ansicht_check;
alter table benutzer add constraint benutzer_ansicht_check
  check (ansicht is null or ansicht in ('bauf', 'sekretariat', 'chef', 'monteur', 'lager'));

/** Darf die Firma die Materialliste brauchen? Schalter an oder Demo-Firma. */
create or replace function material_erlaubt(p_firma uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select f.funk_material or f.ist_demo from firma f where f.id = p_firma), false);
$$;
revoke all on function material_erlaubt(uuid) from public, anon;
grant execute on function material_erlaubt(uuid) to authenticated, service_role;

-- Ein Lager-Konto nur mit eingeschalteter Materialliste — gleich, ob über konto_anlegen, konto_rolle oder SQL der App.
create or replace function benutzer_lager_pruefen()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.ansicht = 'lager' and (tg_op = 'INSERT' or old.ansicht is distinct from 'lager')
     and not material_erlaubt(new.firma_id) then
    raise exception 'Die Rolle Lagerist gibt es nur mit eingeschalteter Materialliste.' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists benutzer_lager_pruefen on benutzer;
create trigger benutzer_lager_pruefen before insert or update of ansicht on benutzer
  for each row execute function benutzer_lager_pruefen();

-- Konten verwalten: Fassung aus 0041, der Lagerist verwaltet (wie Chefmonteur und Monteur) keine Konten.
create or replace function konten_recht(p_rolle text)
returns uuid
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_firma uuid;
  v_ich   text;
begin
  select b.firma_id, b.ansicht into v_firma, v_ich
    from benutzer b
    left join mitarbeiter m on m.id = b.mitarbeiter_id
   where b.auth_user_id = auth.uid()
     and (b.mitarbeiter_id is null or m.aktiv);
  if v_firma is null then raise exception 'Kein Zugang.'; end if;
  if v_ich in ('chef', 'monteur', 'lager') then raise exception 'Konten verwaltet das Büro.'; end if;
  if v_ich = 'bauf' and p_rolle = 'sekretariat' then
    raise exception 'Konten fürs Sekretariat verwaltet das Sekretariat.';
  end if;
  return v_firma;
end;
$$;

-- konto_anlegen: Fassung aus 0034 (live geprüft gleich), dazu die Rolle 'lager'.
create or replace function konto_anlegen(p_mitarbeiter uuid, p_benutzername text, p_passwort text, p_ansicht text)
returns text
language plpgsql
volatile
security definer
set search_path = public, extensions
as $$
declare
  v_firma  uuid;
  v_domain text;
  v_name   text;
  v_email  text;
  v_nr     int := 1;
  v_uid    uuid := gen_random_uuid();
  v_person text;
begin
  if p_ansicht is null or p_ansicht not in ('monteur', 'chef', 'bauf', 'sekretariat', 'lager') then
    raise exception 'Unbekannte Rolle.';
  end if;
  v_firma := konten_recht(p_ansicht);
  if p_ansicht = 'lager' and not material_erlaubt(v_firma) then
    raise exception 'Die Rolle Lagerist gibt es nur mit eingeschalteter Materialliste.' using errcode = '42501';
  end if;
  select m.name into v_person from mitarbeiter m where m.id = p_mitarbeiter and m.firma_id = v_firma;
  if v_person is null then raise exception 'Diese Person gibt es in eurer Firma nicht.'; end if;
  if exists (select 1 from benutzer where mitarbeiter_id = p_mitarbeiter) then
    raise exception '% hat schon ein Konto.', v_person;
  end if;
  if coalesce(p_benutzername, '') !~ '^[a-z0-9]+([.-][a-z0-9]+)*$' then
    raise exception 'Name nur mit Kleinbuchstaben, Ziffern und Punkt.';
  end if;
  if length(coalesce(p_passwort, '')) < 8 then raise exception 'Passwort braucht mindestens 8 Zeichen.'; end if;

  select coalesce(f.mail_domain, 'rapporto.pureflow-ai.com') into v_domain from firma f where f.id = v_firma;

  -- Doppelname: ismail.vaiti@…, ismail.vaiti2@…
  v_name := p_benutzername;
  while exists (select 1 from auth.users where lower(email) = v_name || '@' || v_domain) loop
    v_nr := v_nr + 1;
    v_name := p_benutzername || v_nr;
  end loop;
  v_email := v_name || '@' || v_domain;

  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change,
    email_change_token_current, reauthentication_token, phone_change, phone_change_token
  ) values (
    '00000000-0000-0000-0000-000000000000', v_uid, 'authenticated', 'authenticated', v_email,
    crypt(p_passwort, gen_salt('bf')), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    jsonb_build_object('mitarbeiter_id', p_mitarbeiter), now(), now(),
    '', '', '', '', '', '', '', ''
  );

  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), v_uid, v_uid::text,
          jsonb_build_object('sub', v_uid::text, 'email', v_email, 'email_verified', true),
          'email', now(), now(), now());

  insert into benutzer (auth_user_id, firma_id, bezeichnung, mitarbeiter_id, ansicht)
  values (v_uid, v_firma, v_person, p_mitarbeiter, p_ansicht);

  return v_email;
end;
$$;

-- konto_rolle: Fassung aus 0034 (live geprüft gleich), dazu die Rolle 'lager'.
create or replace function konto_rolle(p_mitarbeiter uuid, p_ansicht text)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  v_firma uuid;
  k       record;
begin
  if p_ansicht is null or p_ansicht not in ('monteur', 'chef', 'bauf', 'sekretariat', 'lager') then
    raise exception 'Unbekannte Rolle.';
  end if;
  v_firma := konten_recht(p_ansicht);                       -- darf ich die neue Rolle vergeben?
  select * into k from konto_von(p_mitarbeiter, v_firma);
  perform konten_recht(k.o_rolle);                          -- … und die alte wegnehmen?
  if k.o_uid = auth.uid() then raise exception 'Die eigene Rolle ändert jemand anderes.'; end if;
  update benutzer set ansicht = p_ansicht where auth_user_id = k.o_uid;  -- 'lager' prüft benutzer_lager_pruefen
end;
$$;

revoke all on function konto_anlegen(uuid, text, text, text) from public, anon;
revoke all on function konto_rolle(uuid, text)               from public, anon;
grant execute on function konto_anlegen(uuid, text, text, text) to authenticated;
grant execute on function konto_rolle(uuid, text)               to authenticated;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Der Lagerist liest keine Stunden, keine Regie, keine Personaldaten
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- RESTRICTIVE: gilt zusätzlich zu den Firmen-Regeln. Für alle anderen Rollen ändert sich nichts.
-- `nachtrag` (T-9, 0063) nur, wenn es die Tabelle schon gibt — läuft 0063 später, schützt die Rolle dort
-- zusätzlich `ist_buero()` bzw. diese Migration beim nächsten Lauf.
do $$
declare t text;
begin
  foreach t in array array[
    'tagesmeldung', 'zeiteintrag', 'foto', 'freigabe_log', 'team_mitglied', 'abwesenheit', 'einsatz_person',
    'jahresplan', 'planaenderung', 'plan_verlauf', 'fehlmeldung', 'kunde', 'zusatzauftrag', 'regierapport',
    'regie_position', 'zustellung_log', 'regierapport_nummer_lauf', 'posteingang', 'posteingang_gelesen',
    'push_abo', 'push_ausgang', 'nachtrag'
  ] loop
    continue when to_regclass('public.' || t) is null;
    execute format('drop policy if exists %I on %I', t || '_nicht_lager', t);
    execute format('create policy %I on %I as restrictive for select to authenticated using (aktuelle_rolle() is distinct from %L)',
                   t || '_nicht_lager', t, 'lager');
  end loop;
end $$;

-- Mitarbeitende: nur die eigene Zeile (Name in der Kopfzeile)
drop policy if exists mitarbeiter_nicht_lager on mitarbeiter;
create policy mitarbeiter_nicht_lager on mitarbeiter as restrictive for select to authenticated
  using (aktuelle_rolle() is distinct from 'lager' or id = eigene_person());

-- Speicher: Sprachnotizen, Fotos, PDFs — nichts für den Lagerist (weder lesen noch hochladen)
drop policy if exists anhaenge_nicht_lager on storage.objects;
create policy anhaenge_nicht_lager on storage.objects as restrictive for all to authenticated
  using (bucket_id <> 'anhaenge' or aktuelle_rolle() is distinct from 'lager')
  with check (bucket_id <> 'anhaenge' or aktuelle_rolle() is distinct from 'lager');

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 3. Tabellen
-- ────────────────────────────────────────────────────────────────────────────────────────────
create table if not exists material_favorit (
  id          uuid primary key default gen_random_uuid(),
  firma_id    uuid not null default aktuelle_firma() references firma(id) on delete cascade,
  bezeichnung text not null check (length(btrim(bezeichnung)) between 1 and 80 and bezeichnung = btrim(bezeichnung)),
  reihenfolge integer not null default 0,
  erstellt_am timestamptz not null default now()
);
create unique index if not exists material_favorit_eindeutig on material_favorit (firma_id, lower(bezeichnung));

create table if not exists materialliste (
  id                uuid primary key,                       -- vom Gerät (Warteschlange, Regel #5)
  firma_id          uuid not null default aktuelle_firma() references firma(id) on delete cascade,
  baustelle_id      uuid not null references baustelle(id),
  team_id           uuid references team(id) on delete set null,
  tag               date not null,
  bemerkung         text check (bemerkung is null or length(bemerkung) <= 300),
  erstellt_von      uuid,                                   -- Zugang (auth.users), ohne Fremdschlüssel: Konto darf weg
  erstellt_von_name text,
  erstellt_am       timestamptz not null default now(),
  geaendert_am      timestamptz not null default now(),
  erledigt_am       timestamptz,
  erledigt_von      text
);
create index if not exists materialliste_firma_tag on materialliste (firma_id, tag desc);

create table if not exists materialposition (
  id          uuid primary key,                             -- vom Gerät
  liste_id    uuid not null references materialliste(id) on delete cascade,
  reihenfolge integer not null default 0,
  bezeichnung text not null check (length(btrim(bezeichnung)) between 1 and 120),
  menge       text check (menge is null or length(btrim(menge)) between 1 and 20),
  erledigt    boolean not null default false,
  erledigt_am timestamptz
);
create index if not exists materialposition_liste on materialposition (liste_id, reihenfolge);

comment on table material_favorit is 'Favoriten der Materialliste je Firma (0064). Pflegt das Büro.';
comment on table materialliste    is 'Materialliste eines Teams für eine Baustelle und einen Tag (0064). Schreiben nur über materialliste_speichern/_loeschen und material_abhaken.';
comment on table materialposition is 'Zeilen einer Materialliste (0064).';

alter table material_favorit enable row level security;
alter table materialliste    enable row level security;
alter table materialposition enable row level security;

-- Lesen: alle Rollen der eigenen Firma (auch der Lagerist)
drop policy if exists material_favorit_lesen on material_favorit;
create policy material_favorit_lesen on material_favorit for select to authenticated using (firma_id = aktuelle_firma());
drop policy if exists materialliste_lesen on materialliste;
create policy materialliste_lesen on materialliste for select to authenticated using (firma_id = aktuelle_firma());
drop policy if exists materialposition_lesen on materialposition;
create policy materialposition_lesen on materialposition for select to authenticated using (
  exists (select 1 from materialliste l where l.id = materialposition.liste_id and l.firma_id = aktuelle_firma())
);

-- Favoriten: nur das Büro, nur mit Schalter (oder Demo)
drop policy if exists material_favorit_neu on material_favorit;
drop policy if exists material_favorit_aendern on material_favorit;
drop policy if exists material_favorit_loeschen on material_favorit;
create policy material_favorit_neu on material_favorit for insert to authenticated
  with check (firma_id = aktuelle_firma() and ist_buero() and material_erlaubt(firma_id));
create policy material_favorit_aendern on material_favorit for update to authenticated
  using (firma_id = aktuelle_firma() and ist_buero() and material_erlaubt(firma_id))
  with check (firma_id = aktuelle_firma() and ist_buero() and material_erlaubt(firma_id));
create policy material_favorit_loeschen on material_favorit for delete to authenticated
  using (firma_id = aktuelle_firma() and ist_buero());

-- Listen: direkt löschen nur das Büro der Demo-Firma («Demo laden», «Alles leeren»). Sonst nur über die Funktionen.
drop policy if exists materialliste_demo_loeschen on materialliste;
create policy materialliste_demo_loeschen on materialliste for delete to authenticated
  using (firma_id = aktuelle_firma() and ist_buero() and ist_demo_firma());

-- Live-Aktualisierung (0055): die Lager-Seite sieht neue Listen sofort
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'materialliste') then
      execute 'alter publication supabase_realtime add table materialliste';
    end if;
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'materialposition') then
      execute 'alter publication supabase_realtime add table materialposition';
    end if;
  end if;
end $$;

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 4. Funktionen
-- ────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Liste anlegen oder ändern — ein Aufruf, eine Transaktion, wiederholbar (die Warteschlange schickt bei Funkloch
 * dieselbe Fassung nochmals). p = {id, baustelle_id, team_id?, tag, bemerkung?, positionen: [{id, bezeichnung, menge?}]}
 * Abgehakte Positionen bleiben, wie sie sind; was nicht mehr in der Liste steht und nicht abgehakt ist, fällt weg.
 * Fehlercode RPM01: das Lager hat die Liste schon abgehakt (die Warteschlange legt die Änderung dann beiseite).
 */
create or replace function materialliste_speichern(p jsonb)
returns uuid
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  f      uuid := aktuelle_firma();
  r      text := aktuelle_rolle();
  demo   boolean;
  v_id   uuid;
  v_bau  uuid;
  v_team uuid;
  v_tag  date;
  v_bem  text;
  l      materialliste;
  pos    jsonb;
  ids    uuid[] := '{}';
  i      integer := 0;
  v_bez  text;
  v_mng  text;
begin
  if f is null then raise exception 'Kein Zugang.' using errcode = '42501'; end if;
  if not material_erlaubt(f) then
    raise exception 'Die Materialliste ist für eure Firma nicht eingeschaltet.' using errcode = '42501';
  end if;
  select ist_demo into demo from firma where id = f;
  if not (r = 'chef' or (r = 'buero' and demo)) then
    raise exception 'Materiallisten meldet der Chefmonteur.' using errcode = '42501';
  end if;
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'Ungültige Liste.' using errcode = '22023'; end if;

  v_id   := (p ->> 'id')::uuid;
  v_bau  := (p ->> 'baustelle_id')::uuid;
  v_team := nullif(p ->> 'team_id', '')::uuid;
  v_tag  := (p ->> 'tag')::date;
  v_bem  := nullif(btrim(coalesce(p ->> 'bemerkung', '')), '');
  if v_id is null or v_bau is null or v_tag is null then
    raise exception 'Liste ohne Kennung, Baustelle oder Tag.' using errcode = '22023';
  end if;
  if not exists (select 1 from baustelle where id = v_bau and firma_id = f) then
    raise exception 'Diese Baustelle gibt es in eurer Firma nicht.' using errcode = '23503';
  end if;
  if v_team is not null and not exists (select 1 from team where id = v_team and firma_id = f) then
    raise exception 'Dieses Team gibt es in eurer Firma nicht.' using errcode = '23503';
  end if;
  -- Heute oder die nächsten Tage (Freitag → Montag); einen Tag zurück für Listen, die im Funkloch hängen blieben
  if not demo and (v_tag < heute_ch() - 1 or v_tag > heute_ch() + 7) then
    raise exception 'Materiallisten gibt es für heute und die nächsten Tage.' using errcode = '22023';
  end if;
  if jsonb_typeof(p -> 'positionen') is distinct from 'array'
     or jsonb_array_length(p -> 'positionen') = 0 or jsonb_array_length(p -> 'positionen') > 80 then
    raise exception 'Eine Liste braucht 1 bis 80 Positionen.' using errcode = '22023';
  end if;

  select * into l from materialliste where id = v_id for update;
  if found then
    if l.firma_id <> f then raise exception 'Diese Liste gehört nicht zu eurer Firma.' using errcode = '42501'; end if;
    if l.erledigt_am is not null then
      raise exception 'Das Lager hat diese Liste schon abgehakt.' using errcode = 'RPM01';
    end if;
    update materialliste
       set baustelle_id = v_bau, team_id = v_team, tag = v_tag, bemerkung = v_bem, geaendert_am = now()
     where id = v_id;
  else
    insert into materialliste (id, firma_id, baustelle_id, team_id, tag, bemerkung, erstellt_von, erstellt_von_name)
    values (v_id, f, v_bau, v_team, v_tag, v_bem, auth.uid(),
            -- «Demo laden» legt die Listen als Büro an und gibt den Namen des Chefmonteurs mit — nur in der Demo-Firma
            case when demo and nullif(btrim(coalesce(p ->> 'erstellt_von_name', '')), '') is not null
                 then left(btrim(p ->> 'erstellt_von_name'), 80)
                 else (select b.bezeichnung from benutzer b where b.auth_user_id = auth.uid()) end);
  end if;

  for pos in select * from jsonb_array_elements(p -> 'positionen') loop
    i := i + 1;
    v_bez := btrim(coalesce(pos ->> 'bezeichnung', ''));
    v_mng := nullif(btrim(coalesce(pos ->> 'menge', '')), '');
    if (pos ->> 'id') is null or length(v_bez) = 0 then
      raise exception 'Position % ohne Kennung oder Text.', i using errcode = '22023';
    end if;
    ids := ids || (pos ->> 'id')::uuid;
    insert into materialposition (id, liste_id, reihenfolge, bezeichnung, menge)
    values ((pos ->> 'id')::uuid, v_id, i, left(v_bez, 120), left(v_mng, 20))
    on conflict (id) do update
      set reihenfolge = excluded.reihenfolge, bezeichnung = excluded.bezeichnung, menge = excluded.menge
      where materialposition.liste_id = excluded.liste_id and not materialposition.erledigt;
  end loop;

  delete from materialposition where liste_id = v_id and not erledigt and not (id = any(ids));
  return v_id;
end;
$$;

/** Liste zurückziehen — nur, solange das Lager nichts davon abgehakt hat. Gibt es sie nicht (mehr), passiert nichts. */
create or replace function materialliste_loeschen(p_id uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  f    uuid := aktuelle_firma();
  r    text := aktuelle_rolle();
  demo boolean;
  l    materialliste;
begin
  if f is null then raise exception 'Kein Zugang.' using errcode = '42501'; end if;
  select ist_demo into demo from firma where id = f;
  if not (r = 'chef' or (r = 'buero' and demo)) then
    raise exception 'Materiallisten zieht der Chefmonteur zurück.' using errcode = '42501';
  end if;
  select * into l from materialliste where id = p_id and firma_id = f for update;
  if not found then return; end if;
  if l.erledigt_am is not null or exists (select 1 from materialposition where liste_id = p_id and erledigt) then
    raise exception 'Das Lager hat schon mit dieser Liste angefangen.' using errcode = 'RPM01';
  end if;
  delete from materialliste where id = p_id;
end;
$$;

/**
 * Abhaken (Lagerist, Büro): p_position null = die ganze Liste. Sind danach alle Positionen erledigt, gilt die Liste
 * als erledigt; wird eine wieder geöffnet, die Liste auch.
 */
create or replace function material_abhaken(p_liste uuid, p_position uuid, p_erledigt boolean)
returns timestamptz
language plpgsql
volatile
security definer
set search_path = public
as $$
declare
  f     uuid := aktuelle_firma();
  r     text := aktuelle_rolle();
  wer   text;
  l     materialliste;
  offen integer;
begin
  if f is null then raise exception 'Kein Zugang.' using errcode = '42501'; end if;
  if r is null or r not in ('buero', 'lager') then
    raise exception 'Abhaken darf das Lager oder das Büro.' using errcode = '42501';
  end if;
  if not material_erlaubt(f) then
    raise exception 'Die Materialliste ist für eure Firma nicht eingeschaltet.' using errcode = '42501';
  end if;
  if p_erledigt is null then raise exception 'Erledigt ja oder nein?' using errcode = '22023'; end if;
  select * into l from materialliste where id = p_liste and firma_id = f for update;
  if not found then raise exception 'Diese Liste gibt es nicht (mehr).' using errcode = 'P0002'; end if;
  select b.bezeichnung into wer from benutzer b where b.auth_user_id = auth.uid();

  if p_position is null then
    update materialposition
       set erledigt = p_erledigt, erledigt_am = case when p_erledigt then coalesce(erledigt_am, now()) end
     where liste_id = p_liste;
  else
    update materialposition
       set erledigt = p_erledigt, erledigt_am = case when p_erledigt then coalesce(erledigt_am, now()) end
     where id = p_position and liste_id = p_liste;
    if not found then raise exception 'Diese Position gibt es nicht (mehr).' using errcode = 'P0002'; end if;
  end if;

  select count(*) into offen from materialposition where liste_id = p_liste and not erledigt;
  if offen = 0 and (p_position is not null or p_erledigt) then
    update materialliste set erledigt_am = coalesce(erledigt_am, now()), erledigt_von = coalesce(erledigt_von, wer)
     where id = p_liste returning erledigt_am into l.erledigt_am;
  else
    update materialliste set erledigt_am = null, erledigt_von = null where id = p_liste;
    l.erledigt_am := null;
  end if;
  return l.erledigt_am;
end;
$$;

revoke all on function materialliste_speichern(jsonb)               from public, anon;
revoke all on function materialliste_loeschen(uuid)                 from public, anon;
revoke all on function material_abhaken(uuid, uuid, boolean)        from public, anon;
grant execute on function materialliste_speichern(jsonb)            to authenticated;
grant execute on function materialliste_loeschen(uuid)              to authenticated;
grant execute on function material_abhaken(uuid, uuid, boolean)     to authenticated;

notify pgrst, 'reload schema';
