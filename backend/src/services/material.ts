import { PDFParse } from 'pdf-parse';

// Turns a teacher's own material (an uploaded PDF or text file, or pasted text) into clean text for quiz generation,
// and checks that a "source snippet" the model quotes really comes from that text. Nothing here touches the disk.
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_PAGES = 30;
export const MAX_MATERIAL_CHARS = 100_000;
const MIN_MATERIAL_CHARS = 100;
export const MAX_SNIPPET_CHARS = 200;
const MIN_SNIPPET_CHARS = 10;

type MaterialErrorCode = 'no_text' | 'too_many_pages' | 'too_long' | 'unreadable' | 'unsupported';

// The message is written for the teacher and is safe to show as it is.
export class MaterialError extends Error {
  readonly status = 422;
  constructor(readonly code: MaterialErrorCode, message: string) { super(message); }
}

const SCANNED = 'No text could be read from this PDF. It looks like a scanned PDF (pictures of pages), which cannot be used. Export it with selectable text, or paste the text instead.';
const isPdf = (buffer: Buffer) => buffer.subarray(0, 5).toString('latin1') === '%PDF-';

// Strict UTF-8 only: a binary file or another text encoding fails here instead of becoming garbage in a prompt.
function decodeText(buffer: Buffer): string {
  if (buffer.includes(0)) throw new MaterialError('unsupported', 'This file is not a PDF or a plain text file. Upload a .pdf, .txt or .md file, or paste the text.');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
  } catch {
    throw new MaterialError('unsupported', 'This file is not UTF-8 text. Save it as plain UTF-8 text or a PDF, or paste the text.');
  }
}

async function readPdf(buffer: Buffer): Promise<string> {
  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const { total } = await parser.getInfo();
    if (total > MAX_PAGES) throw new MaterialError('too_many_pages', `This PDF has ${total} pages. The limit is ${MAX_PAGES}. Upload a shorter part of it.`);
    const { pages } = await parser.getText();
    return pages.map(page => page.text).join('\n\n');
  } catch (error) {
    if (error instanceof MaterialError) throw error;
    throw new MaterialError('unreadable', 'This PDF could not be read. It may be damaged or password protected.');
  } finally {
    await parser.destroy().catch(() => undefined);
  }
}

// Keeps line breaks (paragraphs matter for chunking) and drops everything that is only noise.
export function cleanText(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n]+/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function extractText(file: { buffer: Buffer; originalname: string }): Promise<string> {
  const pdf = isPdf(file.buffer);
  if (!pdf && /\.pdf$/i.test(file.originalname)) throw new MaterialError('unsupported', 'This file is named .pdf but it is not a real PDF. Export it again, or paste the text.');
  const text = cleanText(pdf ? await readPdf(file.buffer) : decodeText(file.buffer));
  if (!/\S/.test(text)) throw new MaterialError('no_text', pdf ? SCANNED : 'This file has no text in it.');
  return text;
}

// Applies the length rules to text from any source (a file or a paste) and returns it cleaned.
export function checkMaterial(raw: string): string {
  const text = cleanText(raw);
  if (text.replace(/\s/g, '').length < MIN_MATERIAL_CHARS) {
    throw new MaterialError('no_text', `There is too little text to write a quiz from. Provide at least ${MIN_MATERIAL_CHARS} characters.`);
  }
  if (text.length > MAX_MATERIAL_CHARS) {
    throw new MaterialError('too_long', `The material is ${text.length.toLocaleString('en-US')} characters. The limit is ${MAX_MATERIAL_CHARS.toLocaleString('en-US')}. Use a shorter part of it.`);
  }
  return text;
}

// Splits on paragraph boundaries into pieces of at most `size` characters. A paragraph longer than `size` is cut.
export function chunkText(text: string, size = 4000): string[] {
  const chunks: string[] = [];
  let current = '';
  const flush = () => { if (current) chunks.push(current); current = ''; };
  for (const paragraph of text.split(/\n{2,}/)) {
    if (!paragraph.trim()) continue;
    if (paragraph.length > size) {
      flush();
      for (let at = 0; at < paragraph.length; at += size) chunks.push(paragraph.slice(at, at + size));
    } else if (current && current.length + 2 + paragraph.length > size) {
      flush();
      current = paragraph;
    } else {
      current = current ? `${current}\n\n${paragraph}` : paragraph;
    }
  }
  flush();
  return chunks;
}

// Everything if it fits; otherwise evenly spaced chunks, in their original order, so a long document is covered from
// start to end instead of only its first pages.
export function selectChunks(chunks: string[], budgetChars: number): string[] {
  const total = (list: string[]) => list.reduce((sum, chunk) => sum + chunk.length, 0);
  if (total(chunks) <= budgetChars) return chunks;
  const average = total(chunks) / chunks.length;
  let wanted = Math.max(1, Math.min(chunks.length, Math.floor(budgetChars / average)));
  for (;;) {
    const indexes = [...new Set(Array.from({ length: wanted }, (_, i) => Math.floor((i * chunks.length) / wanted)))];
    const picked = indexes.map(index => chunks[index]);
    if (total(picked) <= budgetChars || wanted === 1) return total(picked) <= budgetChars ? picked : [picked[0].slice(0, budgetChars)];
    wanted--;
  }
}

// Lower-cases and collapses whitespace, remembering where every kept character came from in the original text.
function normalise(source: string): { text: string; origin: number[] } {
  let text = '';
  const origin: number[] = [];
  let at = 0;
  for (const char of source) {
    const lower = /\s/.test(char) ? ' ' : char.toLowerCase();
    if (!(lower === ' ' && (text.endsWith(' ') || text === ''))) {
      for (let i = 0; i < lower.length; i++) origin.push(at);
      text += lower;
    }
    at += char.length;
  }
  return { text, origin };
}

// Returns the source's own wording for a passage the model claims to quote, or null if it is not really in the text.
// Case and spacing differences are ignored; anything else must match. Never returns more than 200 characters.
export function findSnippet(source: string, snippet: unknown): string | null {
  if (typeof snippet !== 'string') return null;
  const wanted = normalise(snippet.replace(/^[\s"'“”‘’.…]+|[\s"'“”‘’.…]+$/g, '')).text.trimEnd().slice(0, MAX_SNIPPET_CHARS);
  if (wanted.replace(/\s/g, '').length < MIN_SNIPPET_CHARS) return null;
  const { text, origin } = normalise(source);
  const start = text.indexOf(wanted);
  if (start === -1) return null;
  const from = origin[start];
  const to = (origin[start + wanted.length] ?? source.length);
  return source.slice(from, to).replace(/\s+/g, ' ').trim().slice(0, MAX_SNIPPET_CHARS);
}
