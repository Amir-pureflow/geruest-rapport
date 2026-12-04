-- Rechte-Test zu Migration 0068 (Posteingang «Als erledigt markieren», T-24) — NUR gegen die LOKALE Supabase.
-- Läuft zusammen mit der Migration in EINER Transaktion und endet mit `raise exception` (Ergebnisliste) → alles wird
-- zurückgerollt, die gemeinsame lokale Datenbank bleibt, wie sie war. Braucht die Testdaten (node tests/lokal/testdaten.mjs).
--
--   ( echo 'begin;'; cat supabase/migrations/0068_posteingang_erledigen.sql tests/lokal/rechte_0068_posteingang.sql ) \
--     | docker exec -i supabase_db_lokal psql -U postgres -d postgres -v ON_ERROR_STOP=1
--
-- Erwartet: «ERGEBNIS 0068: n von n ok» als Fehlermeldung (= zurückgerollt). Steht «FALSCH» darin, ist ein Fall verletzt.

create temp table erg (nr serial, fall text, ok boolean) on commit drop;
grant all on erg to authenticated, anon;
grant all on sequence erg_nr_seq to authenticated, anon;

-- Feste Testeinträge (erfundene Kennungen)
create temp table id (name text primary key, wert uuid) on commit drop;
grant all on id to authenticated, anon;
insert into id values
  ('a_buero',   'aaaaaaaa-0068-4000-8000-000000000001'),
  ('a_buero2',  'aaaaaaaa-0068-4000-8000-000000000002'),
  ('a_sys',     'aaaaaaaa-0068-4000-8000-000000000003'),
  ('a_team',    'aaaaaaaa-0068-4000-8000-000000000004'),
  ('a_team_x',  'aaaaaaaa-0068-4000-8000-000000000005'),
  ('a_person',  'aaaaaaaa-0068-4000-8000-000000000006'),
  ('a_person_x','aaaaaaaa-0068-4000-8000-000000000007'),
  ('a_buero3',  'aaaaaaaa-0068-4000-8000-000000000008'),
  ('b_buero',   'bbbbbbbb-0068-4000-8000-000000000001'),
  ('team_x',    'aaaaaaaa-0068-4000-8000-0000000000a9');

insert into team (id, bezeichnung, chefmonteur_id, firma_id)
values ('aaaaaaaa-0068-4000-8000-0000000000a9', 'Anderes Team A', null, 'aaaaaaaa-0000-4000-8000-000000000001');

insert into posteingang (id, firma_id, an, team_id, mitarbeiter_id, art, buendel, inhalt, erledigt_am) values
  ('aaaaaaaa-0068-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-000000000001', 'buero', null, null, 'rueckfrage', null, '{}', null),
  ('aaaaaaaa-0068-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-000000000001', 'buero', null, null, 'chat', 'chat:t24', '{}', null),
  ('aaaaaaaa-0068-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-000000000001', 'buero', null, null, 'bestaetigt', null, '{}', now()),
  ('aaaaaaaa-0068-4000-8000-000000000004', 'aaaaaaaa-0000-4000-8000-000000000001', 'team', 'aaaaaaaa-0000-4000-8000-0000000000a1', null, 'plan', null, '{}', null),
  ('aaaaaaaa-0068-4000-8000-000000000005', 'aaaaaaaa-0000-4000-8000-000000000001', 'team', 'aaaaaaaa-0068-4000-8000-0000000000a9', null, 'plan', null, '{}', null),
  ('aaaaaaaa-0068-4000-8000-000000000006', 'aaaaaaaa-0000-4000-8000-000000000001', 'person', null, 'aaaaaaaa-0000-4000-8000-0000000000e2', 'korrektur', null, '{}', null),
  ('aaaaaaaa-0068-4000-8000-000000000007', 'aaaaaaaa-0000-4000-8000-000000000001', 'person', null, 'aaaaaaaa-0000-4000-8000-0000000000e3', 'korrektur', null, '{}', null),
  ('aaaaaaaa-0068-4000-8000-000000000008', 'aaaaaaaa-0000-4000-8000-000000000001', 'buero', null, null, 'frist', null, '{}', null),
  ('bbbbbbbb-0068-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001', 'buero', null, null, 'rueckfrage', null, '{}', null);

-- Als jemand anmelden (wie PostgREST: Rolle authenticated + JWT-Angaben)
create or replace function pg_temp.als(p_mail text) returns void language plpgsql as $$
declare u uuid;
begin
  select id into u from auth.users where email = p_mail;
  if u is null then raise exception 'Testkonto % fehlt — node tests/lokal/testdaten.mjs', p_mail; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u::text, true);
end $$;
create or replace function pg_temp.i(n text) returns uuid language sql as $$ select wert from id where name = n $$;
create or replace function pg_temp.fall(f text, ok boolean) returns void language sql as $$ insert into erg (fall, ok) values (f, coalesce(ok, false)) $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- ── Büro Firma A ──────────────────────────────────────────────────────────────────────────────
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Büro A: eigener + fremder Eintrag → nur 1 erledigt',
  posteingang_erledigen(array[pg_temp.i('a_buero'), pg_temp.i('b_buero')]) = 1);
select pg_temp.fall('Büro A: Bündel erledigt → 1', posteingang_erledigen(array[pg_temp.i('a_buero2')]) = 1);
select pg_temp.fall('Büro A: nochmals erledigen → 0 (schon erledigt)', posteingang_erledigen(array[pg_temp.i('a_buero')]) = 0);
select pg_temp.fall('Büro A: vom System erledigt → kein Rückgängig', posteingang_wieder_offen(pg_temp.i('a_sys')) = false);
select pg_temp.fall('Büro A: null/leer → 0', posteingang_erledigen(null) = 0 and posteingang_erledigen('{}') = 0);
-- Tabelle bleibt ohne Schreibrecht
do $$ begin
  begin
    update posteingang set erledigt_am = null where id = pg_temp.i('a_sys');
    perform pg_temp.fall('Büro A: direktes UPDATE gesperrt', false);
  exception when insufficient_privilege then
    perform pg_temp.fall('Büro A: direktes UPDATE gesperrt', true);
  end;
end $$;
reset role;

select pg_temp.fall('Büro A: erledigt_von = Büro A, Zeit gesetzt',
  (select erledigt_von = (select id from auth.users where email = 'buero@testbau-a.test') and erledigt_am is not null
     from posteingang where id = pg_temp.i('a_buero')));
select pg_temp.fall('Büro A: Bündel abgeschlossen (buendel = null)', (select buendel is null from posteingang where id = pg_temp.i('a_buero2')));
select pg_temp.fall('Firma B unberührt', (select erledigt_am is null and erledigt_von is null from posteingang where id = pg_temp.i('b_buero')));
select pg_temp.fall('System-Erledigung unberührt', (select erledigt_am is not null and erledigt_von is null from posteingang where id = pg_temp.i('a_sys')));

-- ── Büro Firma B ──────────────────────────────────────────────────────────────────────────────
select pg_temp.als('buero@testbau-b.test');
set local role authenticated;
select pg_temp.fall('Büro B: Eintrag von Firma A erledigen → 0', posteingang_erledigen(array[pg_temp.i('a_buero3'), pg_temp.i('a_team')]) = 0);
select pg_temp.fall('Büro B: Erledigung von Firma A zurücknehmen → false', posteingang_wieder_offen(pg_temp.i('a_buero')) = false);
select pg_temp.fall('Büro B: eigener Eintrag → 1', posteingang_erledigen(array[pg_temp.i('b_buero')]) = 1);
select pg_temp.fall('Büro B: eigener Eintrag zurück → true', posteingang_wieder_offen(pg_temp.i('b_buero')) = true);
reset role;
select pg_temp.fall('Firma A nach Büro B unverändert',
  (select erledigt_am is null from posteingang where id = pg_temp.i('a_buero3'))
  and (select erledigt_am is not null from posteingang where id = pg_temp.i('a_buero'))
  and (select erledigt_am is null from posteingang where id = pg_temp.i('a_team')));
select pg_temp.fall('Firma B nach Rückgängig wieder offen', (select erledigt_am is null and erledigt_von is null from posteingang where id = pg_temp.i('b_buero')));

-- ── Chefmonteur Firma A ───────────────────────────────────────────────────────────────────────
select pg_temp.als('chef@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Chef A: eigenes Team + anderes Team + Büro-Eintrag → nur 1',
  posteingang_erledigen(array[pg_temp.i('a_team'), pg_temp.i('a_team_x'), pg_temp.i('a_buero3')]) = 1);
select pg_temp.fall('Chef A: Büro-Erledigung zurücknehmen → false (sieht er nicht)', posteingang_wieder_offen(pg_temp.i('a_buero')) = false);
select pg_temp.fall('Chef A: eigenes Team zurück → true', posteingang_wieder_offen(pg_temp.i('a_team')) = true);
select pg_temp.fall('Chef A: Monteur-Eintrag einer anderen Person → 0', posteingang_erledigen(array[pg_temp.i('a_person')]) = 0);
select pg_temp.fall('Chef A: eigenes Team nochmals → 1', posteingang_erledigen(array[pg_temp.i('a_team')]) = 1);
reset role;
select pg_temp.fall('Chef A: anderes Team und Büro unberührt',
  (select erledigt_am is null from posteingang where id = pg_temp.i('a_team_x'))
  and (select erledigt_am is null from posteingang where id = pg_temp.i('a_buero3')));

-- ── Monteur Firma A ───────────────────────────────────────────────────────────────────────────
select pg_temp.als('monteur@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Monteur A: eigener + fremder Personen-Eintrag + Team → nur 1',
  posteingang_erledigen(array[pg_temp.i('a_person'), pg_temp.i('a_person_x'), pg_temp.i('a_team_x')]) = 1);
select pg_temp.fall('Monteur A: Team-Erledigung des Chefs zurücknehmen → false', posteingang_wieder_offen(pg_temp.i('a_team')) = false);
reset role;

-- ── Ohne Anmeldung ────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('request.jwt.claim.sub', '', true);
set local role anon;
do $$ begin
  begin
    perform posteingang_erledigen(array[pg_temp.i('a_buero3')]);
    perform pg_temp.fall('anon: erledigen gesperrt', false);
  exception when insufficient_privilege then perform pg_temp.fall('anon: erledigen gesperrt', true);
  end;
  begin
    perform posteingang_wieder_offen(pg_temp.i('a_buero'));
    perform pg_temp.fall('anon: wieder_offen gesperrt', false);
  exception when insufficient_privilege then perform pg_temp.fall('anon: wieder_offen gesperrt', true);
  end;
end $$;
reset role;
-- authenticated ohne Konto (keine sub): nichts
set local role authenticated;
select pg_temp.fall('authenticated ohne sub → 0 / false',
  posteingang_erledigen(array[pg_temp.i('a_buero3')]) = 0 and posteingang_wieder_offen(pg_temp.i('a_buero')) = false);
reset role;
select pg_temp.fall('Hilfsfunktion posteingang_darf für authenticated gesperrt',
  not has_function_privilege('authenticated', 'posteingang_darf(posteingang)', 'execute'));

-- ── Ergebnis (rollt alles zurück) ─────────────────────────────────────────────────────────────
do $$
declare t text; n int; k int;
begin
  select count(*), count(*) filter (where ok) into n, k from erg;
  select string_agg(format('%s %s', case when ok then 'ok    ' else 'FALSCH' end, fall), E'\n' order by nr) into t from erg;
  raise exception E'ERGEBNIS 0068: % von % ok\n%', k, n, t;
end $$;
