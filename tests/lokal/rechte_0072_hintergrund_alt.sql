-- Rechte- und Verhaltenstest zu Migration 0072 (Klassischer Hintergrund, T-40) — NUR gegen die LOKALE Supabase.
-- Läuft zusammen mit der Migration in EINER Transaktion und endet mit `raise exception` (Ergebnisliste) → alles wird
-- zurückgerollt, die gemeinsame lokale Datenbank bleibt, wie sie war. Braucht die Testdaten (node tests/lokal/testdaten.mjs).
--
-- Vorspann: die Spalte wird zuerst entfernt, damit der «erste Lauf» der Migration geprüft wird (nur Gerüst GmbH an);
-- danach läuft die Migration ein zweites Mal (wiederholbar, lässt umgestellte Schalter stehen).
--
--   ( echo 'begin;'; echo 'alter table firma drop column if exists funk_hintergrund_alt;'; \
--     cat supabase/migrations/0072_funk_hintergrund_alt.sql; \
--     sed '/@MIGRATION_0072@/r supabase/migrations/0072_funk_hintergrund_alt.sql' tests/lokal/rechte_0072_hintergrund_alt.sql ) \
--     | docker exec -i supabase_db_lokal psql -U postgres -d postgres -v ON_ERROR_STOP=1
--
-- Erwartet: «ERGEBNIS 0072: n von n ok» als Fehlermeldung (= zurückgerollt). Steht «FALSCH» darin, ist ein Fall verletzt.

create temp table erg (nr serial, fall text, ok boolean) on commit drop;
grant all on erg to authenticated, anon;
grant all on sequence erg_nr_seq to authenticated, anon;

create or replace function pg_temp.als(p_mail text) returns void language plpgsql as $$
declare u uuid;
begin
  select id into u from auth.users where email = p_mail;
  if u is null then raise exception 'Testkonto % fehlt — node tests/lokal/testdaten.mjs', p_mail; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u::text, true);
end $$;
create or replace function pg_temp.fall(f text, ok boolean) returns void language sql as $$ insert into erg (fall, ok) values (f, coalesce(ok, false)) $$;
create or replace function pg_temp.an(p_firma uuid) returns boolean language sql as $$ select funk_hintergrund_alt from firma where id = p_firma $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- ── Erster Lauf ───────────────────────────────────────────────────────────────────────────────
select pg_temp.fall('Spalte firma.funk_hintergrund_alt (boolean, nicht leer, Standard aus)',
  exists (select 1 from information_schema.columns where table_name = 'firma' and column_name = 'funk_hintergrund_alt'
           and data_type = 'boolean' and is_nullable = 'NO' and column_default = 'false'));
select pg_temp.fall('erster Lauf: genau die Gerüst GmbH an',
  (select string_agg(name, ',' order by name) from firma where funk_hintergrund_alt) = 'Gerüst GmbH');
select pg_temp.fall('erster Lauf: Demo-Firma und Testfirmen aus',
  not exists (select 1 from firma where funk_hintergrund_alt and (ist_demo or name like 'Testbau%')));

-- ── Zweiter Lauf lässt einen umgestellten Schalter stehen ─────────────────────────────────────
update firma set funk_hintergrund_alt = false where name = 'Gerüst GmbH';
update firma set funk_hintergrund_alt = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
-- @MIGRATION_0072@ (zweiter Lauf: der Aufruf unten fügt die Migration hier ein)
select pg_temp.fall('zweiter Lauf: Gerüst GmbH bleibt aus (von Hand umgestellt)',
  not (select funk_hintergrund_alt from firma where name = 'Gerüst GmbH'));
select pg_temp.fall('zweiter Lauf: Firma A bleibt an', pg_temp.an('aaaaaaaa-0000-4000-8000-000000000001'));
update firma set funk_hintergrund_alt = false where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select pg_temp.fall('Schutz-Auslöser firma_schutz aktiv',
  exists (select 1 from pg_trigger where tgname = 'firma_schutz' and tgrelid = 'firma'::regclass and tgenabled = 'O'));

-- ── Echte Firma: Büro darf nicht (weder ein noch aus) ──────────────────────────────────────────
update firma set ist_demo = false where id in ('aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001');
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
do $$ begin
  begin
    update firma set funk_hintergrund_alt = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
    perform pg_temp.fall('Büro echte Firma: einschalten abgelehnt', false);
  exception when insufficient_privilege then perform pg_temp.fall('Büro echte Firma: einschalten abgelehnt', true);
  end;
  begin
    update firma set normaltag_min = normaltag_min where id = 'aaaaaaaa-0000-4000-8000-000000000001';
    perform pg_temp.fall('Büro echte Firma: übrige Einstellungen weiter erlaubt', true);
  exception when others then perform pg_temp.fall('Büro echte Firma: übrige Einstellungen weiter erlaubt', false);
  end;
end $$;
reset role;
select pg_temp.fall('Büro echte Firma: Schalter bleibt aus', not pg_temp.an('aaaaaaaa-0000-4000-8000-000000000001'));

update firma set funk_hintergrund_alt = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
do $$ begin
  begin
    update firma set funk_hintergrund_alt = false where id = 'aaaaaaaa-0000-4000-8000-000000000001';
    perform pg_temp.fall('Büro echte Firma: ausschalten abgelehnt', false);
  exception when insufficient_privilege then perform pg_temp.fall('Büro echte Firma: ausschalten abgelehnt', true);
  end;
end $$;
reset role;
select pg_temp.fall('Büro echte Firma: Schalter bleibt an', pg_temp.an('aaaaaaaa-0000-4000-8000-000000000001'));

-- ── PureFlow (postgres, SQL) darf ─────────────────────────────────────────────────────────────
update firma set funk_hintergrund_alt = false where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select pg_temp.fall('PureFlow per SQL: ausgeschaltet', not pg_temp.an('aaaaaaaa-0000-4000-8000-000000000001'));

-- ── Demo-Firma: Büro darf ein und aus ─────────────────────────────────────────────────────────
update firma set ist_demo = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
update firma set funk_hintergrund_alt = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
reset role;
select pg_temp.fall('Demo-Büro: eingeschaltet', pg_temp.an('aaaaaaaa-0000-4000-8000-000000000001'));
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
update firma set funk_hintergrund_alt = false where id = 'aaaaaaaa-0000-4000-8000-000000000001';
reset role;
select pg_temp.fall('Demo-Büro: wieder ausgeschaltet', not pg_temp.an('aaaaaaaa-0000-4000-8000-000000000001'));

-- ── Chefmonteur / Monteur der Demo-Firma: ändern nichts (keine Zeile) ─────────────────────────
select pg_temp.als('chef@testbau-a.test');
set local role authenticated;
do $$ declare n int; begin
  update firma set funk_hintergrund_alt = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  perform pg_temp.fall('Chefmonteur Demo: keine Zeile geändert', n = 0);
exception when insufficient_privilege then perform pg_temp.fall('Chefmonteur Demo: keine Zeile geändert', true);
end $$;
reset role;
select pg_temp.als('monteur@testbau-a.test');
set local role authenticated;
do $$ declare n int; begin
  update firma set funk_hintergrund_alt = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  perform pg_temp.fall('Monteur Demo: keine Zeile geändert', n = 0);
exception when insufficient_privilege then perform pg_temp.fall('Monteur Demo: keine Zeile geändert', true);
end $$;
reset role;
select pg_temp.fall('Chefmonteur/Monteur: Schalter bleibt aus', not pg_temp.an('aaaaaaaa-0000-4000-8000-000000000001'));

-- ── Fremde Firma: Büro B ändert und sieht A nicht (A ist Demo) ────────────────────────────────
select pg_temp.als('buero@testbau-b.test');
set local role authenticated;
do $$ declare n int; begin
  update firma set funk_hintergrund_alt = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  perform pg_temp.fall('Büro B: Firma A nicht geändert', n = 0);
  perform pg_temp.fall('Büro B: sieht den Schalter von A nicht',
    (select count(*) from firma where id = 'aaaaaaaa-0000-4000-8000-000000000001') = 0);
  perform pg_temp.fall('Büro B: sieht die Gerüst GmbH nicht', (select count(*) from firma where name = 'Gerüst GmbH') = 0);
end $$;
reset role;
select pg_temp.fall('Fremde Firma: Schalter von A bleibt aus', not pg_temp.an('aaaaaaaa-0000-4000-8000-000000000001'));

-- ── Ohne Anmeldung: nichts ────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
set local role anon;
do $$ declare n int; begin
  begin
    update firma set funk_hintergrund_alt = true where name = 'Gerüst GmbH';
    get diagnostics n = row_count;
    perform pg_temp.fall('anon: ändert nichts', n = 0);
  exception when insufficient_privilege then perform pg_temp.fall('anon: ändert nichts', true);
  end;
end $$;
reset role;
select pg_temp.fall('anon: Gerüst GmbH unverändert (aus nach dem zweiten Lauf)',
  not (select funk_hintergrund_alt from firma where name = 'Gerüst GmbH'));

-- ── Ergebnis (rollt alles zurück) ─────────────────────────────────────────────────────────────
do $$
declare t text; n int; k int;
begin
  select count(*), count(*) filter (where ok) into n, k from erg;
  select string_agg(format('%s %s', case when ok then 'ok    ' else 'FALSCH' end, fall), E'\n' order by nr) into t from erg;
  raise exception E'ERGEBNIS 0072: % von % ok\n%', k, n, t;
end $$;
