-- Rechte- und Verhaltenstest zu Migration 0076 (Bautagebuch, T-69) — NUR gegen die LOKALE Supabase.
-- Läuft zusammen mit der Migration in EINER Transaktion und endet mit `raise exception` (Ergebnisliste) → alles wird
-- zurückgerollt, die gemeinsame lokale Datenbank bleibt, wie sie war. Braucht die Testdaten (node tests/lokal/testdaten.mjs)
-- und das Büro der Demo-Firma We-Plan (buero@we-plan.test).
--
-- Vorspann: Spalte und Tabelle werden zuerst entfernt, damit der «erste Lauf» geprüft wird (Demo-Firmen an, sonst aus);
-- danach läuft die Migration ein zweites Mal (wiederholbar, lässt umgestellte Schalter stehen).
--
--   ( echo 'begin;'; echo 'alter table firma drop column if exists funk_bautagebuch; drop table if exists baustelle_wetter;'; \
--     cat supabase/migrations/0076_funk_bautagebuch.sql; \
--     sed '/@MIGRATION_0076@/r supabase/migrations/0076_funk_bautagebuch.sql' tests/lokal/rechte_0076_bautagebuch.sql ) \
--     | docker exec -i supabase_db_lokal psql -U postgres -d postgres -v ON_ERROR_STOP=1
--
-- Erwartet: «ERGEBNIS 0076: n von n ok» als Fehlermeldung (= zurückgerollt). Steht «FALSCH» darin, ist ein Fall verletzt.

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
create or replace function pg_temp.an(p_firma uuid) returns boolean language sql as $$ select funk_bautagebuch from firma where id = p_firma $$;
-- Ruft bautagebuch_daten und gibt den Fehlercode zurück ('ok' = kein Fehler)
create or replace function pg_temp.code(p_b uuid, p_von date, p_bis date) returns text language plpgsql as $$
begin
  perform bautagebuch_daten(p_b, p_von, p_bis);
  return 'ok';
exception when others then return sqlstate;
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

-- Feste Kennungen der Testdaten (tests/lokal/testdaten.mjs)
-- Firma A aaaaaaaa-…-000000000001, Baustelle A …0000000000b1 · Firma B bbbbbbbb-…, Baustelle B …0000000000b1

-- ── Erster Lauf ───────────────────────────────────────────────────────────────────────────────
select pg_temp.fall('Spalte firma.funk_bautagebuch (boolean, nicht leer, Standard aus)',
  exists (select 1 from information_schema.columns where table_name = 'firma' and column_name = 'funk_bautagebuch'
           and data_type = 'boolean' and is_nullable = 'NO' and column_default = 'false'));
select pg_temp.fall('erster Lauf: alle Demo-Firmen an', not exists (select 1 from firma where ist_demo and not funk_bautagebuch)
  and exists (select 1 from firma where ist_demo));
select pg_temp.fall('erster Lauf: echte Firmen aus (Gerüst GmbH, Testbau A/B)',
  not exists (select 1 from firma where funk_bautagebuch and not ist_demo));
select pg_temp.fall('Tabelle baustelle_wetter mit RLS', (select relrowsecurity from pg_class where oid = 'baustelle_wetter'::regclass));

-- ── Zweiter Lauf lässt umgestellte Schalter stehen ────────────────────────────────────────────
update firma set funk_bautagebuch = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
update firma set funk_bautagebuch = false where name = 'We-Plan';
-- @MIGRATION_0076@ (zweiter Lauf: der Aufruf unten fügt die Migration hier ein)
select pg_temp.fall('zweiter Lauf: Firma A bleibt an', pg_temp.an('aaaaaaaa-0000-4000-8000-000000000001'));
select pg_temp.fall('zweiter Lauf: We-Plan bleibt aus (von Hand umgestellt)', not (select funk_bautagebuch from firma where name = 'We-Plan'));
update firma set funk_bautagebuch = true where name = 'We-Plan';
select pg_temp.fall('Schutz-Auslöser firma_schutz aktiv',
  exists (select 1 from pg_trigger where tgname = 'firma_schutz' and tgrelid = 'firma'::regclass and tgenabled = 'O'));

-- ── Schalter: echte Firma nur PureFlow, Demo-Firma auch das Büro ──────────────────────────────
update firma set ist_demo = false where id in ('aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001');
update firma set funk_bautagebuch = false where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
do $$ begin
  begin
    update firma set funk_bautagebuch = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
    perform pg_temp.fall('Büro echte Firma: einschalten abgelehnt (42501)', false);
  exception when insufficient_privilege then perform pg_temp.fall('Büro echte Firma: einschalten abgelehnt (42501)', true);
  end;
end $$;
reset role;
select pg_temp.fall('Büro echte Firma: Schalter bleibt aus', not pg_temp.an('aaaaaaaa-0000-4000-8000-000000000001'));

select pg_temp.als('buero@we-plan.test');
set local role authenticated;
do $$ declare n int; begin
  update firma set funk_bautagebuch = false where name = 'We-Plan';
  get diagnostics n = row_count;
  perform pg_temp.fall('Demo-Büro (We-Plan): ausschalten erlaubt', n = 1);
  update firma set funk_bautagebuch = true where name = 'We-Plan';
  get diagnostics n = row_count;
  perform pg_temp.fall('Demo-Büro (We-Plan): wieder einschalten erlaubt', n = 1);
exception when others then perform pg_temp.fall('Demo-Büro (We-Plan): umschalten erlaubt — ' || sqlerrm, false);
end $$;
reset role;

select pg_temp.als('chef@testbau-a.test');
set local role authenticated;
do $$ declare n int; begin
  update firma set funk_bautagebuch = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
  get diagnostics n = row_count;
  perform pg_temp.fall('Chefmonteur: Schalter nicht geändert', n = 0);
exception when insufficient_privilege then perform pg_temp.fall('Chefmonteur: Schalter nicht geändert', true);
end $$;
reset role;

-- ── Lesen: nur Büro, nur eigene Firma, nur mit Schalter ───────────────────────────────────────
update firma set funk_bautagebuch = true where id in ('aaaaaaaa-0000-4000-8000-000000000001', 'bbbbbbbb-0000-4000-8000-000000000001');

select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Büro A: eigene Baustelle → Daten', pg_temp.code('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 60, current_date) = 'ok');
select pg_temp.fall('Büro A: die Meldung der Testdaten ist dabei',
  jsonb_array_length(bautagebuch_daten('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 400, current_date + 30) -> 'meldungen') >= 1);
select pg_temp.fall('Büro A: Zeiten je Person mit Name und Minuten (Integer)',
  (select bool_and((z ->> 'normal_min') ~ '^\d+$' and z ? 'name')
     from jsonb_array_elements(bautagebuch_daten('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 400, current_date + 30) -> 'meldungen') m,
          jsonb_array_elements(m -> 'zeiten') z));
select pg_temp.fall('Büro A (Regie): Regierapport dabei, aber ohne Betrag',
  jsonb_array_length(bautagebuch_daten('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 400, current_date + 30) -> 'regie') >= 1
  and bautagebuch_daten('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 400, current_date + 30)::text !~* 'betrag|rappen|ansatz|token|kunde_email');
select pg_temp.fall('Büro A: fremde Baustelle (Firma B) → RPB02', pg_temp.code('bbbbbbbb-0000-4000-8000-0000000000b1', current_date - 60, current_date) = 'RPB02');
select pg_temp.fall('Büro A: unbekannte Baustelle → RPB02', pg_temp.code(gen_random_uuid(), current_date - 60, current_date) = 'RPB02');
select pg_temp.fall('Büro A: bis vor von → RPB03', pg_temp.code('aaaaaaaa-0000-4000-8000-0000000000b1', current_date, current_date - 1) = 'RPB03');
select pg_temp.fall('Büro A: mehr als drei Jahre → RPB03', pg_temp.code('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 1200, current_date) = 'RPB03');
select pg_temp.fall('Büro A: Zeitraum ohne Meldungen → leere Listen, kein Fehler',
  jsonb_array_length(bautagebuch_daten('aaaaaaaa-0000-4000-8000-0000000000b1', date '2020-01-01', date '2020-01-31') -> 'meldungen') = 0);
reset role;

select pg_temp.als('buero@testbau-b.test');
set local role authenticated;
select pg_temp.fall('Büro B: Baustelle von A → RPB02', pg_temp.code('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 60, current_date) = 'RPB02');
reset role;

-- ── Fotos nur aus dem Ordner der eigenen Zeile (E-86, wie `pfadPasst`) ───────────────────────────
-- Pfade, die auf eine andere Meldung / einen anderen Rapport (z. B. einer anderen Baustelle) zeigen, dürfen nicht erscheinen
insert into foto (id, tagesmeldung_id, pfad) values
  (gen_random_uuid(), 'aaaaaaaa-0000-4000-8000-0000000000d1', 'fotos/' || gen_random_uuid() || '/fremd-meldung.jpg'),
  (gen_random_uuid(), 'aaaaaaaa-0000-4000-8000-0000000000d1', 'fotos/aaaaaaaa-0000-4000-8000-0000000000f1/../../fotos/x/fremd-punkte.jpg');
insert into foto (id, regierapport_id, pfad) values
  (gen_random_uuid(), 'aaaaaaaa-0000-4000-8000-000000000091', 'fotos/rapport/' || gen_random_uuid() || '/fremd-rapport.jpg'),
  (gen_random_uuid(), 'aaaaaaaa-0000-4000-8000-000000000091', 'fotos/rapport/aaaaaaaa-0000-4000-8000-000000000091/eigen-rapport.jpg');
update tagesmeldung set foto_pfad = 'fotos/' || gen_random_uuid() || '/fremd-alt.jpg' where id = 'aaaaaaaa-0000-4000-8000-0000000000d1';
-- Regie-Foto im Ordner der verknüpften Meldung — aber die Meldung gehört zu einer anderen Baustelle derselben Firma
-- (Abschrift von Baustelle A und ihrer Meldung): der Regierapport zeigt kurz auf diese Meldung
insert into baustelle select (jsonb_populate_record(null::baustelle,
  to_jsonb(b) || jsonb_build_object('id', 'aaaaaaaa-0000-4000-8000-0000000000b9', 'konto_nr', coalesce(b.konto_nr::text, '') || '9'))).*
  from baustelle b where b.id = 'aaaaaaaa-0000-4000-8000-0000000000b1';
insert into tagesmeldung select (jsonb_populate_record(null::tagesmeldung,
  to_jsonb(m) || jsonb_build_object('id', 'aaaaaaaa-0000-4000-8000-0000000000d9', 'client_uuid', 'aaaaaaaa-0000-4000-8000-0000000000c9',
                                    'baustelle_id', 'aaaaaaaa-0000-4000-8000-0000000000b9', 'foto_pfad', null))).*
  from tagesmeldung m where m.id = 'aaaaaaaa-0000-4000-8000-0000000000d1';
-- Der Schutz-Auslöser hält den Arbeitstag nach dem Versand fest; für diesen Umbau der Testdaten kurz aus (rollt zurück)
set local session_replication_role = replica;
update regierapport set tagesmeldung_id = 'aaaaaaaa-0000-4000-8000-0000000000d9' where id = 'aaaaaaaa-0000-4000-8000-000000000091';
set local session_replication_role = origin;
insert into foto (id, regierapport_id, pfad) values
  (gen_random_uuid(), 'aaaaaaaa-0000-4000-8000-000000000091', 'fotos/aaaaaaaa-0000-4000-8000-0000000000c9/andere-baustelle.jpg');
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Fotos: Regie-Foto aus dem Ordner einer Meldung einer anderen Baustelle erscheint nicht',
  (bautagebuch_daten('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 400, current_date + 30) -> 'fotos')::text !~ 'andere-baustelle');
reset role;
set local session_replication_role = replica;
update regierapport set tagesmeldung_id = 'aaaaaaaa-0000-4000-8000-0000000000d1' where id = 'aaaaaaaa-0000-4000-8000-000000000091';
set local session_replication_role = origin;
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Fotos: eigenes Meldungs- und Rapportfoto erscheinen',
  (bautagebuch_daten('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 400, current_date + 30) -> 'fotos')::text ~ 'foto-A\.jpg'
  and (bautagebuch_daten('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 400, current_date + 30) -> 'fotos')::text ~ 'eigen-rapport\.jpg');
select pg_temp.fall('Fotos: fremder Pfad (andere Meldung, anderer Rapport, «..», alter foto_pfad) erscheint nicht',
  (bautagebuch_daten('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 400, current_date + 30) -> 'fotos')::text !~ 'fremd');
reset role;
update tagesmeldung set foto_pfad = null where id = 'aaaaaaaa-0000-4000-8000-0000000000d1';

select pg_temp.als('chef@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Chefmonteur A: abgelehnt (42501)', pg_temp.code('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 60, current_date) = '42501');
reset role;
select pg_temp.als('monteur@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Monteur A: abgelehnt (42501)', pg_temp.code('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 60, current_date) = '42501');
reset role;
-- Lagerist (0064): das Monteur-Konto vorübergehend als Lager (die Rolle gibt es nur mit Materialliste)
update firma set funk_material = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';
update benutzer set ansicht = 'lager' where auth_user_id = (select id from auth.users where email = 'monteur@testbau-a.test');
select pg_temp.als('monteur@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Lagerist A: abgelehnt (42501)', pg_temp.code('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 60, current_date) = '42501');
reset role;
update benutzer set ansicht = 'monteur' where auth_user_id = (select id from auth.users where email = 'monteur@testbau-a.test');

-- Kunde = Kundenlink ohne Anmeldung (anon): darf die Funktion gar nicht aufrufen
select set_config('request.jwt.claims', '', true), set_config('request.jwt.claim.sub', '', true);
set local role anon;
select pg_temp.fall('Kunde (anon): kein Aufruf (42501)', pg_temp.code('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 60, current_date) = '42501');
do $$ begin
  perform 1 from baustelle_wetter limit 1;
  perform pg_temp.fall('Kunde (anon): baustelle_wetter gesperrt', false);
exception when insufficient_privilege then perform pg_temp.fall('Kunde (anon): baustelle_wetter gesperrt', true);
end $$;
reset role;

-- Schalter aus → auch das Büro bekommt nichts
update firma set funk_bautagebuch = false where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Büro A, Schalter aus → RPB01', pg_temp.code('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 60, current_date) = 'RPB01');
reset role;
update firma set funk_bautagebuch = true where id = 'aaaaaaaa-0000-4000-8000-000000000001';

-- ── Wetter je Baustelle: echte Firma schreibt nie, Demo-Büro nur Demo-Werte ───────────────────
insert into baustelle_wetter (firma_id, baustelle_id, datum, symbol, tmax, tmin, regen_mm, boe_kmh, quelle)
values ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 3, 6, 9, 4, 14, 88, 'meteoschweiz');
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Büro A: festgehaltenes Wetter im Bautagebuch (Sturm 88 km/h)',
  exists (select 1 from jsonb_array_elements(bautagebuch_daten('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 5, current_date) -> 'wetter') w
           where (w ->> 'boe_kmh')::real = 88 and w ->> 'quelle' = 'meteoschweiz'));
select pg_temp.fall('Büro A: liest eigenes Wetter', (select count(*) from baustelle_wetter where baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1') = 1);
do $$ begin
  insert into baustelle_wetter (baustelle_id, datum, symbol, quelle) values ('aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 4, 1, 'demo');
  perform pg_temp.fall('Büro echte Firma: Wetter schreiben abgelehnt', false);
exception when insufficient_privilege then perform pg_temp.fall('Büro echte Firma: Wetter schreiben abgelehnt', true);
end $$;
do $$ declare n int; begin
  update baustelle_wetter set boe_kmh = 10 where baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1';
  get diagnostics n = row_count;
  perform pg_temp.fall('Büro echte Firma: festgehaltenes Wetter nicht änderbar', n = 0);
  delete from baustelle_wetter where baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1';
  get diagnostics n = row_count;
  perform pg_temp.fall('Büro echte Firma: festgehaltenes Wetter nicht löschbar', n = 0);
end $$;
reset role;
select pg_temp.als('chef@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Chefmonteur A: sieht kein Baustellen-Wetter', (select count(*) from baustelle_wetter) = 0);
reset role;
select pg_temp.als('buero@testbau-b.test');
set local role authenticated;
select pg_temp.fall('Büro B: sieht das Wetter von A nicht', (select count(*) from baustelle_wetter where firma_id = 'aaaaaaaa-0000-4000-8000-000000000001') = 0);
reset role;

-- Demo-Büro (We-Plan): Demo-Werte ja, «meteoschweiz» nein, fremde Baustelle nein
select pg_temp.als('buero@we-plan.test');
set local role authenticated;
do $$ declare bid uuid; begin
  select id into bid from baustelle where firma_id = aktuelle_firma() limit 1;
  begin
    insert into baustelle_wetter (baustelle_id, datum, symbol, tmax, tmin, regen_mm, boe_kmh, quelle) values (bid, current_date - 9, 14, 8, 3, 19, 95, 'demo');
    perform pg_temp.fall('Demo-Büro: Demo-Wetter schreiben erlaubt', true);
  exception when others then perform pg_temp.fall('Demo-Büro: Demo-Wetter schreiben erlaubt — ' || sqlerrm, false);
  end;
  begin
    insert into baustelle_wetter (baustelle_id, datum, symbol, quelle) values (bid, current_date - 10, 1, 'meteoschweiz');
    perform pg_temp.fall('Demo-Büro: «MeteoSchweiz»-Wert fälschen abgelehnt', false);
  exception when insufficient_privilege then perform pg_temp.fall('Demo-Büro: «MeteoSchweiz»-Wert fälschen abgelehnt', true);
  end;
  begin
    insert into baustelle_wetter (firma_id, baustelle_id, datum, symbol, quelle)
    values ('aaaaaaaa-0000-4000-8000-000000000001', 'aaaaaaaa-0000-4000-8000-0000000000b1', current_date - 11, 1, 'demo');
    perform pg_temp.fall('Demo-Büro: Wetter einer fremden Baustelle abgelehnt', false);
  exception when insufficient_privilege then perform pg_temp.fall('Demo-Büro: Wetter einer fremden Baustelle abgelehnt', true);
  end;
end $$;
reset role;

-- Festhalten: nur intern (pg_cron), nicht aus der App
select pg_temp.als('buero@we-plan.test');
set local role authenticated;
do $$ begin
  perform wetter_festhalten();
  perform pg_temp.fall('App: wetter_festhalten gesperrt', false);
exception when insufficient_privilege then perform pg_temp.fall('App: wetter_festhalten gesperrt', true);
end $$;
reset role;
select pg_temp.fall('postgres: wetter_festhalten läuft', wetter_festhalten() >= 0);

-- Festhalten wirklich: Baustelle A mit PLZ, Meldung heute, Prognose für heute → Zeile «meteoschweiz»; neuere Prognose
-- ersetzt sie; ein Demo-Wert wird nie überschrieben
update baustelle set plz = '3999', lat = null, lon = null, lage_quelle = null where id = 'aaaaaaaa-0000-4000-8000-0000000000b1';
insert into wetter_ort (typ, punkt_id, plz, name, lat, lon) values (2, 399999, '3999', 'Testort', 46.9, 7.4) on conflict do nothing;
insert into wetter (typ, punkt_id, datum, symbol, tmax, tmin, regen_mm, boe_kmh, lauf)
values (2, 399999, heute_ch(), 6, 9, 3, 12, 61, now() - interval '2 hours') on conflict (typ, punkt_id, datum) do update set boe_kmh = 61, lauf = now() - interval '2 hours';
update tagesmeldung set datum = heute_ch() where id = (select id from tagesmeldung where baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' limit 1);
-- Was der Lauf oben schon aus dem lokalen Wetter-Cache festgehalten hat (je nach Tag eine neuere Prognose), weg — sonst
-- hängt der Fall davon ab, ob die lokale Datenbank heute schon echte Prognosen hat
delete from baustelle_wetter where baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' and datum = heute_ch();
select wetter_festhalten();
select pg_temp.fall('festhalten: Prognose von heute je Baustelle gespeichert',
  exists (select 1 from baustelle_wetter where baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' and datum = heute_ch()
           and boe_kmh = 61 and quelle = 'meteoschweiz' and not gebiet and firma_id = 'aaaaaaaa-0000-4000-8000-000000000001'));
update wetter set boe_kmh = 79, lauf = now() where typ = 2 and punkt_id = 399999 and datum = heute_ch();
select wetter_festhalten();
select pg_temp.fall('festhalten: neuere Prognose ersetzt die ältere',
  (select boe_kmh from baustelle_wetter where baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' and datum = heute_ch()) = 79);
update baustelle_wetter set quelle = 'demo', boe_kmh = 20 where baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' and datum = heute_ch();
update wetter set boe_kmh = 90, lauf = now() + interval '1 minute' where typ = 2 and punkt_id = 399999 and datum = heute_ch();
select wetter_festhalten();
select pg_temp.fall('festhalten: Demo-Wert bleibt unberührt',
  (select boe_kmh from baustelle_wetter where baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' and datum = heute_ch()) = 20);

-- Nur nahe Wetterpunkte: Baustelle mit Ort weit weg von jedem Schweizer Punkt (Berlin) → nichts festgehalten, auch
-- nicht über das Gebiet der Firma (das liegt dann ebenfalls dort)
delete from baustelle_wetter where baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' and datum = heute_ch();
update baustelle set plz = null, lat = 52.52, lon = 13.40, lage_quelle = 'von_hand' where id = 'aaaaaaaa-0000-4000-8000-0000000000b1';
update firma set werkhof_lat = 52.52, werkhof_lon = 13.40 where id = 'aaaaaaaa-0000-4000-8000-000000000001';
select wetter_festhalten();
select pg_temp.fall('festhalten: Ort über 25 km vom nächsten Punkt → kein Wetter',
  not exists (select 1 from baustelle_wetter where baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' and datum = heute_ch()));
select pg_temp.als('buero@testbau-a.test');
set local role authenticated;
select pg_temp.fall('Bautagebuch: Ort über 25 km → auch keine Prognose direkt aus dem Cache',
  jsonb_array_length(bautagebuch_daten('aaaaaaaa-0000-4000-8000-0000000000b1', heute_ch(), heute_ch()) -> 'wetter') = 0);
reset role;
-- Land DE: MeteoSchweiz gilt nicht — auch eine passende PLZ bringt kein Wetter
update baustelle set plz = '3999', lat = null, lon = null, lage_quelle = null where id = 'aaaaaaaa-0000-4000-8000-0000000000b1';
do $$ begin
  if exists (select 1 from information_schema.columns where table_name = 'firma' and column_name = 'land') then
    execute $q$update firma set land = 'DE' where id = 'aaaaaaaa-0000-4000-8000-000000000001'$q$;
    perform wetter_festhalten();
    perform pg_temp.fall('festhalten: Firma mit Land DE → kein Wetter',
      not exists (select 1 from baustelle_wetter where baustelle_id = 'aaaaaaaa-0000-4000-8000-0000000000b1' and datum = heute_ch()));
  else
    perform pg_temp.fall('festhalten: Firma mit Land DE (0075 fehlt lokal — übersprungen)', true);
  end if;
end $$;

-- ── Ergebnis (rollt alles zurück) ─────────────────────────────────────────────────────────────
do $$
declare t text; n int; k int;
begin
  select count(*), count(*) filter (where ok) into n, k from erg;
  select string_agg(format('%s %s', case when ok then 'ok    ' else 'FALSCH' end, fall), E'\n' order by nr) into t from erg;
  raise exception E'ERGEBNIS 0076: % von % ok\n%', k, n, t;
end $$;
