// Small synthetic text PDFs, generated locally so tests need no downloads.
export function textPDF(pages) {
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', ''];
  const children = [];
  for (const lines of pages) {
    const page = objects.length + 1, stream = page + 1;
    children.push(`${page} 0 R`);
    const content = `BT /F1 10 Tf 45 780 Td 13 TL ${lines.map((line, i) => `${i ? 'T* ' : ''}(${line.replace(/[()\\]/g, char => `\\${char}`)}) Tj`).join('\n')} ET`;
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 842] /Resources << /Font << /F1 ${2 + pages.length * 2 + 1} 0 R >> >> /Contents ${stream} 0 R >>`);
    objects.push(`<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`);
  }
  objects[1] = `<< /Type /Pages /Count ${pages.length} /Kids [${children.join(' ')}] >>`;
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((value, i) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${i + 1} 0 obj\n${value}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(pdf);
}
