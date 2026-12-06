import { describe, expect, it } from 'vitest';
import { englischGewaehlt, uebersetzen } from './englisch';

describe('Englische Oberfläche (nur Demo-Firma)', () => {
  it('übersetzt feste Texte und lässt Leerraum vorn und hinten stehen', () => {
    expect(uebersetzen('Tag melden')).toBe('Report day');
    expect(uebersetzen(' Tag melden ')).toBe(' Report day ');
    expect(uebersetzen('Wochenübersicht')).toBe('Week overview');
  });
  it('übersetzt Texte mit Zahlen und Daten über Muster', () => {
    expect(uebersetzen('Fr 9.10.2026')).toBe('Fri 9.10.2026');
    expect(uebersetzen('16 von 20')).toBe('16 of 20');
    expect(uebersetzen('Alle 42 Tage ohne Hinweis freigeben')).toBe('Approve all 42 days without a flag');
    expect(uebersetzen('Luca Russo ist in Team 4')).toBe('Luca Russo is in Team 4');
    expect(uebersetzen('Heute · Fr 9. Okt.')).toBe('Today · Fri 9 Oct');
    expect(uebersetzen('Dienstag (morgen):')).toBe('Tuesday (tomorrow):');
    expect(uebersetzen('Gespeichert ✓ und gesendet')).toBe('Saved ✓ and sent');
  });
  it('übersetzt die neuen Texte der breiten Büroseiten (T-30)', () => {
    expect(uebersetzen('nur diese ›')).toBe('only these ›');
    expect(uebersetzen('Erstellt · Versand')).toBe('Created · sent');
    expect(uebersetzen('zuletzt heute 06:52')).toBe('last today 06:52');
    expect(uebersetzen('bestätigt 1.12.')).toBe('confirmed 1.12.');
    expect(uebersetzen('Rückfrage · 4.12.')).toBe('Query · 4.12.');
    expect(uebersetzen('Rückfragen · 2')).toBe('Queries · 2');
  });
  it('übersetzt die Kennzahl-Karten des Leitstands (T-32)', () => {
    expect(uebersetzen('Zur Freigabe')).toBe('To approve');
    expect(uebersetzen('von 5')).toBe('of 5');
    expect(uebersetzen('Team 3 noch nicht')).toBe('Team 3 not yet');
    expect(uebersetzen('Team 3, 5 noch nicht')).toBe('Team 3, 5 not yet');
    expect(uebersetzen('2 noch nicht')).toBe('2 not yet');
    expect(uebersetzen('2 mit Überstunden')).toBe('2 with overtime');
    expect(uebersetzen('Montag geplant')).toBe('Monday planned');
    expect(uebersetzen('Montag noch nichts geplant')).toBe('Monday nothing planned yet');
    expect(uebersetzen('1 Frist abgelaufen')).toBe('1 deadline passed');
    expect(uebersetzen('3 Rapporte')).toBe('3 reports');
    expect(uebersetzen('2 Rapporte, alle in der Frist')).toBe('2 reports, all within the deadline');
    expect(uebersetzen('Kunde nachfragen')).toBe('Follow up with the client');
    expect(uebersetzen('13 Tage ohne Hinweis')).toBe('13 days without a flag');
    expect(uebersetzen('1 Tag mit Notiz bleibt offen')).toBe('1 day with a note stays open');
    expect(uebersetzen('2 Tage mit Notiz bleiben offen')).toBe('2 days with a note stay open');
    expect(uebersetzen('Alle 13 freigeben')).toBe('Approve all 13');
    expect(uebersetzen('4 offen')).toBe('4 open');
    expect(uebersetzen('30.5 h · wartet auf Freigabe')).toBe('30.5 h · waiting for approval');
    expect(uebersetzen('Woche 49 · Stunden je Team')).toBe('Week 49 · hours per team');
    expect(uebersetzen('· Stunden je Team')).toBe('· hours per team');
  });
  it('übersetzt die Status-Pillen der Kennzahl-Karten (T-33)', () => {
    expect(['offen', 'erledigt', 'in der Frist', 'Frist!'].map(uebersetzen)).toEqual(['open', 'done', 'within deadline', 'Deadline!']);
  });
  it('lässt Namen, Baustellen und Unbekanntes unverändert', () => {
    expect(uebersetzen('Neubau Wankdorffeld, Baufeld C')).toBeNull();
    expect(uebersetzen('Francesco Gallo')).toBeNull();
    expect(uebersetzen('')).toBeNull();
  });
  it('ist ohne Schalter aus (echte Firmen und Geräte ohne Wahl bleiben deutsch)', () => {
    expect(englischGewaehlt()).toBe(false);
  });
});
