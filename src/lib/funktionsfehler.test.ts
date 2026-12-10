import { describe, it, expect } from 'vitest';
import { funktionsFehlerText } from './funktionsfehler';

/** So liefert supabase-js einen Fehlerstatus: FunctionsHttpError mit der Response im context */
function httpFehler(status: number, body: string) {
  return { name: 'FunctionsHttpError', message: 'Edge Function returned a non-2xx status code', context: new Response(body, { status }) };
}

describe('funktionsFehlerText — Fehler der Edge Functions verständlich, nie still', () => {
  it('ohne Fehler: null', async () => {
    expect(await funktionsFehlerText({ ok: true }, null, 'Nicht gesendet')).toBeNull();
  });

  it('403 Empfänger nicht erlaubt: der Text der Function erscheint', async () => {
    const t = await funktionsFehlerText(null, httpFehler(403, JSON.stringify({ fehler: 'Empfänger muss zur Bauleitung gehören: a@b.ch' })), 'Nicht gesendet');
    expect(t).toBe('Nicht gesendet: Empfänger muss zur Bauleitung gehören: a@b.ch');
  });

  it('400 keine Kunden-Mail: der Text der Function erscheint', async () => {
    const t = await funktionsFehlerText(null, httpFehler(400, JSON.stringify({ fehler: 'Beim Kunden dieser Baustelle ist keine E-Mail hinterlegt (Verwaltung → Baustellen → Kunden).' })), 'Nicht gesendet');
    expect(t).toContain('keine E-Mail hinterlegt');
  });

  it('502 Resend: sagt, dass der Mailversand nicht geklappt hat, mit Grund', async () => {
    const t = await funktionsFehlerText(null, httpFehler(502, JSON.stringify({ fehler: 'Resend: domain not verified' })), 'Nicht gesendet');
    expect(t).toContain('Mailversand hat nicht geklappt');
    expect(t).toContain('Resend: domain not verified');
  });

  it('500 mit rohem Fehler: als Serverfehler gekennzeichnet', async () => {
    const t = await funktionsFehlerText(null, httpFehler(500, JSON.stringify({ fehler: 'TypeError: x is undefined' })), 'Nicht gesendet');
    expect(t).toContain('Fehler auf dem Server');
  });

  it('Status ohne lesbaren Text (Gateway-Seite): deutscher Satz statt «non-2xx status code»', async () => {
    for (const s of [401, 403, 404, 500, 502, 504]) {
      const t = await funktionsFehlerText(null, httpFehler(s, '<html>Bad Gateway</html>'), 'Nicht gesendet');
      expect(t).toBeTruthy();
      expect(t).not.toMatch(/non-2xx|Edge Function/);
    }
  });

  it('ohne Netz: «Keine Verbindung» statt der englischen Meldung', async () => {
    const t = await funktionsFehlerText(null, { name: 'FunctionsFetchError', message: 'Failed to send a request to the Edge Function', context: new TypeError('fetch failed') }, 'Nicht gesendet');
    expect(t).toContain('Keine Verbindung');
  });

  it('403 «PDF ansehen» als Chefmonteur: Grund der Function statt «non-2xx» (T-6)', async () => {
    const t = await funktionsFehlerText(null, httpFehler(403, JSON.stringify({ fehler: 'Regierapporte sind Sache des Büros.' })), 'PDF nicht erstellt');
    expect(t).toBe('PDF nicht erstellt: Regierapporte sind Sache des Büros.');
  });

  it('404 fremde Firma: Text der Function', async () => {
    const t = await funktionsFehlerText(null, httpFehler(404, JSON.stringify({ fehler: 'Regierapport nicht gefunden' })), 'PDF nicht erstellt');
    expect(t).toBe('PDF nicht erstellt: Regierapport nicht gefunden');
  });

  it('liest die Antwort nicht weg (clone): ein zweiter Leser bekommt sie noch (T-6)', async () => {
    const e = httpFehler(404, JSON.stringify({ fehler: 'Regierapport nicht gefunden' }));
    await funktionsFehlerText(null, e, 'x');
    expect(((await e.context.json()) as { fehler: string }).fehler).toBe('Regierapport nicht gefunden');
  });

  it('200 mit fehler im Körper zählt auch als Fehler', async () => {
    expect(await funktionsFehlerText({ fehler: 'kaputt' }, null, 'PDF nicht erstellt')).toBe('PDF nicht erstellt: kaputt');
  });
});
