const test = require('node:test');
const assert = require('node:assert/strict');
const { makePdf } = require('./pdfFixtures.cjs');
const material = require('../src/services/material');

const { extractText, checkMaterial, cleanText, chunkText, selectChunks, findSnippet, MaterialError } = material;
const file = (buffer, originalname) => ({ buffer, originalname });
const text = (s) => Buffer.from(s, 'utf8');
const rejects = (promiseOrFn, code) =>
  assert.rejects(async () => (typeof promiseOrFn === 'function' ? promiseOrFn() : promiseOrFn),
    (error) => error instanceof MaterialError && error.code === code && error.status === 422 && error.message.length > 10);
const sentence = 'The mitochondria is the organelle that produces most of the cell energy as ATP.';

test('reads the text of a real one-page PDF', async () => {
  const out = await extractText(file(makePdf([[sentence, 'Ribosomes make proteins.']]), 'bio.pdf'));
  assert.match(out, /mitochondria is the organelle/);
  assert.match(out, /Ribosomes make proteins/);
});

test('reads every page of a three-page PDF in order, without page-number markers', async () => {
  const out = await extractText(file(makePdf([['Alpha page one.'], ['Beta page two.'], ['Gamma page three.']]), 'x.pdf'));
  assert.ok(out.indexOf('Alpha') < out.indexOf('Beta') && out.indexOf('Beta') < out.indexOf('Gamma'));
  assert.doesNotMatch(out, /-- \d+ of \d+ --/);
});

test('reads plain text and Markdown files, with or without a byte-order mark', async () => {
  assert.equal(await extractText(file(text('Plain notes about volcanoes.'), 'notes.txt')), 'Plain notes about volcanoes.');
  assert.match(await extractText(file(text('# Title\n\nSome *markdown* body.'), 'notes.md')), /Some \*markdown\* body/);
  assert.equal(await extractText(file(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), text('With BOM')]), 'b.txt')), 'With BOM');
});

test('a PDF with no text (a scan) is refused and the message says so', async () => {
  await rejects(() => extractText(file(makePdf([[], []]), 'scan.pdf')), 'no_text');
  await assert.rejects(() => extractText(file(makePdf([[]]), 'scan.pdf')), /scanned/i);
});

test('an empty or whitespace-only text file is refused', async () => {
  await rejects(() => extractText(file(Buffer.alloc(0), 'a.txt')), 'no_text');
  await rejects(() => extractText(file(text('  \n\t \n'), 'a.txt')), 'no_text');
});

test('a PDF over 30 pages is refused before its text is read', async () => {
  const thirty = makePdf(Array.from({ length: 30 }, (_, i) => [`Page ${i + 1} content.`]));
  assert.match(await extractText(file(thirty, 'ok.pdf')), /Page 30 content/);
  await rejects(() => extractText(file(makePdf(Array.from({ length: 31 }, () => ['x y z'])), 'big.pdf')), 'too_many_pages');
});

test('the file type comes from the content, not from the name', async () => {
  await rejects(() => extractText(file(text('just text, not a pdf'), 'fake.pdf')), 'unsupported');
  await rejects(() => extractText(file(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 13]), 'notes.txt')), 'unsupported');
  await rejects(() => extractText(file(Buffer.from([0xff, 0xfe, 0x41, 0x00]), 'utf16.txt')), 'unsupported');
  assert.match(await extractText(file(makePdf([[sentence]]), 'renamed.txt')), /mitochondria/);   // a real PDF with a wrong name still works
});

test('a file that starts like a PDF but is damaged is reported as unreadable', async () => {
  await rejects(() => extractText(file(Buffer.from('%PDF-1.4\nthis is not a real document'), 'broken.pdf')), 'unreadable');
});

test('checkMaterial enforces the length rules and returns cleaned text', () => {
  assert.throws(() => checkMaterial('too short'), (e) => e instanceof MaterialError && e.code === 'no_text');
  assert.throws(() => checkMaterial('a '.repeat(60_000)), (e) => e.code === 'too_long');
  const ok = checkMaterial(`${sentence.repeat(3)}\r\n\r\n\r\n\r\nSecond   paragraph\u0000 here.`);
  assert.doesNotMatch(ok, /\r|\u0000|\n{3}| {2}/);
  assert.ok(ok.length > 100);
});

test('cleanText normalises whitespace and control characters only', () => {
  assert.equal(cleanText('  a\t\tb \r\nc\u0007d\n\n\n\ne  '), 'a b\ncd\n\ne');
});

test('chunking splits on paragraph boundaries and never loses text', () => {
  const paragraphs = Array.from({ length: 40 }, (_, i) => `Paragraph ${i}. ${'word '.repeat(60)}`.trim());
  const source = paragraphs.join('\n\n');
  const chunks = chunkText(source, 1000);
  assert.ok(chunks.length > 4);
  assert.ok(chunks.every((chunk) => chunk.length <= 1000));
  assert.equal(chunks.join(' ').replace(/\s+/g, ''), source.replace(/\s+/g, ''));
  // one paragraph longer than the chunk size is still cut, not dropped
  const long = chunkText('x'.repeat(2500), 1000);
  assert.deepEqual(long.map((c) => c.length), [1000, 1000, 500]);
});

test('selectChunks keeps everything that fits and otherwise spreads its picks across the whole material', () => {
  const chunks = Array.from({ length: 20 }, (_, i) => `chunk-${String(i).padStart(2, '0')}-${'.'.repeat(90)}`);
  assert.deepEqual(selectChunks(chunks, 100_000), chunks);
  const picked = selectChunks(chunks, 500);
  assert.ok(picked.join('').length <= 500);
  assert.ok(picked.length >= 3);
  assert.equal(picked[0], chunks[0]);
  assert.ok(chunks.indexOf(picked[picked.length - 1]) >= 10, 'the picks reach the second half of the material');
  assert.deepEqual(picked, chunks.filter((c) => picked.includes(c)), 'picks keep their original order');
});

test('findSnippet matches across case and spacing and returns the source wording', () => {
  const source = 'Photosynthesis happens in the chloroplast.\nIt turns light into chemical energy,  stored as glucose.';
  assert.equal(findSnippet(source, 'it TURNS light into chemical energy, stored as glucose'),
    'It turns light into chemical energy, stored as glucose.'.slice(0, 'It turns light into chemical energy, stored as glucose'.length));
  assert.equal(findSnippet(source, '"Photosynthesis happens in the chloroplast"...'), 'Photosynthesis happens in the chloroplast');
});

test('findSnippet returns null for an invented, too-short or empty snippet', () => {
  const source = 'Photosynthesis happens in the chloroplast. It turns light into chemical energy.';
  assert.equal(findSnippet(source, 'Photosynthesis happens in the nucleus'), null);
  assert.equal(findSnippet(source, 'the'), null);
  assert.equal(findSnippet(source, ''), null);
  assert.equal(findSnippet(source, 42), null);
});

test('findSnippet never returns more than 200 characters', () => {
  const source = `${'Long sentence about cells. '.repeat(30)}`;
  const found = findSnippet(source, source.trim());
  assert.ok(found && found.length <= 200 && source.includes(found));
});

// A few kilobytes of compressed text can unpack to hundreds of megabytes. Reading it must not stop the games on this server.
test('a PDF that is far too heavy is refused while the server keeps answering', async () => {
  const zlib = require('node:zlib');
  const line = 'BT /F1 12 Tf 10 10 Td (hello world) Tj ET\n';
  const packed = zlib.deflateSync(Buffer.from(line.repeat(60e6 / line.length)), { level: 9 });
  const [head, tail] = makePdf([['PLACEHOLDER']]).toString('latin1').split(/<< \/Length \d+ >>\nstream\n.*\nendstream/s);
  const heavy = Buffer.concat([Buffer.from(`${head}<< /Length ${packed.length} /Filter /FlateDecode >>\nstream\n`, 'latin1'), packed, Buffer.from(`\nendstream${tail}`, 'latin1')]);
  assert.ok(heavy.length < 1024 * 1024);
  let last = performance.now(), longest = 0;
  const pulse = setInterval(() => { const now = performance.now(); longest = Math.max(longest, now - last); last = now; }, 10);
  try { await assert.rejects(() => extractText(file(heavy, 'heavy.pdf')), error => error instanceof MaterialError && error.status === 422); }
  finally { clearInterval(pulse); }
  assert.ok(longest < 1000, `the server stood still for ${Math.round(longest)} ms`);
});

test('a normal PDF is still read after a heavy one, and two at once both work', async () => {
  const read = name => extractText(file(makePdf([[`${name} ${sentence}`]]), 'a.pdf'));
  const [a, b] = await Promise.all([read('First'), read('Second')]);
  assert.match(a, /First/); assert.match(b, /Second/);
});
