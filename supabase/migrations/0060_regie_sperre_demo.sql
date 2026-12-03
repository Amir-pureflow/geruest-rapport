-- 0060 · Regie-Sperren aus 0056 gelten nicht für Demo-Firmen (firma.ist_demo)
--
-- Gefunden am 03.12.2026: Der Demo-Knopf (Verwaltung → Demo) brach ab. Er löscht zuerst alle Demo-Rapporte, auch
-- bestätigte, und legt danach neue direkt im Endstand an («bestätigt», «versendet»), erst dann ihre Positionen. Beides
-- sperrt 0056 seit dem 28.11.2026 – zu Recht für echte Firmen, aber nicht für die Vorführfirma, die bei jedem Laden
-- komplett ersetzt wird.
--
-- Ab jetzt: Gehört der Rapport einer Firma mit ist_demo = true, überspringen die drei Sperr-Trigger ihre Prüfungen.
-- Für alle anderen Firmen bleibt alles wie in 0056. Das Nachführen von Miete und Total (regie_betrag_nachfuehren)
-- läuft auch in der Demo weiter.
-- Wiederholbar.

create or replace function regie_ist_demo(p_rapport uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select f.ist_demo from regierapport r join firma f on f.id = r.firma_id where r.id = p_rapport), false)
$$;
revoke all on function regie_ist_demo(uuid) from public, anon;
-- authenticated braucht Execute: die Sperr-Trigger laufen mit den Rechten der Sitzung (03.12.2026 beim ersten Laden vergessen)
grant execute on function regie_ist_demo(uuid) to authenticated, service_role;

create or replace function regie_position_pruefen()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  rid uuid := coalesce(new.regierapport_id, old.regierapport_id);
  stand text;
begin
  if pg_trigger_depth() > 1 then
    return coalesce(new, old);
  end if;
  if regie_ist_demo(rid) then
    return coalesce(new, old);   -- Vorführfirma: wird beim Demo-Laden komplett ersetzt (0060)
  end if;
  select status into stand from regierapport where id = rid;
  if stand is not null and stand <> 'entwurf' then
    raise exception 'Regierapport ist nicht mehr im Entwurf (Stand «%») — Positionen sind gesperrt', stand
      using errcode = 'P0001', hint = 'Zuerst auf Entwurf zurücknehmen. Ein bestätigter Rapport bleibt, wie er ist.';
  end if;
  if tg_op = 'UPDATE' and new.regierapport_id <> old.regierapport_id then
    raise exception 'Positionen können nicht in einen anderen Rapport verschoben werden';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.tarif_code in ('etappe', 'materialmiete', 'lieferwagen_35')
     and exists (select 1 from regie_position p
                 where p.regierapport_id = new.regierapport_id and p.tarif_code = new.tarif_code
                   and p.id <> new.id) then
    raise exception 'Position «%» ist schon vorhanden', new.tarif_code using errcode = '23505';
  end if;
  return coalesce(new, old);
end;
$$;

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
    new.betrag_rappen := regie_rund5(total);
  elsif old.status <> 'entwurf' then
    new.betrag_rappen := old.betrag_rappen;
  end if;
  return new;
end;
$$;

create or replace function regierapport_loeschen_schutz()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.status = 'bestaetigt' and not coalesce((select ist_demo from firma where id = old.firma_id), false) then
    raise exception 'Bestätigter Regierapport kann nicht gelöscht werden' using errcode = 'P0001';
  end if;
  return old;
end;
$$;
