-- 0074 · Klassischer Hintergrund für alle Firmen (06.12.2026)
--
-- Amir: «bitte auch so ein Hintergrund machen wie bei Arbnor» → «Alle Firmen». Der Seitengrund aus 0072
-- (`funk_hintergrund_alt`, Schleier + Raster) wird Standard: alle bestehenden Firmen an, neue Firmen ebenfalls.
-- Abschalten bleibt je Firma möglich (Verwaltung → Einstellungen, bei echten Firmen nur PureFlow, siehe firma_schutz).
-- Wiederholbar.

alter table firma alter column funk_hintergrund_alt set default true;
update firma set funk_hintergrund_alt = true where not funk_hintergrund_alt;
