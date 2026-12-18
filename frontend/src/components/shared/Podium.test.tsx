import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import Podium from './Podium';

const entry = (rank: number, nickname: string, score = 100) => ({ playerId: rank, nickname, score, rank });
const html = (entries: ReturnType<typeof entry>[]) => renderToStaticMarkup(<Podium entries={entries} />);
const order = (markup: string, names: string[]) => names.map(name => markup.indexOf(name));

describe('Podium', () => {
  it('puts silver left, gold centre and bronze right, with gold the tallest column', () => {
    const markup = html([entry(1, 'Gold'), entry(2, 'Silver'), entry(3, 'Bronze')]);
    const [silver, gold, bronze] = order(markup, ['Silver', 'Gold', 'Bronze']);
    expect(silver).toBeLessThan(gold);
    expect(gold).toBeLessThan(bronze);
    // The column after each name carries that rank's height.
    expect(markup.slice(markup.indexOf('Gold'))).toMatch(/^[\s\S]*?h-44/);
    expect(markup.slice(markup.indexOf('Silver'), markup.indexOf('Gold'))).toContain('h-36');
    expect(markup.slice(markup.indexOf('Bronze'))).toContain('h-28');
  });

  it('keeps a lone winner in the centre instead of promoting by array position', () => {
    const markup = html([entry(1, 'Solo')]);
    expect(markup).toContain('Solo');
    expect(markup.match(/aria-hidden="true" class="w-24"/g)).toHaveLength(2);
  });

  it('shows two ranked players without inventing a third', () => {
    const markup = html([entry(1, 'Gold'), entry(2, 'Silver')]);
    expect(markup).toContain('Silver');
    expect(markup).not.toContain('h-28');
  });

  it('ignores ranks outside 1–3 and renders nothing when nobody is on the podium', () => {
    expect(html([entry(4, 'Fourth'), entry(0, 'Zero')])).toBe('');
    expect(html([])).toBe('');
  });
});
