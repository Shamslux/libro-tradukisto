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
  reconstructPassageContent,
} from '../dist/reconstruction/passageContent.js';

const processor = new EpubProcessor();

function fixture(
  body,
  translatedText,
  targetRanges,
) {
  const chapterId = 'reconstruction-planner-fixture';

  const originalXhtml =
    '<html xmlns="http://www.w3.org/1999/xhtml">' +
    `<body>${body}</body></html>`;

  const segments = processor
    .splitIntoBlocks(originalXhtml, chapterId)
    .flatMap(block => block.segments);

  assert.ok(segments.length > 0);

  const passageId = segments[0].passageId;

  const passage = buildPassageCoordinates(
    segments.filter(
      segment => segment.passageId === passageId,
    ),
  );

  const annotations = processor
    .extractInlineAnnotations(originalXhtml, chapterId)
    .filter(
      annotation => annotation.passageId === passageId,
    );

  const projections = projectAnnotations(
    passage,
    annotations,
  );

  assert.equal(
    projections.length,
    targetRanges.length,
  );

  const decisions = projections.map(
    (projection, index) => {
      assert.equal(projection.status, 'resolved');

      return {
        annotationId: projection.annotation.id,
        status: 'matched',
        candidate: {
          targetRange: {
            start: targetRanges[index][0],
            end: targetRanges[index][1],
          },
          evidence: 'Explicit planner test alignment',
        },
      };
    },
  );

  return {
    originalXhtml,
    chapterId,
    alignmentRequest: {
      passage,
      translatedText,
      projections,
    },
    alignmentResult: {
      strategyId: 'reconstruction-planner-fixture',
      decisions,
    },
  };
}



test('LT-REG-351: reconstructs plain passage content', () => {
  const request = fixture(
    '<p>Plain text.</p>',
    'Texto simples.',
    [],
  );

  assert.equal(
    reconstructPassageContent(request),
    'Texto simples.',
  );
});

test('LT-REG-352: reconstructs italic content', () => {
  const request = fixture(
    '<p>Read <i>this</i> book.</p>',
    'Leia este livro.',
    [[5, 9]],
  );

  assert.equal(
    reconstructPassageContent(request),
    'Leia <i>este</i> livro.',
  );
});

test('LT-REG-353: reconstructs bold content', () => {
  const request = fixture(
    '<p><b>Alpha</b> wins.</p>',
    'Alfa vence.',
    [[0, 4]],
  );

  assert.equal(
    reconstructPassageContent(request),
    '<b>Alfa</b> vence.',
  );
});

test('LT-REG-354: reconstructs independent siblings', () => {
  const request = fixture(
    '<p><b>Alpha</b> and <i>Bravo</i>.</p>',
    'Alfa e Bravo.',
    [[0, 4], [7, 12]],
  );

  assert.equal(
    reconstructPassageContent(request),
    '<b>Alfa</b> e <i>Bravo</i>.',
  );
});

test('LT-REG-355: reconstructs adjacent siblings', () => {
  const request = fixture(
    '<p><b>Alpha</b><i>Bravo</i></p>',
    'AlfaBravo',
    [[0, 4], [4, 9]],
  );

  assert.equal(
    reconstructPassageContent(request),
    '<b>Alfa</b><i>Bravo</i>',
  );
});

test('LT-REG-356: preserves supported typographic markup', () => {
  const request = fixture(
    '<p><span class="smallcaps">Alpha</span></p>',
    'Alfa',
    [[0, 4]],
  );

  assert.equal(
    reconstructPassageContent(request),
    '<span class="smallcaps">Alfa</span>',
  );
});

test('LT-REG-357: preserves original inline attributes', () => {
  const request = fixture(
    '<p><em class="accent" id="e1">Alpha</em></p>',
    'Alfa',
    [[0, 4]],
  );

  assert.equal(
    reconstructPassageContent(request),
    '<em class="accent" id="e1">Alfa</em>',
  );
});

test('LT-REG-358: safely serializes attribute values', () => {
  const request = fixture(
    '<p><i title="A &amp; &quot;B&quot;">Alpha</i></p>',
    'Alfa',
    [[0, 4]],
  );

  assert.equal(
    reconstructPassageContent(request),
    '<i title="A &amp; &quot;B&quot;">Alfa</i>',
  );
});

test('LT-REG-359: supports displaced target intervals', () => {
  const request = fixture(
    '<p><strong>Alpha</strong> wins.</p>',
    'Veja Alfa vencer.',
    [[5, 9]],
  );

  assert.equal(
    reconstructPassageContent(request),
    'Veja <strong>Alfa</strong> vencer.',
  );
});

test('LT-REG-360: reconstructs Unicode code-point intervals', () => {
  const request = fixture(
    '<p><i>Alpha</i></p>',
    '\u{1F600} Alfa',
    [[2, 6]],
  );

  assert.equal(
    reconstructPassageContent(request),
    '\u{1F600} <i>Alfa</i>',
  );
});

test('LT-REG-361: treats translated markup as literal text', () => {
  const request = fixture(
    '<p>Plain text.</p>',
    '<script>x</script> &amp;',
    [],
  );

  assert.equal(
    reconstructPassageContent(request),
    '&lt;script&gt;x&lt;/script&gt; &amp;amp;',
  );
});

test('LT-REG-362: blocks uncovered source DOM content', () => {
  const request = fixture(
    '<p>Alpha<!--keep-->Bravo.</p>',
    'Alfa Bravo.',
    [],
  );

  assert.throws(
    () => reconstructPassageContent(request),
    /Source DOM coverage blocked/i,
  );
});

test('LT-REG-363: blocks unresolved alignment decisions', () => {
  const request = fixture(
    '<p><i>Alpha</i></p>',
    'Alfa',
    [[0, 4]],
  );

  const unresolved = {
    ...request,
    alignmentResult: {
      ...request.alignmentResult,
      decisions: [{
        annotationId:
          request.alignmentRequest.projections[0].annotation.id,
        status: 'unresolved',
        reason: 'No reliable correspondence.',
      }],
    },
  };

  assert.throws(
    () => reconstructPassageContent(unresolved),
    /Reconstruction blocked/i,
  );
});

test('LT-REG-364: rejects invalid XML target characters', () => {
  const request = fixture(
    '<p>Plain text.</p>',
    'Alfa\u0000Bravo',
    [],
  );

  assert.throws(
    () => reconstructPassageContent(request),
    /Invalid XML character/i,
  );
});

test('LT-REG-365: blocks reversed structural order', () => {
  const request = fixture(
    '<p><b>Alpha</b> and <i>Bravo</i>.</p>',
    'Bravo e Alfa.',
    [[8, 12], [0, 5]],
  );

  assert.throws(
    () => reconstructPassageContent(request),
    /Reconstruction blocked:.*structural order/i,
  );
});

test('LT-REG-366: reconstructs deterministically without mutation', () => {
  const request = fixture(
    '<p>Read <i>this</i> book.</p>',
    'Leia este livro.',
    [[5, 9]],
  );

  function freeze(value) {
    if (
      value !== null &&
      typeof value === 'object' &&
      !Object.isFrozen(value)
    ) {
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
      reconstructPassageContent(request),
      'Leia <i>este</i> livro.',
    );
  }

  assert.equal(JSON.stringify(request), before);
});


test('LT-REG-367: reconstructs nested emphasis', () => {
  const request = fixture(
    '<p><b>Alpha <i>Bravo</i> Charlie</b>.</p>',
    'Alfa Bravo Carlos.',
    [[0, 17], [5, 10]],
  );

  assert.equal(
    reconstructPassageContent(request),
    '<b>Alfa <i>Bravo</i> Carlos</b>.',
  );
});

test('LT-REG-368: reconstructs nested equal start offsets', () => {
  const request = fixture(
    '<p><b><i>Alpha</i> Bravo</b>.</p>',
    'Alfa Bravo.',
    [[0, 10], [0, 4]],
  );

  assert.equal(
    reconstructPassageContent(request),
    '<b><i>Alfa</i> Bravo</b>.',
  );
});

test('LT-REG-369: reconstructs nested equal end offsets', () => {
  const request = fixture(
    '<p><b>Alpha <i>Bravo</i></b>.</p>',
    'Alfa Bravo.',
    [[0, 10], [5, 10]],
  );

  assert.equal(
    reconstructPassageContent(request),
    '<b>Alfa <i>Bravo</i></b>.',
  );
});

test('LT-REG-370: reconstructs identical nested intervals', () => {
  const request = fixture(
    '<p><b><i>Alpha</i></b>.</p>',
    'Alfa.',
    [[0, 4], [0, 4]],
  );

  assert.equal(
    reconstructPassageContent(request),
    '<b><i>Alfa</i></b>.',
  );
});

test('LT-REG-371: reconstructs three levels of formatting', () => {
  const request = fixture(
    '<p><strong><em><span class="smallcaps">Alpha</span></em></strong></p>',
    'Alfa',
    [[0, 4], [0, 4], [0, 4]],
  );

  assert.equal(
    reconstructPassageContent(request),
    '<strong><em><span class="smallcaps">Alfa</span></em></strong>',
  );
});

test('LT-REG-372: reconstructs adjacent nested siblings', () => {
  const request = fixture(
    '<p><b><i>Alpha</i><em>Bravo</em></b></p>',
    'AlfaBravo',
    [[0, 9], [0, 4], [4, 9]],
  );

  assert.equal(
    reconstructPassageContent(request),
    '<b><i>Alfa</i><em>Bravo</em></b>',
  );
});

test('LT-REG-373: preserves attributes across nested elements', () => {
  const request = fixture(
    '<p><b class="outer"><i id="inner">Alpha</i></b></p>',
    'Alfa',
    [[0, 4], [0, 4]],
  );

  assert.equal(
    reconstructPassageContent(request),
    '<b class="outer"><i id="inner">Alfa</i></b>',
  );
});

test('LT-REG-374: escapes text inside nested elements', () => {
  const request = fixture(
    '<p><b><i>Alpha</i></b></p>',
    'A & B',
    [[0, 5], [0, 5]],
  );

  assert.equal(
    reconstructPassageContent(request),
    '<b><i>A &amp; B</i></b>',
  );
});

test('LT-REG-375: nested reconstruction ignores projection ordering', () => {
  const request = fixture(
    '<p><b><i>Alpha</i></b></p>',
    'Alfa',
    [[0, 4], [0, 4]],
  );

  const reordered = {
    ...request,
    alignmentRequest: {
      ...request.alignmentRequest,
      projections: [
        ...request.alignmentRequest.projections,
      ].reverse(),
    },
  };

  assert.equal(
    reconstructPassageContent(reordered),
    '<b><i>Alfa</i></b>',
  );
});

test('LT-REG-376: nested reconstruction ignores decision ordering', () => {
  const request = fixture(
    '<p><b><i>Alpha</i></b></p>',
    'Alfa',
    [[0, 4], [0, 4]],
  );

  const reordered = {
    ...request,
    alignmentResult: {
      ...request.alignmentResult,
      decisions: [
        ...request.alignmentResult.decisions,
      ].reverse(),
    },
  };

  assert.equal(
    reconstructPassageContent(reordered),
    '<b><i>Alfa</i></b>',
  );
});
