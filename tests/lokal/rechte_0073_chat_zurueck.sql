-- Test zu Migration 0073 (Chat: zurückgezogene Nachricht ganz weg, T-50) — NUR gegen die LOKALE Supabase.
-- Läuft zusammen mit der Migration (zweimal: wiederholbar) in EINER Transaktion und endet mit `raise exception`
-- (Ergebnisliste) → alles wird zurückgerollt, die gemeinsame lokale Datenbank bleibt, wie sie war.
-- Braucht die Testdaten (node tests/lokal/testdaten.mjs).
--
--   ( echo 'begin;'; cat supabase/migrations/0073_chat_zurueckgezogen_weg.sql supabase/migrations/0073_chat_zurueckgezogen_weg.sql \
--       tests/lokal/rechte_0073_chat_zurueck.sql ) | docker exec -i supabase_db_lokal psql -U postgres -d postgres -v ON_ERROR_STOP=1
--
-- Erwartet: «ERGEBNIS 0073: n von n ok» als Fehlermeldung (= zurückgerollt). Steht «FALSCH» darin, ist ein Fall verletzt.

create temp table erg (nr serial, fall text, ok boolean) on commit drop;
grant all on erg to authenticated, anon;
grant all on sequence erg_nr_seq to authenticated, anon;

create or replace function pg_temp.uid(p_mail text) returns uuid language sql as $$ select id from auth.users where email = p_mail $$;
create or replace function pg_temp.als(p_mail text) returns void language plpgsql as $$
declare u uuid;
begin
  select id into u from auth.users where email = p_mail;
  if u is null then raise exception 'Testkonto % fehlt — node tests/lokal/testdaten.mjs', p_mail; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  perform set_config('request.jwt.claim.sub', u::text, true);
end $$;
create or replace function pg_temp.fall(f text, ok boolean) returns void language sql as $$ insert into erg (fall, ok) values (f, coalesce(ok, false)) $$;
-- Posteingang-Bündel der Baustelle A für einen Empfänger ('buero' oder Team-ID)
create or replace function pg_temp.buendel(p_an text) returns jsonb language sql as $$
  select inhalt from posteingang where buendel = 'chat:aaaaaaaa-0000-4000-8000-0000000000b1:' || p_an $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- ── Vorbereitung (als postgres, ohne Sitzung: Absender und Zeit dürfen gesetzt werden) ─────────────────────────
update firma set funk_chat = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
-- Zeiten knapp NACH dem Start der Transaktion (das Bündel entsteht mit now(), wie im Betrieb mit der ersten Nachricht)
insert into chat_nachricht (id, baustelle_id, seite, team_id, absender_konto, absender_name, art, text, datei_pfad, datei_name, erstellt_am, geschrieben_am) values
  ('aaaaaaaa-0073-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000b1', 'buero', null, pg_temp.uid('buero@testbau-a.test'), 'Büro A', 'text', 'Hallo Team', null, null, now() + interval '1 s', now() + interval '1 s');
insert into chat_nachricht (id, baustelle_id, seite, team_id, absender_konto, absender_name, art, text, datei_pfad, datei_name, erstellt_am, geschrieben_am) values
  ('aaaaaaaa-0073-4000-8000-000000000002', 'aaaaaaaa-0000-4000-8000-0000000000b1', 'team', 'aaaaaaaa-0000-4000-8000-0000000000a1', pg_temp.uid('chef@testbau-a.test'), 'Chef A Test', 'text', 'Gerüst steht', null, null, now() + interval '2 s', now() + interval '2 s');
insert into chat_nachricht (id, baustelle_id, seite, team_id, absender_konto, absender_name, art, text, datei_pfad, datei_name, erstellt_am, geschrieben_am) values
  ('aaaaaaaa-0073-4000-8000-000000000003', 'aaaaaaaa-0000-4000-8000-0000000000b1', 'team', 'aaaaaaaa-0000-4000-8000-0000000000a1', pg_temp.uid('chef@testbau-a.test'), 'Chef A Test', 'foto', null,
   'baustellen/aaaaaaaa-0000-4000-8000-0000000000b1/chat/aaaaaaaa-0073-4000-8000-000000000003/x.jpg', 'x.jpg', now() + interval '3 s', now() + interval '3 s');
insert into chat_nachricht (id, baustelle_id, seite, team_id, absender_konto, absender_name, art, text, datei_pfad, datei_name, erstellt_am, geschrieben_am) values
  ('aaaaaaaa-0073-4000-8000-000000000004', 'aaaaaaaa-0000-4000-8000-0000000000b1', 'team', 'aaaaaaaa-0000-4000-8000-0000000000a1', pg_temp.uid('chef@testbau-a.test'), 'Chef A Test', 'text', 'Falsch geschickt', null, null, now() + interval '4 s', now() + interval '4 s');

select pg_temp.fall('Ausgang: Bündel Büro zählt 3, zeigt «Falsch geschickt»',
  (pg_temp.buendel('buero') ->> 'anzahl')::int = 3 and pg_temp.buendel('buero') ->> 'text' = 'Falsch geschickt');
select pg_temp.fall('Ausgang: Bündel Team A1 zählt 1 («Hallo Team»)',
  (pg_temp.buendel('aaaaaaaa-0000-4000-8000-0000000000a1') ->> 'anzahl')::int = 1);

-- ── Chefmonteur zieht den letzten Text zurück ─────────────────────────────────────────────────
select pg_temp.als('chef@testbau-a.test');
set local role authenticated;
do $$ begin
  perform chat_zurueckziehen('aaaaaaaa-0073-4000-8000-000000000001');
  perform pg_temp.fall('Chef: fremde Nachricht (Büro) zurückziehen → 42501', false);
exception when insufficient_privilege then
  perform pg_temp.fall('Chef: fremde Nachricht (Büro) zurückziehen → 42501', true);
end $$;
select pg_temp.fall('Chef: eigenen Text zurückziehen geht', chat_zurueckziehen('aaaaaaaa-0073-4000-8000-000000000004') is not null);
select pg_temp.fall('Chef: zweimal zurückziehen bleibt still', chat_zurueckziehen('aaaaaaaa-0073-4000-8000-000000000004') is not null);
select pg_temp.fall('Chef-Liste: Vorschau = das Foto davor, nicht «zurückgezogen»; ungelesen 1 (Büro)', exists (
  select 1 from chat_uebersicht('aaaaaaaa-0000-4000-8000-0000000000a1') u
   where u.baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' and u.letzte_art = 'foto' and u.letzte_von = 'Team A1'
     and u.letzte_zurueck = false and u.ungelesen = 1 and u.nachrichten = 3));
reset role;

-- ── Büro sieht die Liste ─────────────────────────────────────────────────────────────────────
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Büro-Liste nach Text weg: Vorschau = Foto vom Team, ungelesen 2, nachrichten 3', exists (
  select 1 from chat_uebersicht() u
   where u.baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' and u.letzte_art = 'foto' and u.letzte_text = 'x.jpg'
     and u.letzte_von = 'Team A1' and u.letzte_seite = 'team' and u.letzte_zurueck = false and u.ungelesen = 2 and u.nachrichten = 3));
reset role;
select pg_temp.fall('Bündel Büro: zählt 2, letzte Zeile «Foto» von Team A1',
  (pg_temp.buendel('buero') ->> 'anzahl')::int = 2 and pg_temp.buendel('buero') ->> 'text' = 'Foto'
  and pg_temp.buendel('buero') ->> 'von' = 'Team A1' and pg_temp.buendel('buero') ->> 'nachricht_art' = 'foto');

-- ── Foto zurück, dann den ersten Text ─────────────────────────────────────────────────────────
select pg_temp.als('chef@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Chef: eigenes Foto zurückziehen geht', chat_zurueckziehen('aaaaaaaa-0073-4000-8000-000000000003') is not null);
reset role;
select pg_temp.fall('Bündel Büro: zählt 1, zeigt «Gerüst steht»',
  (pg_temp.buendel('buero') ->> 'anzahl')::int = 1 and pg_temp.buendel('buero') ->> 'text' = 'Gerüst steht'
  and pg_temp.buendel('buero') ->> 'nachricht_art' = 'text');
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Büro-Liste: Vorschau «Gerüst steht», ungelesen 1', exists (
  select 1 from chat_uebersicht() u
   where u.baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' and u.letzte_text = 'Gerüst steht' and u.ungelesen = 1 and u.nachrichten = 2));
reset role;

select pg_temp.als('chef@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Chef: letzten eigenen Text zurückziehen geht', chat_zurueckziehen('aaaaaaaa-0073-4000-8000-000000000002') is not null);
reset role;
select pg_temp.fall('Bündel Büro: nichts mehr übrig → Eintrag weg', pg_temp.buendel('buero') is null);
select pg_temp.fall('Bündel Team A1 unverändert (1, «Hallo Team»)',
  (pg_temp.buendel('aaaaaaaa-0000-4000-8000-0000000000a1') ->> 'anzahl')::int = 1
  and pg_temp.buendel('aaaaaaaa-0000-4000-8000-0000000000a1') ->> 'text' = 'Hallo Team');
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Büro-Liste: Vorschau = eigene Nachricht «Hallo Team», ungelesen 0', exists (
  select 1 from chat_uebersicht() u
   where u.baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' and u.letzte_text = 'Hallo Team' and u.letzte_seite = 'buero'
     and u.ungelesen = 0 and u.nachrichten = 1));

-- ── Büro zieht seine (einzige sichtbare) Nachricht zurück → kein Gespräch mehr ────────────────
select pg_temp.fall('Büro: eigene Nachricht zurückziehen geht', chat_zurueckziehen('aaaaaaaa-0073-4000-8000-000000000001') is not null);
select pg_temp.fall('Büro-Liste: alles zurückgezogen → letzte_am leer, 0 Nachrichten (eingeplant bleibt sie drin)', exists (
  select 1 from chat_uebersicht() u
   where u.baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' and u.letzte_am is null and u.letzte_text is null
     and u.letzte_zurueck = false and u.nachrichten = 0 and u.ungelesen = 0));
reset role;
select pg_temp.fall('Bündel Team A1: nichts mehr übrig → Eintrag weg', pg_temp.buendel('aaaaaaaa-0000-4000-8000-0000000000a1') is null);
select pg_temp.fall('Belege bleiben: alle 4 Zeilen noch da, alle mit zurueckgezogen_am',
  (select count(*) from chat_nachricht where id::text like 'aaaaaaaa-0073-%' and zurueckgezogen_am is not null) = 4);

-- ── Monteur und fremde Firma sehen weiterhin nichts ──────────────────────────────────────────
select pg_temp.als('monteur@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Monteur: Liste leer', not exists (select 1 from chat_uebersicht()) and not exists (select 1 from chat_uebersicht('aaaaaaaa-0000-4000-8000-0000000000a1')));
reset role;
select pg_temp.als('buero@testbau-b.test');
set local role authenticated;
select pg_temp.fall('Büro B: Baustelle A nicht in der Liste', not exists (select 1 from chat_uebersicht() u where u.baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1'));
reset role;

-- ── Rechte wie 0066 ──────────────────────────────────────────────────────────────────────────
select pg_temp.fall('Rechte: chat_uebersicht nur authenticated',
  has_function_privilege('authenticated', 'chat_uebersicht(uuid)', 'execute') and not has_function_privilege('anon', 'chat_uebersicht(uuid)', 'execute'));
select pg_temp.fall('Rechte: chat_zurueckziehen nur authenticated',
  has_function_privilege('authenticated', 'chat_zurueckziehen(uuid)', 'execute') and not has_function_privilege('anon', 'chat_zurueckziehen(uuid)', 'execute'));
select pg_temp.fall('Rechte: chat_posteingang_zurueck für niemanden',
  not has_function_privilege('authenticated', 'chat_posteingang_zurueck(uuid)', 'execute') and not has_function_privilege('anon', 'chat_posteingang_zurueck(uuid)', 'execute'));
select pg_temp.fall('Rückgabe von chat_uebersicht unverändert (14 Spalten, letzte_zurueck da)',
  (select count(*) from information_schema.parameters p join information_schema.routines r on r.specific_name = p.specific_name
    where r.routine_name = 'chat_uebersicht' and p.parameter_mode = 'OUT') = 14);

-- ── Ergebnis (rollt alles zurück) ────────────────────────────────────────────────────────────
do $$
declare t text; n int; g int;
begin
  select count(*), count(*) filter (where erg.ok) into n, g from erg;
  select string_agg(nr || ' ' || case when ok then 'ok    ' else 'FALSCH' end || ' ' || fall, E'\n' order by nr) into t from erg;
  raise exception E'ERGEBNIS 0073: % von % ok\n%', g, n, t;
end $$;
