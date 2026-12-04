-- Rechte- und Verhaltenstest zu Migration 0069 (Zusatzauftrag über mehrere Tage, T-25) — NUR gegen die LOKALE Supabase.
-- Läuft zusammen mit der Migration (zweimal: wiederholbar) in EINER Transaktion und endet mit `raise exception`
-- (Ergebnisliste) → alles wird zurückgerollt, die gemeinsame lokale Datenbank bleibt, wie sie war.
-- Braucht die Testdaten (node tests/lokal/testdaten.mjs).
--
--   ( echo 'begin;'; cat supabase/migrations/0069_zusatzauftrag_bis.sql supabase/migrations/0069_zusatzauftrag_bis.sql \
--       tests/lokal/rechte_0069_zusatzauftrag_bis.sql ) | docker exec -i supabase_db_lokal psql -U postgres -d postgres -v ON_ERROR_STOP=1
--
-- Erwartet: «ERGEBNIS 0069: n von n ok» als Fehlermeldung (= zurückgerollt). Steht «FALSCH» darin, ist ein Fall verletzt.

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
-- Heute in Zürich ± n Tage
create or replace function pg_temp.tag(n int) returns date language sql as $$ select (now() at time zone 'Europe/Zurich')::date + n $$;
grant execute on all functions in schema pg_temp to authenticated, anon;
-- Kennungen der über nachtrag_anlegen angelegten Aufträge (eigene Anweisung: dieselbe Anweisung sähe die neue Zeile nicht)
create temp table nid (n text primary key, id uuid) on commit drop;
grant all on nid to authenticated, anon;

-- Feste Testaufträge (erfundene Kennungen) — Firma A, Baustelle A; Firma B, Baustelle B
insert into zusatzauftrag (id, client_uuid, baustelle_id, besteller_name, kanal, taetigkeit, geplant_fuer, geplant_bis, status, firma_id) values
  ('aaaaaaaa-0069-4000-8000-000000000001', 'aaaaaaaa-0069-4000-8000-0000000000c1', 'aaaaaaaa-0000-4000-8000-0000000000b1', 'T-25 läuft noch', 'telefon', 'versetzen', pg_temp.tag(-3), pg_temp.tag(1), 'offen', 'aaaaaaaa-0000-4000-8000-000000000001'),
  ('aaaaaaaa-0069-4000-8000-000000000002', 'aaaaaaaa-0069-4000-8000-0000000000c2', 'aaaaaaaa-0000-4000-8000-0000000000b1', 'T-25 vorbei', 'telefon', 'versetzen', pg_temp.tag(-3), pg_temp.tag(-1), 'offen', 'aaaaaaaa-0000-4000-8000-000000000001'),
  ('aaaaaaaa-0069-4000-8000-000000000003', 'aaaaaaaa-0069-4000-8000-0000000000c3', 'aaaaaaaa-0000-4000-8000-0000000000b1', 'T-25 ein Tag', 'telefon', 'versetzen', pg_temp.tag(-3), null, 'offen', 'aaaaaaaa-0000-4000-8000-000000000001'),
  ('bbbbbbbb-0069-4000-8000-000000000001', 'bbbbbbbb-0069-4000-8000-0000000000c1', 'bbbbbbbb-0000-4000-8000-0000000000b1', 'T-25 Firma B', 'telefon', 'versetzen', pg_temp.tag(2), pg_temp.tag(4), 'offen', 'bbbbbbbb-0000-4000-8000-000000000001');
-- Nachtrag für Firma A einschalten (nur in dieser Transaktion)
update firma set funk_nachtrag = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';

-- ── Schema ────────────────────────────────────────────────────────────────────────────────────
select pg_temp.fall('Spalte zusatzauftrag.geplant_bis (date, null erlaubt)',
  exists (select 1 from information_schema.columns where table_name = 'zusatzauftrag' and column_name = 'geplant_bis' and data_type = 'date' and is_nullable = 'YES'));
select pg_temp.fall('Sicht liefert geplant_bis als letzte Spalte',
  (select column_name from information_schema.columns where table_name = 'zusatzauftrag_stand' order by ordinal_position desc limit 1) = 'geplant_bis');
select pg_temp.fall('Sicht bleibt security_invoker',
  (select reloptions::text like '%security_invoker=true%' from pg_class where relname = 'zusatzauftrag_stand'));
select pg_temp.fall('nachtrag_anlegen: genau eine Fassung (die alte mit 9 Parametern ist weg)',
  (select count(*) from pg_proc where proname = 'nachtrag_anlegen') = 1
  and (select pronargs from pg_proc where proname = 'nachtrag_anlegen') = 10);
select pg_temp.fall('nachtrag_anlegen: anon darf nicht, authenticated darf',
  not has_function_privilege('anon', 'nachtrag_anlegen(uuid,uuid,text,text,text,text,date,text,text,date)', 'execute')
  and has_function_privilege('authenticated', 'nachtrag_anlegen(uuid,uuid,text,text,text,text,date,text,text,date)', 'execute'));

-- ── Prüfregel (als postgres, gilt für alle) ───────────────────────────────────────────────────
do $$ begin
  begin
    update zusatzauftrag set geplant_bis = geplant_fuer - 1 where id = 'aaaaaaaa-0069-4000-8000-000000000003';
    perform pg_temp.fall('Regel: bis vor von abgelehnt', false);
  exception when check_violation then perform pg_temp.fall('Regel: bis vor von abgelehnt', true);
  end;
  begin
    insert into zusatzauftrag (client_uuid, baustelle_id, besteller_name, kanal, taetigkeit, geplant_fuer, geplant_bis, status, firma_id)
    values (gen_random_uuid(), 'aaaaaaaa-0000-4000-8000-0000000000b1', 'x', 'telefon', 'versetzen', null, pg_temp.tag(2), 'offen', 'aaaaaaaa-0000-4000-8000-000000000001');
    perform pg_temp.fall('Regel: bis ohne von abgelehnt', false);
  exception when check_violation then perform pg_temp.fall('Regel: bis ohne von abgelehnt', true);
  end;
  begin
    update zusatzauftrag set geplant_fuer = null where id = 'aaaaaaaa-0069-4000-8000-000000000001';
    perform pg_temp.fall('Regel: von leeren, während bis steht, abgelehnt', false);
  exception when check_violation then perform pg_temp.fall('Regel: von leeren, während bis steht, abgelehnt', true);
  end;
end $$;

-- ── «ohne Meldung» erst nach dem letzten Tag ─────────────────────────────────────────────────
select pg_temp.fall('ohne_meldung: Zeitraum läuft noch (bis morgen) → nein',
  (select not ohne_meldung from zusatzauftrag_stand where id = 'aaaaaaaa-0069-4000-8000-000000000001'));
select pg_temp.fall('ohne_meldung: Zeitraum vorbei (bis gestern) → ja',
  (select ohne_meldung from zusatzauftrag_stand where id = 'aaaaaaaa-0069-4000-8000-000000000002'));
select pg_temp.fall('ohne_meldung: ein Tag vorbei (wie bisher) → ja',
  (select ohne_meldung from zusatzauftrag_stand where id = 'aaaaaaaa-0069-4000-8000-000000000003'));
select pg_temp.fall('Stand unverändert «bestellt»',
  (select bool_and(stand = 'bestellt') from zusatzauftrag_stand where id::text like 'aaaaaaaa-0069-%'));

-- ── Büro Firma A ─────────────────────────────────────────────────────────────────────────────
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Büro A: sieht geplant_bis in der Sicht',
  (select geplant_bis = pg_temp.tag(1) from zusatzauftrag_stand where id = 'aaaaaaaa-0069-4000-8000-000000000001'));
select pg_temp.fall('Büro A: sieht Firma B nicht',
  not exists (select 1 from zusatzauftrag_stand where id = 'bbbbbbbb-0069-4000-8000-000000000001'));
with u as (update zusatzauftrag set geplant_bis = pg_temp.tag(2) where id = 'aaaaaaaa-0069-4000-8000-000000000003' returning 1)
select pg_temp.fall('Büro A: «bis» an eigenem Auftrag setzen → 1 Zeile', (select count(*) from u) = 1);
with u as (insert into zusatzauftrag (client_uuid, baustelle_id, besteller_name, kanal, taetigkeit, geplant_fuer, geplant_bis, status)
           values ('aaaaaaaa-0069-4000-8000-0000000000c9', 'aaaaaaaa-0000-4000-8000-0000000000b1', 'Warteschlange', 'telefon', 'versetzen', pg_temp.tag(5), pg_temp.tag(9), 'offen') returning firma_id)
select pg_temp.fall('Büro A: neuer Auftrag mit von–bis (wie die Warteschlange) → eigene Firma', (select firma_id from u) = 'aaaaaaaa-0000-4000-8000-000000000001');
with u as (update zusatzauftrag set geplant_bis = pg_temp.tag(9) where id = 'bbbbbbbb-0069-4000-8000-000000000001' returning 1)
select pg_temp.fall('Büro A: Auftrag von Firma B ändern → 0 Zeilen', (select count(*) from u) = 0);
-- Nachtrag mit Zeitraum
insert into nid select 'd1', nachtrag_anlegen(
     'aaaaaaaa-0069-4000-8000-0000000000d1', 'aaaaaaaa-0000-4000-8000-0000000000b1', 'M. Huber', null, 'telefon', 'versetzen',
     pg_temp.tag(3), 'Gerüst Ostseite verlängern', 'kunde@testbau-a.test', pg_temp.tag(6));
insert into nid select 'd2', nachtrag_anlegen(
     'aaaaaaaa-0069-4000-8000-0000000000d2', 'aaaaaaaa-0000-4000-8000-0000000000b1', 'M. Huber', null, 'telefon', 'versetzen',
     pg_temp.tag(3), 'Ein Tag', 'kunde@testbau-a.test', pg_temp.tag(3));
insert into nid select 'd3', nachtrag_anlegen(
     p_client_uuid => 'aaaaaaaa-0069-4000-8000-0000000000d3', p_baustelle => 'aaaaaaaa-0000-4000-8000-0000000000b1',
     p_besteller => 'M. Huber', p_besteller_rolle => null, p_kanal => 'telefon', p_taetigkeit => 'versetzen',
     p_geplant => pg_temp.tag(3), p_text => 'Alte App', p_email => 'kunde@testbau-a.test');
insert into nid select 'd1b', nachtrag_anlegen(
     'aaaaaaaa-0069-4000-8000-0000000000d1', 'aaaaaaaa-0000-4000-8000-0000000000b1', 'M. Huber', null, 'telefon', 'versetzen',
     pg_temp.tag(3), 'Gerüst Ostseite verlängern', 'kunde@testbau-a.test', pg_temp.tag(6));
select pg_temp.fall('Büro A: nachtrag_anlegen mit von–bis',
  (select z.geplant_fuer = pg_temp.tag(3) and z.geplant_bis = pg_temp.tag(6) from zusatzauftrag z join nid on nid.id = z.id and nid.n = 'd1'));
select pg_temp.fall('Büro A: nachtrag_anlegen bis = von → ein Tag (null)',
  (select z.geplant_bis is null and z.geplant_fuer = pg_temp.tag(3) from zusatzauftrag z join nid on nid.id = z.id and nid.n = 'd2'));
select pg_temp.fall('Büro A: nachtrag_anlegen wie die alte App (ohne p_geplant_bis, benannt) → ein Tag',
  (select z.geplant_bis is null from zusatzauftrag z join nid on nid.id = z.id and nid.n = 'd3'));
select pg_temp.fall('Büro A: nachtrag_anlegen zweimal (gleiche client_uuid) → derselbe Auftrag',
  (select id from nid where n = 'd1') = (select id from nid where n = 'd1b'));
do $$ begin
  begin
    perform nachtrag_anlegen('aaaaaaaa-0069-4000-8000-0000000000d4', 'aaaaaaaa-0000-4000-8000-0000000000b1', 'M. Huber', null, 'telefon', 'versetzen',
      pg_temp.tag(3), 'Falsch', 'kunde@testbau-a.test', pg_temp.tag(1));
    perform pg_temp.fall('Büro A: nachtrag_anlegen bis vor von → 22023', false);
  exception when sqlstate '22023' then perform pg_temp.fall('Büro A: nachtrag_anlegen bis vor von → 22023', true);
  end;
  begin
    perform nachtrag_anlegen('aaaaaaaa-0069-4000-8000-0000000000d5', 'aaaaaaaa-0000-4000-8000-0000000000b1', 'M. Huber', null, 'telefon', 'versetzen',
      null, 'Ohne von', 'kunde@testbau-a.test', pg_temp.tag(1));
    perform pg_temp.fall('Büro A: nachtrag_anlegen bis ohne von → 22023', false);
  exception when sqlstate '22023' then perform pg_temp.fall('Büro A: nachtrag_anlegen bis ohne von → 22023', true);
  end;
end $$;
select pg_temp.fall('Büro A: Nachtrag mit Zeitraum wartet auf Unterschrift, ohne_meldung nein',
  (select stand = 'wartet_unterschrift' and not ohne_meldung and geplant_bis = pg_temp.tag(6)
     from zusatzauftrag_stand where client_uuid = 'aaaaaaaa-0069-4000-8000-0000000000d1'));
reset role;

-- Nach der Unterschrift bleibt der Termin (auch «bis») planbar; der Text nicht
update nachtrag set versendet_am = now() - interval '1 hour', unterschrieben_am = now(), unterschrieben_von = 'M. Huber',
       unterschrift_pfad = 'nachtraege/' || zusatzauftrag_id || '/unterschrift-t25.png'
 where zusatzauftrag_id = (select id from zusatzauftrag where client_uuid = 'aaaaaaaa-0069-4000-8000-0000000000d1');
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
with u as (update zusatzauftrag set geplant_bis = pg_temp.tag(8) where client_uuid = 'aaaaaaaa-0069-4000-8000-0000000000d1' returning 1)
select pg_temp.fall('Büro A: nach der Unterschrift «bis» verschieben → erlaubt', (select count(*) from u) = 1);
do $$ begin
  begin
    update zusatzauftrag set notiz = 'anders' where client_uuid = 'aaaaaaaa-0069-4000-8000-0000000000d1';
    perform pg_temp.fall('Büro A: nach der Unterschrift Text ändern → gesperrt (wie 0063)', false);
  exception when sqlstate 'P0001' then perform pg_temp.fall('Büro A: nach der Unterschrift Text ändern → gesperrt (wie 0063)', true);
  end;
end $$;
reset role;

-- ── Chefmonteur und Monteur Firma A: lesen ja, schreiben nein (Regeln von zusatzauftrag unverändert) ──
select pg_temp.als('chef@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Chef A: liest geplant_bis in der Sicht',
  (select geplant_bis = pg_temp.tag(1) from zusatzauftrag_stand where id = 'aaaaaaaa-0069-4000-8000-000000000001'));
with u as (update zusatzauftrag set geplant_bis = pg_temp.tag(3) where id = 'aaaaaaaa-0069-4000-8000-000000000001' returning 1)
select pg_temp.fall('Chef A: «bis» ändern → 0 Zeilen', (select count(*) from u) = 0);
do $$ begin
  begin
    perform nachtrag_anlegen('aaaaaaaa-0069-4000-8000-0000000000d6', 'aaaaaaaa-0000-4000-8000-0000000000b1', 'M. Huber', null, 'telefon', 'versetzen',
      pg_temp.tag(3), 'Chef', 'kunde@testbau-a.test', pg_temp.tag(4));
    perform pg_temp.fall('Chef A: nachtrag_anlegen → 42501', false);
  exception when insufficient_privilege then perform pg_temp.fall('Chef A: nachtrag_anlegen → 42501', true);
  end;
end $$;
reset role;
select pg_temp.als('monteur@testbau-a.test');
set local role authenticated;
with u as (update zusatzauftrag set geplant_bis = null where id = 'aaaaaaaa-0069-4000-8000-000000000001' returning 1)
select pg_temp.fall('Monteur A: «bis» ändern → 0 Zeilen', (select count(*) from u) = 0);
reset role;

-- ── Büro Firma B ─────────────────────────────────────────────────────────────────────────────
select pg_temp.als('buero@testbau-b.test');
set local role authenticated;
select pg_temp.fall('Büro B: sieht eigenen Zeitraum, nicht den von A',
  (select count(*) from zusatzauftrag_stand where id::text like '%-0069-%') = 1
  and (select geplant_bis = pg_temp.tag(4) from zusatzauftrag_stand where id = 'bbbbbbbb-0069-4000-8000-000000000001'));
with u as (update zusatzauftrag set geplant_bis = null where id = 'aaaaaaaa-0069-4000-8000-000000000001' returning 1)
select pg_temp.fall('Büro B: Auftrag von A ändern → 0 Zeilen', (select count(*) from u) = 0);
reset role;
select pg_temp.fall('Firma A nach Chef, Monteur, Büro B unverändert (bis = morgen)',
  (select geplant_bis = pg_temp.tag(1) from zusatzauftrag where id = 'aaaaaaaa-0069-4000-8000-000000000001'));

-- ── Ohne Anmeldung ────────────────────────────────────────────────────────────────────────────
select set_config('request.jwt.claims', '{"role":"anon"}', true), set_config('request.jwt.claim.sub', '', true);
set local role anon;
-- Wie vor 0069: anon hat (Standardrechte von Supabase) ein Leserecht auf die Sicht, die Regeln der Tabelle liefern nichts
do $$ begin
  begin
    perform pg_temp.fall('anon: sieht keinen Auftrag', (select count(*) from zusatzauftrag_stand) = 0);
  exception when insufficient_privilege then perform pg_temp.fall('anon: sieht keinen Auftrag', true);
  end;
end $$;
reset role;

-- ── Ergebnis (rollt alles zurück) ─────────────────────────────────────────────────────────────
do $$
declare t text; n int; k int;
begin
  select count(*), count(*) filter (where ok) into n, k from erg;
  select string_agg(format('%s %s', case when ok then 'ok    ' else 'FALSCH' end, fall), E'\n' order by nr) into t from erg;
  raise exception E'ERGEBNIS 0069: % von % ok\n%', k, n, t;
end $$;
