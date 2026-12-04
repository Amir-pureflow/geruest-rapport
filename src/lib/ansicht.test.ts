/** seitenFuer: Materialliste (T-17) und Baustellen-Chat (T-19) hängen je an ihrem eigenen Firmen-Schalter. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const schalter = { material: false, chat: false, sekretariat: 'stunden' as 'stunden' | 'voll' };
vi.mock('./einstellungen', () => ({
  funktion: (n: string) => (n === 'material' ? schalter.material : n === 'chat' ? schalter.chat : false),
  einstellungen: () => ({ erfassung: 'wochenblatt', sekretariat: schalter.sekretariat }),
}));

const { seitenFuer } = await import('./ansicht');

beforeEach(() => { schalter.material = false; schalter.chat = false; schalter.sekretariat = 'stunden'; });

describe('seitenFuer — Material und Chat zusammen', () => {
  it('ohne Schalter weder Material noch Chat', () => {
    expect(seitenFuer('bauf')).not.toContain('material');
    expect(seitenFuer('bauf')).not.toContain('chat');
    expect(seitenFuer('chef')).toEqual(['erfassung']);
  });

  it('nur Material', () => {
    schalter.material = true;
    expect(seitenFuer('chef')).toEqual(['erfassung', 'material']);
    expect(seitenFuer('lager')).toEqual(['material']);
    expect(seitenFuer('bauf')).toContain('material');
    expect(seitenFuer('bauf')).not.toContain('chat');
  });

  it('nur Chat: Büro und Chefmonteur, nie Monteur oder Lager', () => {
    schalter.chat = true;
    expect(seitenFuer('chef')).toEqual(['erfassung', 'chat']);
    expect(seitenFuer('bauf')).toContain('chat');
    expect(seitenFuer('monteur')).toEqual([]);
    expect(seitenFuer('lager')).toEqual([]);
    expect(seitenFuer('sekretariat')).not.toContain('chat');
    schalter.sekretariat = 'voll';
    expect(seitenFuer('sekretariat')).toContain('chat');
  });

  it('beide Schalter: beide Seiten, je nach Rolle', () => {
    schalter.material = true;
    schalter.chat = true;
    expect(seitenFuer('chef')).toEqual(['erfassung', 'material', 'chat']);
    expect(seitenFuer('bauf')).toEqual(expect.arrayContaining(['material', 'chat']));
    expect(seitenFuer('lager')).toEqual(['material']);
    expect(seitenFuer('monteur')).toEqual([]);
    expect(seitenFuer('kunde')).toEqual([]);
  });
});
