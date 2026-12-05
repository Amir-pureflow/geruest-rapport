import { describe, expect, it } from 'vitest';
import { zuletztText } from './zuletzt';

describe('Letzte Anmeldung (T-30)', () => {
  const jetzt = new Date(2026, 11, 5, 10, 0);
  it('heute und gestern mit Uhrzeit', () => {
    expect(zuletztText(new Date(2026, 11, 5, 6, 52).toISOString(), jetzt)).toBe('zuletzt heute 06:52');
    expect(zuletztText(new Date(2026, 11, 4, 17, 31).toISOString(), jetzt)).toBe('zuletzt gestern 17:31');
  });
  it('früher nur das Datum, anderes Jahr mit Jahr', () => {
    expect(zuletztText(new Date(2026, 10, 28, 8, 0).toISOString(), jetzt)).toBe('zuletzt 28.11.');
    expect(zuletztText(new Date(2025, 11, 30, 8, 0).toISOString(), jetzt)).toBe('zuletzt 30.12.2025');
  });
  it('nie angemeldet oder unlesbar: nichts', () => {
    expect(zuletztText(null, jetzt)).toBeNull();
    expect(zuletztText('kaputt', jetzt)).toBeNull();
  });
});
