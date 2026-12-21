import test from 'node:test';
import assert from 'node:assert/strict';

import { EpubProcessor } from '../dist/index.js';

import {
  buildPassageCoordinates,
} from '../dist/alignment/textCoordinates.js';

import {
  projectAnnotations,
} from '../dist/alignment/annotationProjection.js';

import {
  reconstructChapterPassage,
} from '../dist/reconstruction/chapterReconstruction.js';

const processor = new EpubProcessor();

const prefix =
  '<html xmlns="http://www.w3.org/1999/xhtml"><body>';

const suffix = '</body></html>';

function fixture(
  originalXhtml,
  translatedText,
  targetRanges = [],
  passageIndex = 0,
) {
  const chapterId = 'chapter-reconstruction-fixture';

  const segments = processor
    .splitIntoBlocks(originalXhtml, chapterId)
    .flatMap(block => block.segments);

  const passageIds = [
    ...new Set(segments.map(segment => segment.passageId)),
  ];

  const passageId = passageIds[passageIndex];

  assert.ok(passageId);

  const passage = buildPassageCoordinates(
    segments.filter(segment => segment.passageId === passageId),
  );

  const annotations = processor
    .extractInlineAnnotations(originalXhtml, chapterId)
    .filter(annotation => annotation.passageId === passageId);

  const projections = projectAnnotations(passage, annotations);

  assert.equal(projections.length, targetRanges.length);

  const decisions = projections.map((projection, index) => {
    assert.equal(projection.status, 'resolved');

    return {
      annotationId: projection.annotation.id,
      status: 'matched',
      candidate: {
        targetRange: {
          start: targetRanges[index][0],
          end: targetRanges[index][1],
        },
        evidence: 'Explicit chapter reconstruction fixture',
      },
    };
  });

  return {
    originalXhtml,
    chapterId,
    alignmentRequest: {
      passage,
      translatedText,
      projections,
    },
    alignmentResult: {
      strategyId: 'chapter-reconstruction-fixture',
      decisions,
    },
  };
}

test('LT-REG-377: replaces one plain passage', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assert.equal(
    reconstructChapterPassage(fixture(source, 'Alfa')),
    prefix + '<p>Alfa</p>' + suffix,
  );
});

test('LT-REG-378: preserves passage root attributes verbatim', () => {
  const source =
    prefix + "<p id='p1' class = 'body'>Alpha</p>" + suffix;

  assert.equal(
    reconstructChapterPassage(fixture(source, 'Alfa')),
    prefix + "<p id='p1' class = 'body'>Alfa</p>" + suffix,
  );
});

test('LT-REG-379: reconstructs inline formatting in the chapter', () => {
  const source =
    prefix + '<p>Read <i>this</i> book.</p>' + suffix;

  assert.equal(
    reconstructChapterPassage(
      fixture(source, 'Leia este livro.', [[5, 9]]),
    ),
    prefix + '<p>Leia <i>este</i> livro.</p>' + suffix,
  );
});

test('LT-REG-380: reconstructs nested formatting in the chapter', () => {
  const source =
    prefix + '<p><b><i>Alpha</i></b>.</p>' + suffix;

  assert.equal(
    reconstructChapterPassage(
      fixture(source, 'Alfa.', [[0, 4], [0, 4]]),
    ),
    prefix + '<p><b><i>Alfa</i></b>.</p>' + suffix,
  );
});

test('LT-REG-381: leaves preceding and following passages untouched', () => {
  const source =
    prefix + '<p>First</p><p>Alpha</p><p>Last</p>' + suffix;

  assert.equal(
    reconstructChapterPassage(fixture(source, 'Alfa', [], 1)),
    prefix + '<p>First</p><p>Alfa</p><p>Last</p>' + suffix,
  );
});

test('LT-REG-382: selects the correct duplicate passage', () => {
  const source =
    prefix + '<p>Alpha</p><p>Alpha</p><p>Alpha</p>' + suffix;

  assert.equal(
    reconstructChapterPassage(fixture(source, 'Alfa', [], 1)),
    prefix + '<p>Alpha</p><p>Alfa</p><p>Alpha</p>' + suffix,
  );
});

test('LT-REG-383: preserves unrelated resources and references', () => {
  const before =
    '<div><img src="cover.jpg" alt="Cover" /></div>';

  const after =
    '<div><a href="#note">Note</a></div>';

  const source =
    prefix + before + '<p>Alpha</p>' + after + suffix;

  assert.equal(
    reconstructChapterPassage(fixture(source, 'Alfa')),
    prefix + before + '<p>Alfa</p>' + after + suffix,
  );
});

test('LT-REG-384: preserves declarations comments and whitespace', () => {
  const before =
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<!-- chapter comment -->\n' +
    prefix + '\n  ';

  const after = '\n' + suffix + '\n';

  const source = before + '<p>Alpha</p>' + after;

  assert.equal(
    reconstructChapterPassage(fixture(source, 'Alfa')),
    before + '<p>Alfa</p>' + after,
  );
});

test('LT-REG-385: preserves unrelated lexical XML representation', () => {
  const before =
    prefix + "<div class='original' >A &#38; B</div>";

  const after = '<!-- keep -->' + suffix;

  const source = before + '<p>Alpha</p>' + after;

  const request = fixture(source, 'Alfa');

  assert.equal(
    request.alignmentRequest.passage.text,
    'Alpha',
  );

  assert.equal(
    reconstructChapterPassage(request),
    before + '<p>Alfa</p>' + after,
  );
});

test('LT-REG-386: handles greater-than inside quoted attributes', () => {
  const opening = '<p title="A > B">';

  const source = prefix + opening + 'Alpha</p>' + suffix;

  assert.equal(
    reconstructChapterPassage(fixture(source, 'Alfa')),
    prefix + opening + 'Alfa</p>' + suffix,
  );
});

test('LT-REG-387: preserves supplementary Unicode before the passage', () => {
  const before = prefix + '<!-- \u{1F600} -->';

  const source = before + '<p>Alpha</p>' + suffix;

  assert.equal(
    reconstructChapterPassage(fixture(source, 'Alfa')),
    before + '<p>Alfa</p>' + suffix,
  );
});

test('LT-REG-388: escapes translated markup in the document', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assert.equal(
    reconstructChapterPassage(fixture(source, '<b>Alfa</b> &')),
    prefix + '<p>&lt;b&gt;Alfa&lt;/b&gt; &amp;</p>' + suffix,
  );
});

test('LT-REG-389: blocks unsupported content inside the selected passage', () => {
  const source =
    prefix + '<p>Alpha<!-- keep -->Bravo</p>' + suffix;

  assert.throws(
    () => reconstructChapterPassage(fixture(source, 'Alfa Bravo')),
    /Source DOM coverage blocked/i,
  );
});

test('LT-REG-390: rejects fabricated passage paths', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;
  const request = fixture(source, 'Alfa');

  const invalid = {
    ...request,
    alignmentRequest: {
      ...request.alignmentRequest,
      passage: {
        ...request.alignmentRequest.passage,
        passageId: '/root[999]',
      },
    },
  };

  assert.throws(
    () => reconstructChapterPassage(invalid),
    /Source passage not found/i,
  );
});

test('LT-REG-391: rejects invalid translated XML characters', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assert.throws(
    () => reconstructChapterPassage(fixture(source, 'Alfa\u0000')),
    /Invalid XML character/i,
  );
});

test('LT-REG-392: reconstruction is deterministic and immutable', () => {
  const source =
    prefix + '<p><i>Alpha</i></p>' + suffix;

  const request = fixture(source, 'Alfa', [[0, 4]]);

  function freeze(value) {
    if (value !== null && typeof value === 'object') {
      for (const child of Object.values(value)) {
        freeze(child);
      }

      Object.freeze(value);
    }

    return value;
  }

  freeze(request);

  const before = JSON.stringify(request);

  for (let index = 0; index < 5; index += 1) {
    assert.equal(
      reconstructChapterPassage(request),
      prefix + '<p><i>Alfa</i></p>' + suffix,
    );
  }

  assert.equal(JSON.stringify(request), before);
});
