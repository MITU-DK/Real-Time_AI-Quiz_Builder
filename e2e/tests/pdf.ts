// Builds a small real PDF (valid cross-reference table, Helvetica text) so the test needs no binary fixture.
// Each page is a list of text lines; an empty list makes a page with no text at all, like a scanned document.
const escapeText = (line: string) => line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');

export function makePdf(pages: string[][]): Buffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);
  add(''); add('');                                   // 1 catalog, 2 page tree (filled in below)
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'); // 3 font
  const kids = pages.map(lines => {
    const stream = lines.length ? `BT /F1 12 Tf 14 TL 72 720 Td ${lines.map(l => `(${escapeText(l)}) Tj T*`).join(' ')} ET` : '';
    add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${objects.length} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    return objects.length;
  });
  objects[0] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[1] = `<< /Type /Pages /Kids [${kids.map(id => `${id} 0 R`).join(' ')}] /Count ${kids.length} >>`;

  let out = '%PDF-1.4\n';
  const offsets = objects.map((body, index) => { const at = out.length; out += `${index + 1} 0 obj\n${body}\nendobj\n`; return at; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(at => `${String(at).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
