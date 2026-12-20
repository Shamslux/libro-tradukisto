import test from 'node:test';
import assert from 'node:assert/strict';
import * as cheerio from 'cheerio';
import { EpubProcessor, renderSegmentPreview } from '../dist/index.js';

const processor = new EpubProcessor();
const chapterId = 'fixture.xhtml';

const document = body => `
<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml">
<head><title>Fixture</title></head>
<body>${body}</body>
</html>`.trim();

const extract = (source, max = 2500) =>
  processor.splitIntoBlocks(source, chapterId, max);

const segments = source =>
  extract(source).flatMap(block => block.segments);

const identity = source =>
  extract(source).map(block => ({
    id: block.id,
    segments: block.segments.map(segment => ({
      id: segment.id,
      translatedText: segment.original,
    })),
  }));

const reconstruct = (source, blocks = identity(source)) =>
  processor.reconstructHtml(
    source, blocks, false, chapterId
  );

const parse = source =>
  cheerio.load(source, {
    xml: { xmlMode: true, decodeEntities: true },
  });

test('LT-REG-001: joins typographically fragmented words', () => {
  const source = document(
    '<p>T<span class="smallcaps">HE</span> ' +
    'U<span class="smallcaps">NIVERSITY</span></p>'
  );

  const preview = extract(source)
    .map(block => block.rawHtml).join('\n\n');

  assert.ok(preview.includes('THE UNIVERSITY'));
});

test('LT-REG-002: preserves inline text order', () => {
  const source = document(
    '<p>One <span>two</span> <span>three</span>.</p>'
  );

  const $ = parse(reconstruct(source));

  assert.equal($('p').text(), 'One two three.');
});

test('LT-REG-003: preserves italic markup', () => {
  const source = document(
    '<p>A <i class="emphasis">word</i>.</p>'
  );

  const $ = parse(reconstruct(source));

  assert.equal($('i').text(), 'word');
  assert.equal($('i').attr('class'), 'emphasis');
});

test('LT-REG-004: preserves bold markup', () => {
  const source = document(
    '<p>A <b>strong</b> statement.</p>'
  );

  const $ = parse(reconstruct(source));

  assert.equal($('b').text(), 'strong');
});

test('LT-REG-005: preserves footnote references', () => {
  const source = document(
    '<p>A sentence<a href="#note1"><sup>1</sup></a>.</p>' +
    '<p id="note1">A footnote.</p>'
  );

  const $ = parse(reconstruct(source));

  assert.equal($('a').attr('href'), '#note1');
  assert.equal($('sup').text(), '1');
  assert.equal($('#note1').text(), 'A footnote.');
});

test('LT-REG-006: preserves empty pagination anchors', () => {
  const source = document(
    '<p><a id="page_iv"></a>Some text.</p>'
  );

  const $ = parse(reconstruct(source));

  assert.equal($('#page_iv').length, 1);
  assert.equal($('#page_iv').text(), '');
});

test('LT-REG-007: preserves hyperlink attributes', () => {
  const source = document(
    '<p>Visit <a href="https://example.org">this site</a>.</p>'
  );

  const $ = parse(reconstruct(source));

  assert.equal($('a').attr('href'), 'https://example.org');
});

test('LT-REG-008: identity reconstruction preserves ISBN', () => {
  const source = document(
    '<p>ISBN: 978-0-226-12584-8</p>'
  );

  const $ = parse(reconstruct(source));

  assert.equal($('p').text(), 'ISBN: 978-0-226-12584-8');
});

test('LT-REG-009: preserves Unicode text', () => {
  const value = 'Esperanto: eĥoŝanĝo ĉiuĵaŭde. Ελληνικά. שלום.';
  const source = document(`<p>${value}</p>`);

  const $ = parse(reconstruct(source));

  assert.equal($('p').text(), value);
});

test('LT-REG-010: preserves image attributes', () => {
  const source = document(
    '<p>Illustration <img src="../images/a.png" alt="Map"/></p>'
  );

  const $ = parse(reconstruct(source));

  assert.equal($('img').attr('src'), '../images/a.png');
  assert.equal($('img').attr('alt'), 'Map');
});

test('LT-REG-011: applies translations by stable segment ID', () => {
  const source = document('<p>Hello <b>world</b>.</p>');

  const translated = identity(source).map(block => ({
    ...block,
    segments: block.segments.map(segment => ({
      ...segment,
      translatedText:
        segment.translatedText === 'Hello ' ? 'Ola ' :
        segment.translatedText === 'world' ? 'mundo' :
        segment.translatedText,
    })).reverse(),
  }));

  const $ = parse(reconstruct(source, translated));

  assert.equal($('p').text(), 'Ola mundo.');
  assert.equal($('b').text(), 'mundo');
});

test('LT-REG-012: separates distinct paragraphs', () => {
  const source = document(
    '<p>First paragraph.</p><p>Second paragraph.</p>'
  );

  const preview = extract(source)
    .map(block => block.rawHtml).join('\n\n');

  assert.ok(
    preview.includes('First paragraph.\n\nSecond paragraph.')
  );
});

test('LT-REG-013: rejects missing and duplicate translations', () => {
  const source = document('<p>Hello world.</p>');

  assert.throws(
    () => reconstruct(source, []),
    /Incomplete translation/
  );

  const blocks = identity(source);
  blocks[0].segments.push({ ...blocks[0].segments[0] });

  assert.throws(
    () => reconstruct(source, blocks),
    /Duplicate translation segment/
  );
});

test('LT-REG-014: escapes provider-supplied markup', () => {
  const source = document('<p>Hello.</p>');
  const blocks = identity(source);

  for (const block of blocks) {
    for (const segment of block.segments) {
      if (segment.translatedText === 'Hello.') {
        segment.translatedText = '<script>alert(1)</script>';
      }
    }
  }

  const $ = parse(reconstruct(source, blocks));

  assert.equal($('script').length, 0);
  assert.equal($('p').text(), '<script>alert(1)</script>');
});

test('LT-REG-015: preserves whitespace between inline elements in preview', () => {
  const source = document(
    '<p><b>Hello</b> <i>world</i></p>'
  );

  const preview = extract(source)
    .map(block => block.rawHtml).join('\n\n');

  assert.ok(preview.includes('Hello world'));
});

test('LT-REG-016: inline segments share a semantic passage', () => {
  const source = document(
    '<p>T<span>HE</span> U<span>NIVERSITY</span></p>'
  );

  const paragraphSegments = segments(source)
    .filter(segment => segment.path.includes('/p['));

  assert.equal(paragraphSegments.length, 4);
  assert.equal(
    new Set(paragraphSegments.map(s => s.passageId)).size,
    1
  );

  assert.equal(
    renderSegmentPreview(paragraphSegments),
    'THE UNIVERSITY'
  );
});

test('LT-REG-017: translated preview preserves inline spaces', () => {
  const source = document(
    '<p><b>Hello</b> <i>world</i></p>'
  );

  const nodes = segments(source)
    .filter(segment => segment.path.includes('/p['));

  const translated = {
    [nodes[0].id]: 'Ola',
    [nodes[1].id]: 'mundo',
  };

  assert.equal(
    renderSegmentPreview(nodes, translated),
    'Ola mundo'
  );
});

test('LT-REG-018: whitespace metadata does not change segment IDs', () => {
  const source = document(
    '<p><b>Hello</b> <i>world</i></p>'
  );

  const nodes = segments(source);

  assert.deepEqual(
    nodes.map(node => node.id),
    [
      `${chapterId}::t0`,
      `${chapterId}::t1`,
      `${chapterId}::t2`,
    ]
  );

  assert.equal(nodes[2].separatorBefore, ' ');
});

test('LT-REG-019: distinct paragraphs have distinct passage IDs', () => {
  const source = document(
    '<p>First.</p><p>Second.</p>'
  );

  const nodes = segments(source)
    .filter(segment => segment.path.includes('/p['));

  assert.notEqual(nodes[0].passageId, nodes[1].passageId);

  assert.equal(
    renderSegmentPreview(nodes),
    'First.\n\nSecond.'
  );
});

test('LT-REG-020: reconstruction does not duplicate whitespace', () => {
  const source = document(
    '<p><b>Hello</b> <i>world</i></p>'
  );

  const $ = parse(reconstruct(source));

  assert.equal($('p').text(), 'Hello world');
  assert.equal($('b').text(), 'Hello');
  assert.equal($('i').text(), 'world');
});
