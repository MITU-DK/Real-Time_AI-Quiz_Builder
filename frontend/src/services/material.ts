// Client-side checks for "make a quiz from my material". They give an instant message before anything is uploaded; the
// server repeats every check and is the one that decides (it looks inside the file, not at its name).
export const MAX_FILE_BYTES = 5 * 1024 * 1024;
export const MIN_TEXT_CHARS = 100;
export const MAX_TEXT_CHARS = 100_000;

export type MaterialInput = { file?: { name: string; size: number }; text?: string };

export function checkMaterialInput({ file, text }: MaterialInput): string | null {
  const pasted = text?.trim() ?? '';
  if (file && pasted) return 'Use either a file or pasted text, not both.';
  if (!file && !pasted) return 'Choose a file or paste your text.';
  if (file) {
    if (file.size === 0) return 'That file is empty.';
    if (file.size > MAX_FILE_BYTES) return 'That file is larger than 5 MB.';
    if (!/\.(pdf|txt|md)$/i.test(file.name)) return 'Upload a PDF, .txt or .md file, or paste the text.';
    return null;
  }
  if (pasted.replace(/\s/g, '').length < MIN_TEXT_CHARS) return `Paste at least ${MIN_TEXT_CHARS} characters.`;
  if (pasted.length > MAX_TEXT_CHARS) return `That is more than ${MAX_TEXT_CHARS.toLocaleString('en-US')} characters. Paste a shorter part.`;
  return null;
}

// What the review screen shows beside a question: the passage the question came from, or a warning when the server could
// not find the model's quote in the material. Drafts that were not made from material have no snippet field at all.
export function snippetLabel(snippet: string | null | undefined): { kind: 'found' | 'missing'; text: string } | null {
  if (snippet === undefined) return null;
  if (snippet) return { kind: 'found', text: snippet };
  return { kind: 'missing', text: 'No matching passage was found in your material. Check this question carefully before saving.' };
}
