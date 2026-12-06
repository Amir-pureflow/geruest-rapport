-- 0075 · Land je Firma: Deutschland-Fassung (T-54, 07.12.2026)
--
-- Amir: ein Zugang für einen Bauführer aus Deutschland. Rapporto spricht Schweizer Baudeutsch («Regie»,
-- «Regierapport», «Fr. 1'234.50», Total auf 5 Rappen). Eine Firma mit `land = 'DE'` sieht in der App, im PDF, in den
-- Mails und auf dem Kundenlink deutsche Begriffe («Stundenlohnarbeiten», «Stundenlohnzettel») und Euro im deutschen
-- Zahlenformat («1.234,50 €»). Alle bestehenden Firmen bekommen 'CH' und ändern sich um keinen Pixel.
--
--   land   'CH' (Standard) | 'DE'
--
-- Wer darf umschalten: wie die Zusatzfunktionen (0061, 0070, 0072) — bei echten Firmen nur PureFlow per SQL, in der
-- Demo-Firma (`ist_demo`) auch das Büro (Verwaltung → Einstellungen → «Land»). `firma_schutz` wird darum unverändert
-- aus 0072 übernommen und um `land` ergänzt. Chefmonteur, Monteur und Lagerist ändern `firma` nie (0041/0064), fremde
-- Firmen sehen die Zeile nicht.
--
-- Rundung: Das Total eines Regierapports rundet die Datenbank seit 0056 auf 5 Rappen (`regie_rund5`). In Deutschland
-- gibt es keine 5-Cent-Rundung — bei `land = 'DE'` gilt die Summe der Zeilen auf den Cent. Neu `regie_runden(betrag,
-- firma)`; die beiden Stellen, die das Total setzen (`regie_betrag_nachfuehren` aus 0056 und `regierapport_betrag_schutz`
-- aus 0060), werden unverändert übernommen und rufen jetzt `regie_runden`. Für CH kommt genau dasselbe heraus wie
-- vorher (regie_rund5). `regierapport_ohne_meldung` (0071) setzt den Kopf beim Anlegen noch mit regie_rund5, gleich
-- danach führen die eingefügten Zeilen ihn über `regie_betrag_nachfuehren` nach — darum muss 0071 nicht angefasst werden.
-- Die Werte bleiben in Hundertsteln (Spalten `*_rappen` gelten bei DE als Cent).
--
-- Wiederholbar (if not exists, drop … if exists, create or replace).

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 1. Die Spalte
-- ────────────────────────────────────────────────────────────────────────────────────────────
alter table firma add column if not exists land text not null default 'CH';
alter table firma drop constraint if exists firma_land_check;
alter table firma add constraint firma_land_check check (land in ('CH', 'DE'));

comment on column firma.land is 'Land der Firma: CH (Standard) oder DE — Begriffe, Währung, Rundung (0075, T-54). Setzt nur PureFlow, ausser in der Demo-Firma.';

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Schutz: Fassung aus 0072 unverändert übernommen, dazu land
-- ────────────────────────────────────────────────────────────────────────────────────────────
create or replace function firma_schutz()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user in ('authenticated', 'anon') and (
       new.id is distinct from old.id
    or new.name is distinct from old.name
    or new.mail_domain is distinct from old.mail_domain
    or new.aktiv is distinct from old.aktiv
    or new.ist_demo is distinct from old.ist_demo
  ) then
    raise exception 'Name, Mail-Domain und Status der Firma ändert nur PureFlow.' using errcode = '42501';
  end if;
  -- Zusatzfunktionen (0061, 0070, 0072) und Land (0075): bei echten Firmen nur PureFlow, in der Demo-Firma auch das Büro.
  -- old.ist_demo, weil ist_demo selbst oben schon gesperrt ist.
  if current_user in ('authenticated', 'anon') and not old.ist_demo and (
       new.funk_unterschrift    is distinct from old.funk_unterschrift
    or new.funk_nachtrag        is distinct from old.funk_nachtrag
    or new.funk_material        is distinct from old.funk_material
    or new.funk_serien          is distinct from old.funk_serien
    or new.funk_chat            is distinct from old.funk_chat
    or new.funk_standort        is distinct from old.funk_standort
    or new.funk_leitstand       is distinct from old.funk_leitstand
    or new.funk_hintergrund_alt is distinct from old.funk_hintergrund_alt
  ) then
    raise exception 'Zusatzfunktionen stellt nur PureFlow ein.' using errcode = '42501';
  end if;
  if current_user in ('authenticated', 'anon') and not old.ist_demo and new.land is distinct from old.land then
    raise exception 'Das Land der Firma stellt nur PureFlow ein.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists firma_schutz on firma;
create trigger firma_schutz before update on firma for each row execute function firma_schutz();

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 3. Rundung je Land
-- ────────────────────────────────────────────────────────────────────────────────────────────
-- CH: auf 5 Rappen wie bisher (regie_rund5, 0056). DE: die Summe auf den Cent. Unbekannte Firma → CH.
-- Kein security definer: der Auslöser regierapport_betrag_schutz läuft als Sitzung (authenticated) und sieht über die
-- Regel auf `firma` nur die eigene Firma — eine fremde Firma ergäbe null → CH, verrät also nichts.
create or replace function regie_runden(p_rappen bigint, p_firma uuid)
returns int
language sql
stable
set search_path = public
as $$
  select case when coalesce((select land from firma where id = p_firma), 'CH') = 'DE'
              then p_rappen::int
              else regie_rund5(p_rappen) end
$$;
revoke all on function regie_runden(bigint, uuid) from public, anon;
grant execute on function regie_runden(bigint, uuid) to authenticated, service_role;

-- Fassung aus 0056, nur regie_rund5(total) → regie_runden(total, Firma des Rapports)
create or replace function regie_betrag_nachfuehren(p_rapport uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  basis bigint;
  miete int;
  total bigint;
  fid uuid := (select firma_id from regierapport where id = p_rapport);
begin
  select coalesce(sum(betrag_rappen), 0) into basis
  from regie_position where regierapport_id = p_rapport and tarif_code <> 'materialmiete';
  miete := round(basis * 9 / 100.0)::int;   -- 9 % pro Monat (tarife_sguv_2026.json: materialmiete_prozent)
  update regie_position set betrag_rappen = miete, ansatz_rappen = miete, menge_hundertstel = 100
  where regierapport_id = p_rapport and tarif_code = 'materialmiete' and betrag_rappen <> miete;
  select coalesce(sum(betrag_rappen), 0) into total from regie_position where regierapport_id = p_rapport;
  update regierapport set betrag_rappen = regie_runden(total, fid)
  where id = p_rapport and status = 'entwurf' and betrag_rappen is distinct from regie_runden(total, fid);
end;
$$;
revoke all on function regie_betrag_nachfuehren(uuid) from public, anon, authenticated;

-- Fassung aus 0060, nur regie_rund5(total) → regie_runden(total, new.firma_id)
create or replace function regierapport_betrag_schutz()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  total bigint;
  demo boolean := coalesce((select ist_demo from firma where id = new.firma_id), false);
begin
  if demo then
    if new.status = 'bestaetigt' and old.status is distinct from 'bestaetigt' then
      new.bestaetigt_betrag_rappen := coalesce(new.bestaetigt_betrag_rappen, old.betrag_rappen);
    end if;
    return new;   -- Vorführfirma: keine Sperren (0060)
  end if;
  if old.status = 'bestaetigt' then
    if new.status is distinct from old.status
       or new.betrag_rappen is distinct from old.betrag_rappen
       or new.bestaetigt_betrag_rappen is distinct from old.bestaetigt_betrag_rappen
       or new.bestaetigt_am is distinct from old.bestaetigt_am then
      raise exception 'Regierapport ist bestätigt — Stand und Betrag sind gesperrt' using errcode = 'P0001';
    end if;
    return new;
  end if;
  if new.status = 'bestaetigt' then
    if old.status not in ('versendet', 'rueckfrage', 'frist_abgelaufen') then
      raise exception 'Bestätigen geht nur, solange der Rapport beim Kunden ist (Stand «%»)', old.status using errcode = 'P0001';
    end if;
    new.bestaetigt_betrag_rappen := old.betrag_rappen;
    new.betrag_rappen := old.betrag_rappen;
    new.bestaetigt_am := coalesce(new.bestaetigt_am, now());
    return new;
  end if;
  new.bestaetigt_betrag_rappen := null;
  if (new.status = 'entwurf' or old.status = 'entwurf')
     and exists (select 1 from regie_position where regierapport_id = new.id) then
    select coalesce(sum(betrag_rappen), 0) into total from regie_position where regierapport_id = new.id;
    new.betrag_rappen := regie_runden(total, new.firma_id);
  elsif old.status <> 'entwurf' then
    new.betrag_rappen := old.betrag_rappen;
  end if;
  return new;
end;
$$;

drop trigger if exists regierapport_betrag_schutz on regierapport;
create trigger regierapport_betrag_schutz before update on regierapport
  for each row execute function regierapport_betrag_schutz();

notify pgrst, 'reload schema';
