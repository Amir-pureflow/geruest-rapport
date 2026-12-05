-- 0070 · Zusatzfunktion «Startseite als Leitstand» (T-27, 04.12.2026)
--
-- Am PC zeigt die Startseite des Bauführers die Woche als Tabelle (Konzept B «Leitstand»): eine Zahlenleiste, je Team
-- und Tag die Stunden mit Stand, «N Tage freigeben» direkt auf der Startseite, rechts «Braucht dich» und «Heute im
-- Einsatz». Amir 04.12.2026: die Gerüst GmbH (Arbnor) behält ihre Startseite unverändert — darum ein Schalter je Firma
-- nach dem Muster der übrigen Zusatzfunktionen (0061), Standard aus.
--
--   funk_leitstand   Startseite des Bauführers am PC als Leitstand (Handy und iPad bleiben wie bisher)
--
-- Wer darf umschalten: wie 0061 — bei echten Firmen nur PureFlow per SQL, in der Demo-Firma (`ist_demo`) auch das Büro.
-- `firma_schutz` wird darum unverändert aus 0061 übernommen und um die neue Spalte ergänzt. Chefmonteur und Monteur
-- ändern `firma` nie (`firma_rolle_aendern`, 0041), fremde Firmen sehen die Zeile nicht.
--
-- Die Demo-Firma bekommt den Leitstand eingeschaltet — nur beim ersten Lauf (wenn die Spalte neu angelegt wird); ein
-- zweiter Lauf lässt einen umgestellten Demo-Schalter, wie er ist. Wiederholbar.

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 1. Der Schalter (Demo-Firma: beim ersten Lauf an)
-- ────────────────────────────────────────────────────────────────────────────────────────────
do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'firma' and column_name = 'funk_leitstand'
  ) then
    alter table firma add column funk_leitstand boolean not null default false;
    -- firma_schutz (0061) kennt die Spalte noch nicht — ein Update als postgres ist ohnehin erlaubt
    update firma set funk_leitstand = true where ist_demo;
  end if;
end;
$$;

comment on column firma.funk_leitstand is 'Zusatzfunktion: Startseite des Bauführers am PC als Leitstand (Konzept B). Setzt nur PureFlow, ausser in der Demo-Firma (0070).';

-- ────────────────────────────────────────────────────────────────────────────────────────────
-- 2. Schutz: Fassung aus 0061 unverändert übernommen, dazu funk_leitstand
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
  -- Zusatzfunktionen (0061, 0070): bei echten Firmen nur PureFlow, in der Demo-Firma auch das Büro.
  -- old.ist_demo, weil ist_demo selbst oben schon gesperrt ist.
  if current_user in ('authenticated', 'anon') and not old.ist_demo and (
       new.funk_unterschrift is distinct from old.funk_unterschrift
    or new.funk_nachtrag     is distinct from old.funk_nachtrag
    or new.funk_material     is distinct from old.funk_material
    or new.funk_serien       is distinct from old.funk_serien
    or new.funk_chat         is distinct from old.funk_chat
    or new.funk_standort     is distinct from old.funk_standort
    or new.funk_leitstand    is distinct from old.funk_leitstand
  ) then
    raise exception 'Zusatzfunktionen stellt nur PureFlow ein.' using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists firma_schutz on firma;
create trigger firma_schutz before update on firma for each row execute function firma_schutz();

notify pgrst, 'reload schema';
