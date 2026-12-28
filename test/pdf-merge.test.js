import { test } from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { mergePdfs } from '../src/main/pdf-merge.js';
import { pdfText } from '../src/main/pdf-text.js';

const page = (text) => `BT /F1 12 Tf 10 10 Td (${text}) Tj ET`;
const FONT = '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>';
// A plain file: its page inherits the size and font from the tree.
const plain = (text, more = '') =>
  Buffer.from(
    `%PDF-1.4\n1 0 obj\n<</Type/Catalog/Pages 2 0 R>>\nendobj\n2 0 obj\n<</Type/Pages/Kids[3 0 R]/Count 1/MediaBox[0 0 200 100]/Resources<</Font<</F1 5 0 R>>>>>>\nendobj\n3 0 obj\n<</Type/Page/Parent 2 0 R/Contents 4 0 R/Note(see 1 0 R \\) here)>>\nendobj\n4 0 obj\n<</Length 6 0 R>>\nstream\n${page(text)}\nendstream\nendobj\n5 0 obj\n${FONT}\nendobj\n6 0 obj\n${page(text).length}\nendobj\n7 0 obj\n<</Unused true>>\nendobj\n${more}trailer\n<</Root 1 0 R/Size 8>>\nstartxref\n0\n%%EOF`,
    'latin1',
  );
// Its objects packed, as newer programs write them.
function packed(text) {
  const objects = [[1, '<</Type/Catalog/Pages 2 0 R>>'], [2, '<</Type/Pages/Kids[3 0 R]/Count 1>>'], [3, '<</Type/Page/MediaBox[0 0 200 100]/Parent 2 0 R/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>'], [5, FONT]];
  let at = 0;
  const index = objects.map(([n, o]) => [n, (at += o.length + 1) - o.length - 1].join(' ')).join(' ') + ' ';
  const pack = zlib.deflateSync(Buffer.from(index + objects.map(([, o]) => o).join(' '), 'latin1'));
  const body = zlib.deflateSync(Buffer.from(page(text)));
  return Buffer.concat([
    Buffer.from(`%PDF-1.5\n4 0 obj\n<</Filter/FlateDecode/Length ${body.length}>>\nstream\r\n`),
    body,
    Buffer.from(`\nendstream\nendobj\n9 0 obj\n<</Type/ObjStm/N 4/First ${index.length}/Filter/FlateDecode/Length ${pack.length}>>\nstream\n`),
    pack,
    Buffer.from('\nendstream\nendobj\n10 0 obj\n<</Type/XRef/Root 1 0 R/Size 11/Length 0>>\nstream\n\nendstream\nendobj\nstartxref\n0\n%%EOF'),
  ]);
}

test('PDFs follow one another with all their pages, whatever way they are written', () => {
  const { bytes, pages } = mergePdfs([plain('bir'), packed('iki'), plain('uc')]);
  const s = bytes.toString('latin1');
  assert.equal(pages, 3);
  const text = pdfText(bytes);
  assert.ok(text.indexOf('bir') < text.indexOf('iki') && text.indexOf('iki') < text.indexOf('uc'), text);
  // Text that only looks like a reference stays; what no page uses is left out.
  assert.ok(s.includes('(see 1 0 R \\) here)'));
  assert.ok(!s.includes('Unused'));
  // Every place in the table is where that object is.
  const from = Number(/startxref\n(\d+)/.exec(s)[1]);
  const table = s.slice(from).match(/\d{10} 00000 n/g).map((x) => Number(x.slice(0, 10)));
  table.forEach((at, i) => assert.ok(s.startsWith(`${i + 1} 0 obj`, at), `object ${i + 1}`));
  // Joined ones can be joined again.
  assert.equal(mergePdfs([bytes, bytes]).pages, 6);
});

test('of a changed PDF the last state is taken; a locked or broken one is refused', () => {
  const changed = plain('eski', `4 0 obj\n<</Length ${page('yeni').length}>>\nstream\n${page('yeni')}\nendstream\nendobj\n`);
  assert.match(pdfText(mergePdfs([changed]).bytes), /yeni/);
  assert.doesNotMatch(pdfText(mergePdfs([changed]).bytes), /eski/);
  assert.throws(() => mergePdfs([Buffer.from(plain('a').toString('latin1').replace('/Size 8', '/Encrypt 7 0 R'), 'latin1')]), /parolalı/);
  assert.throws(() => mergePdfs([Buffer.from('resim')]), /PDF değil/);
  assert.throws(() => mergePdfs([]), /yok/);
});
