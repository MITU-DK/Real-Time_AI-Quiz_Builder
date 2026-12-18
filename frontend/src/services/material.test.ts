import { describe, expect, it } from 'vitest';
import { checkMaterialInput, snippetLabel } from './material';

const PASTE = 'The mitochondria is the organelle that produces most of the cell energy. '.repeat(3);
const file = (name: string, size: number) => ({ name, size });

describe('checkMaterialInput', () => {
  it('accepts a PDF, a text file and enough pasted text', () => {
    expect(checkMaterialInput({ file: file('notes.pdf', 1_000) })).toBeNull();
    expect(checkMaterialInput({ file: file('NOTES.TXT', 1_000) })).toBeNull();
    expect(checkMaterialInput({ file: file('week3.md', 1_000) })).toBeNull();
    expect(checkMaterialInput({ text: PASTE })).toBeNull();
  });

  it('asks for something when nothing or both are given', () => {
    expect(checkMaterialInput({})).toMatch(/choose a file or paste/i);
    expect(checkMaterialInput({ text: '   ' })).toMatch(/choose a file or paste/i);
    expect(checkMaterialInput({ file: file('a.pdf', 10), text: PASTE })).toMatch(/either/i);
  });

  it('refuses files that are too big, empty or of the wrong kind', () => {
    expect(checkMaterialInput({ file: file('big.pdf', 5 * 1024 * 1024 + 1) })).toMatch(/5 MB/);
    expect(checkMaterialInput({ file: file('exactly.pdf', 5 * 1024 * 1024) })).toBeNull();
    expect(checkMaterialInput({ file: file('empty.txt', 0) })).toMatch(/empty/i);
    expect(checkMaterialInput({ file: file('slides.pptx', 1_000) })).toMatch(/PDF/);
    expect(checkMaterialInput({ file: file('noextension', 1_000) })).toMatch(/PDF/);
  });

  it('refuses pasted text that is too short or too long', () => {
    expect(checkMaterialInput({ text: 'only a few words here' })).toMatch(/at least 100/);
    expect(checkMaterialInput({ text: 'word '.repeat(25_000) })).toMatch(/100,000/);
    expect(checkMaterialInput({ text: 'a'.repeat(100) })).toBeNull();
  });
});

describe('snippetLabel', () => {
  it('shows a found passage as it is', () => {
    expect(snippetLabel('It turns light into energy.')).toEqual({ kind: 'found', text: 'It turns light into energy.' });
  });
  it('warns when the passage could not be matched to the material', () => {
    const label = snippetLabel(null);
    expect(label?.kind).toBe('missing');
    expect(label?.text).toMatch(/check this question/i);
    expect(snippetLabel('')?.kind).toBe('missing');
  });
  it('says nothing for drafts that were not made from material', () => {
    expect(snippetLabel(undefined)).toBeNull();
  });
});
