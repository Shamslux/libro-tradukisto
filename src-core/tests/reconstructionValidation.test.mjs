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


import {
  validateReconstructedChapter,
} from '../dist/reconstruction/reconstructionValidation.js';


function assertAccepted(request, candidate) {
  assert.doesNotThrow(
    () => validateReconstructedChapter(request, candidate),
  );
}

function assertRejected(request, candidate) {
  assert.throws(
    () => validateReconstructedChapter(request, candidate),
    /Reconstruction validation failed/i,
  );
}

test('LT-REG-393: accepts independently supplied plain reconstruction', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assertAccepted(
    fixture(source, 'Alfa'),
    prefix + '<p>Alfa</p>' + suffix,
  );
});

test('LT-REG-394: accepts independently supplied formatted reconstruction', () => {
  const source =
    prefix + '<p>Read <i>this</i> book.</p>' + suffix;

  assertAccepted(
    fixture(source, 'Leia este livro.', [[5, 9]]),
    prefix + '<p>Leia <i>este</i> livro.</p>' + suffix,
  );
});

test('LT-REG-395: accepts valid nested reconstruction', () => {
  const source =
    prefix + '<p><b><i>Alpha</i></b>.</p>' + suffix;

  assertAccepted(
    fixture(source, 'Alfa.', [[0, 4], [0, 4]]),
    prefix + '<p><b><i>Alfa</i></b>.</p>' + suffix,
  );
});

test('LT-REG-396: rejects incorrect translated text', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa'),
    prefix + '<p>Bravo</p>' + suffix,
  );
});

test('LT-REG-397: rejects missing translated text', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa Bravo'),
    prefix + '<p>Alfa</p>' + suffix,
  );
});

test('LT-REG-398: rejects duplicated translated text', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa'),
    prefix + '<p>Alfa Alfa</p>' + suffix,
  );
});

test('LT-REG-399: rejects removed inline formatting', () => {
  const source =
    prefix + '<p><i>Alpha</i></p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa', [[0, 4]]),
    prefix + '<p>Alfa</p>' + suffix,
  );
});

test('LT-REG-400: rejects substituted inline tags', () => {
  const source =
    prefix + '<p><i>Alpha</i></p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa', [[0, 4]]),
    prefix + '<p><b>Alfa</b></p>' + suffix,
  );
});

test('LT-REG-401: rejects injected inline elements', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa'),
    prefix + '<p><b>Alfa</b></p>' + suffix,
  );
});

test('LT-REG-402: rejects changed inline attributes', () => {
  const source =
    prefix + '<p><i class="original">Alpha</i></p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa', [[0, 4]]),
    prefix + '<p><i class="changed">Alfa</i></p>' + suffix,
  );
});

test('LT-REG-403: rejects changed passage root attributes', () => {
  const source =
    prefix + '<p id="original">Alpha</p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa'),
    prefix + '<p id="changed">Alfa</p>' + suffix,
  );
});

test('LT-REG-404: rejects altered formatting hierarchy', () => {
  const source =
    prefix + '<p><b><i>Alpha</i></b></p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa', [[0, 4], [0, 4]]),
    prefix + '<p><i><b>Alfa</b></i></p>' + suffix,
  );
});

test('LT-REG-405: rejects formatting applied to the wrong target interval', () => {
  const source =
    prefix + '<p><i>Alpha</i> Bravo</p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa Bravo', [[0, 4]]),
    prefix + '<p>Alfa <i>Bravo</i></p>' + suffix,
  );
});

test('LT-REG-406: rejects changed neighboring passages', () => {
  const source =
    prefix + '<p>Alpha</p><p>Keep</p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa'),
    prefix + '<p>Alfa</p><p>Changed</p>' + suffix,
  );
});

test('LT-REG-407: rejects removed external resources', () => {
  const source =
    prefix + '<p>Alpha</p><img src="cover.jpg"/>' + suffix;

  assertRejected(
    fixture(source, 'Alfa'),
    prefix + '<p>Alfa</p>' + suffix,
  );
});

test('LT-REG-408: rejects modified external references', () => {
  const source =
    prefix + '<p>Alpha</p><a href="#note">Note</a>' + suffix;

  assertRejected(
    fixture(source, 'Alfa'),
    prefix + '<p>Alfa</p><a href="#other">Note</a>' + suffix,
  );
});

test('LT-REG-409: rejects changed external comments', () => {
  const source =
    prefix + '<p>Alpha</p><!-- keep -->' + suffix;

  assertRejected(
    fixture(source, 'Alfa'),
    prefix + '<p>Alfa</p><!-- changed -->' + suffix,
  );
});

test('LT-REG-410: accepts correctly escaped translated characters', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assertAccepted(
    fixture(source, 'A & B < C'),
    prefix + '<p>A &amp; B &lt; C</p>' + suffix,
  );
});

test('LT-REG-411: accepts Unicode target formatting coordinates', () => {
  const source =
    prefix + '<p><i>Alpha</i></p>' + suffix;

  assertAccepted(
    fixture(source, '\u{1F600} Alfa', [[2, 6]]),
    prefix + '<p>\u{1F600} <i>Alfa</i></p>' + suffix,
  );
});

test('LT-REG-412: rejects lexical changes outside the selected passage', () => {
  const source =
    prefix + "<p>Alpha</p><div class='keep'>A &#38; B</div>" +
    suffix;

  const candidate =
    prefix + '<p>Alfa</p><div class="keep">A &amp; B</div>' +
    suffix;

  assertRejected(
    fixture(source, 'Alfa'),
    candidate,
  );
});


test('LT-REG-437: rejects duplicate attributes in candidate markup', () => {
  const source =
    prefix + '<p><i class="keep">Alpha</i></p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa', [[0, 4]]),
    prefix +
    '<p><i class="keep" class="keep">Alfa</i></p>' +
    suffix,
  );
});

test('LT-REG-438: rejects unquoted candidate attributes', () => {
  const source =
    prefix + '<p><i class="keep">Alpha</i></p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa', [[0, 4]]),
    prefix + '<p><i class=keep>Alfa</i></p>' + suffix,
  );
});

test('LT-REG-439: rejects unescaped candidate ampersands', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assertRejected(
    fixture(source, 'A & B'),
    prefix + '<p>A & B</p>' + suffix,
  );
});

test('LT-REG-440: rejects undeclared candidate entities', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assertRejected(
    fixture(source, '&unknown;'),
    prefix + '<p>&unknown;</p>' + suffix,
  );
});

test('LT-REG-441: rejects malformed original documents', () => {
  const source =
    prefix + '<p>Alpha</p><img src=cover.jpg/>' + suffix;

  assertRejected(
    fixture(source, 'Alfa'),
    prefix + '<p>Alfa</p><img src=cover.jpg/>' + suffix,
  );
});

test('LT-REG-442: rejects unsupported original internal DTDs', () => {
  const declaration =
    '<!DOCTYPE html [<!ENTITY custom "Alpha">]>';

  const source =
    declaration + prefix + '<p>Alpha</p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa'),
    declaration + prefix + '<p>Alfa</p>' + suffix,
  );
});

test('LT-REG-443: accepts valid external doctype preservation', () => {
  const declaration =
    '<!DOCTYPE html SYSTEM "https://example.invalid/book.dtd">\n';

  const source =
    declaration + prefix + '<p>Alpha</p>' + suffix;

  assertAccepted(
    fixture(source, 'Alfa'),
    declaration + prefix + '<p>Alfa</p>' + suffix,
  );
});

test('LT-REG-444: accepts valid escaped entity-like target text', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assertAccepted(
    fixture(source, '&unknown;'),
    prefix + '<p>&amp;unknown;</p>' + suffix,
  );
});


test('LT-REG-465: rejects literal CR in candidate text', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assertRejected(
    fixture(source, 'A\rB'),
    prefix + '<p>A\rB</p>' + suffix,
  );
});

test('LT-REG-466: rejects literal CRLF in candidate text', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assertRejected(
    fixture(source, 'A\r\nB'),
    prefix + '<p>A\r\nB</p>' + suffix,
  );
});

test('LT-REG-467: accepts encoded CR in candidate text', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assertAccepted(
    fixture(source, 'A\rB'),
    prefix + '<p>A&#xD;B</p>' + suffix,
  );
});

test('LT-REG-468: accepts ordinary LF and TAB in candidate text', () => {
  const source = prefix + '<p>Alpha</p>' + suffix;

  assertAccepted(
    fixture(source, 'A\nB\tC'),
    prefix + '<p>A\nB\tC</p>' + suffix,
  );
});

test('LT-REG-469: rejects literal CR in original passage text', () => {
  const source =
    prefix + '<p>Alpha\rBeta</p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa Beta'),
    prefix + '<p>Alfa Beta</p>' + suffix,
  );
});

test('LT-REG-470: rejects literal CRLF in original passage text', () => {
  const source =
    prefix + '<p>Alpha\r\nBeta</p>' + suffix;

  assertRejected(
    fixture(source, 'Alfa Beta'),
    prefix + '<p>Alfa Beta</p>' + suffix,
  );
});

test('LT-REG-471: rejects normalization-sensitive source inline attributes', () => {
  for (const separator of ['\r', '\r\n', '\n', '\t']) {
    const source =
      prefix +
      `<p><i title="A${separator}B">Alpha</i></p>` +
      suffix;

    const encoded = separator
      .replace(/\r/g, '&#xD;')
      .replace(/\n/g, '&#xA;')
      .replace(/\t/g, '&#x9;');

    assertRejected(
      fixture(source, 'Alfa', [[0, 4]]),
      prefix +
      `<p><i title="A${encoded}B">Alfa</i></p>` +
      suffix,
    );
  }
});

test('LT-REG-472: rejects normalization-sensitive candidate inline attributes', () => {
  const source =
    prefix +
    '<p><i title="A&#x9;B">Alpha</i></p>' +
    suffix;

  assertRejected(
    fixture(source, 'Alfa', [[0, 4]]),
    prefix +
    '<p><i title="A\tB">Alfa</i></p>' +
    suffix,
  );
});

test('LT-REG-473: accepts equivalent encoded inline attributes', () => {
  const source =
    prefix +
    '<p><i title="A&#xD;&#xA;&#x9;B">Alpha</i></p>' +
    suffix;

  assertAccepted(
    fixture(source, 'Alfa', [[0, 4]]),
    prefix +
    '<p><i title="A&#13;&#10;&#9;B">Alfa</i></p>' +
    suffix,
  );
});

test('LT-REG-474: preserves normalization-sensitive content outside selected passage', () => {
  const before =
    prefix + '\r\n<p title="A\tB">Before\r\nText</p>\r\n';

  const after =
    '\r\n<p>After\rText</p>\r\n' + suffix;

  const source = before + '<p>Alpha</p>' + after;

  assertAccepted(
    fixture(source, 'Alfa', [], 1),
    before + '<p>Alfa</p>' + after,
  );
});
