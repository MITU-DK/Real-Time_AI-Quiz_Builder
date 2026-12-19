// PostgreSQL can store neither a NUL character nor half of a surrogate pair (half an emoji). Both arrive in text pasted
// from PDFs or cut by a length limit, so they are dropped on the way in.
// eslint-disable-next-line no-control-regex
const UNSTORABLE = /\u0000|\p{Cs}/gu;
export const storable = (text: string): string => text.replace(UNSTORABLE, '');

// Characters that show nothing or turn the text around: soft hyphen, blank letters, zero-width space, direction marks.
// The two joiners (U+200C, U+200D) stay, because Hindi, Persian and family emoji need them.
// eslint-disable-next-line no-misleading-character-class
const UNSEEN = /[\p{Cc}\p{Cs}\u00AD\u115F\u1160\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\u2800\u3164\uFEFF\uFFA0]/gu;

// A name for other people to read, or null when nothing visible is left or it is too long.
export function cleanName(raw: unknown, max: number): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.normalize('NFC').replace(/\s+/g, ' ').replace(UNSEEN, '').trim();
  return name.length <= max && /[\p{L}\p{N}\p{P}\p{S}]/u.test(name) ? name : null;
}
