import JSZip from 'jszip';
import { PPTAmaAnnotationGenerator } from '../src/infrastructure/parsing/PPTAmaAnnotationGenerator';

type ShapeSpec = {
  id: number;
  x: number;
  y: number;
  paragraphs?: string[];
  table?: string[][];
  hidden?: boolean;
  groupChildren?: ShapeSpec[];
};

type SlideSpec = {
  show?: boolean;
  shapes: ShapeSpec[];
};

describe('PPTAmaAnnotationGenerator', () => {
  it('generates AMA annotations in deterministic reading order', async () => {
    const buffer = await buildPptx([
      {
        shapes: [
          { id: 20, x: 3000, y: 5000, paragraphs: ['Patient Population'] },
          { id: 10, x: 1000, y: 1000, paragraphs: ['Study Overview'] },
          { id: 30, x: 1000, y: 5000, paragraphs: ['Primary Endpoint'] }
        ]
      }
    ]);

    const generator = new PPTAmaAnnotationGenerator();
    const result = await generator.generateFromBuffer('deck.pptx', buffer);

    expect(result.map((item) => item.annotation)).toEqual([
      'deck.pptx/1/1/1',
      'deck.pptx/1/2/1',
      'deck.pptx/1/3/1'
    ]);
    expect(result.map((item) => item.text)).toEqual([
      'Study Overview',
      'Primary Endpoint',
      'Patient Population'
    ]);
  });

  it('treats each bullet paragraph as a separate AMA paragraph', async () => {
    const buffer = await buildPptx([
      {
        shapes: [
          {
            id: 10,
            x: 1000,
            y: 1000,
            paragraphs: ['Inclusion Criteria', 'Exclusion Criteria', 'Nested Child']
          }
        ]
      }
    ]);

    const generator = new PPTAmaAnnotationGenerator();
    const result = await generator.generateFromBuffer('deck.pptx', buffer);

    expect(result.map((item) => item.annotation)).toEqual([
      'deck.pptx/1/1/1',
      'deck.pptx/1/2/1',
      'deck.pptx/1/3/1'
    ]);
  });

  it('extracts grouped text boxes and tables in slide order', async () => {
    const buffer = await buildPptx([
      {
        shapes: [
          {
            id: 50,
            x: 1000,
            y: 1000,
            groupChildren: [
              { id: 51, x: 1500, y: 1600, paragraphs: ['Grouped Parent'] },
              { id: 52, x: 1800, y: 2600, paragraphs: ['Grouped Child'] }
            ]
          },
          {
            id: 60,
            x: 5000,
            y: 5000,
            table: [
              ['Cell A1', 'Cell A2'],
              ['Cell B1', 'Cell B2']
            ]
          }
        ]
      }
    ]);

    const generator = new PPTAmaAnnotationGenerator();
    const result = await generator.generateFromBuffer('deck.pptx', buffer);

    expect(result.map((item) => item.text)).toEqual([
      'Grouped Parent',
      'Grouped Child',
      'Cell A1',
      'Cell A2',
      'Cell B1',
      'Cell B2'
    ]);
  });

  it('ignores hidden slides, hidden shapes, and blank paragraphs', async () => {
    const buffer = await buildPptx([
      {
        shapes: [
          { id: 10, x: 1000, y: 1000, hidden: true, paragraphs: ['Hidden shape'] },
          { id: 20, x: 2000, y: 1000, paragraphs: ['  ', '\t', 'Visible Text'] }
        ]
      },
      {
        show: false,
        shapes: [{ id: 30, x: 1000, y: 1000, paragraphs: ['Hidden Slide Text'] }]
      }
    ]);

    const generator = new PPTAmaAnnotationGenerator();
    const result = await generator.generateFromBuffer('deck.pptx', buffer);

    expect(result).toHaveLength(1);
    expect(result[0].text).toBe('Visible Text');
    expect(result[0].annotation).toBe('deck.pptx/1/1/1');
  });

  it('throws on malformed PPTX files', async () => {
    const generator = new PPTAmaAnnotationGenerator();
    await expect(generator.generateFromBuffer('broken.pptx', Buffer.from('not-a-zip'))).rejects.toThrow(
      'Malformed PPTX: unable to open ZIP container'
    );
  });
});

async function buildPptx(slides: SlideSpec[]): Promise<Buffer> {
  const zip = new JSZip();

  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>' +
      slides
        .map(
          (_slide, index) =>
            `<Override PartName="/ppt/slides/slide${index + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
        )
        .join('') +
      '</Types>'
  );

  zip.file(
    '_rels/.rels',
    '<?xml version="1.0" encoding="UTF-8"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>' +
      '</Relationships>'
  );

  zip.file('ppt/presentation.xml', buildPresentationXml(slides.length));
  zip.file('ppt/_rels/presentation.xml.rels', buildPresentationRels(slides.length));

  slides.forEach((slide, index) => {
    zip.file(`ppt/slides/slide${index + 1}.xml`, buildSlideXml(slide));
  });

  return zip.generateAsync({ type: 'nodebuffer' });
}

function buildPresentationXml(slideCount: number): string {
  const slideIds = Array.from({ length: slideCount }, (_, index) => {
    return `<p:sldId id="${256 + index}" r:id="rId${index + 1}"/>`;
  }).join('');

  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">' +
    `<p:sldIdLst>${slideIds}</p:sldIdLst>` +
    '</p:presentation>'
  );
}

function buildPresentationRels(slideCount: number): string {
  const relationships = Array.from({ length: slideCount }, (_, index) => {
    return `<Relationship Id="rId${index + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${index + 1}.xml"/>`;
  }).join('');

  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    relationships +
    '</Relationships>'
  );
}

function buildSlideXml(slide: SlideSpec): string {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>' +
    `<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"${slide.show === false ? ' show="0"' : ''}>` +
    '<p:cSld>' +
    '<p:spTree>' +
    '<p:nvGrpSpPr><p:cNvPr id="0" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>' +
    '<p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
    slide.shapes.map(buildShapeXml).join('') +
    '</p:spTree>' +
    '</p:cSld>' +
    '</p:sld>'
  );
}

function buildShapeXml(shape: ShapeSpec): string {
  if (shape.groupChildren) {
    return (
      '<p:grpSp>' +
      `<p:nvGrpSpPr><p:cNvPr id="${shape.id}" name="Group ${shape.id}"/></p:nvGrpSpPr>` +
      '<p:grpSpPr>' +
      '<a:xfrm>' +
      `<a:off x="${shape.x}" y="${shape.y}"/>` +
      '<a:ext cx="5000" cy="5000"/>' +
      '<a:chOff x="0" y="0"/>' +
      '<a:chExt cx="5000" cy="5000"/>' +
      '</a:xfrm>' +
      '</p:grpSpPr>' +
      shape.groupChildren.map(buildShapeXml).join('') +
      '</p:grpSp>'
    );
  }

  if (shape.table) {
    return (
      '<p:graphicFrame>' +
      `<p:nvGraphicFramePr><p:cNvPr id="${shape.id}" name="Table ${shape.id}"/></p:nvGraphicFramePr>` +
      `<p:xfrm><a:off x="${shape.x}" y="${shape.y}"/><a:ext cx="3000" cy="3000"/></p:xfrm>` +
      '<a:graphic>' +
      '<a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table">' +
      '<a:tbl>' +
      shape.table
        .map(
          (row) =>
            `<a:tr>${row
              .map(
                (cell) =>
                  `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>${escapeXml(cell)}</a:t></a:r></a:p></a:txBody></a:tc>`
              )
              .join('')}</a:tr>`
        )
        .join('') +
      '</a:tbl>' +
      '</a:graphicData>' +
      '</a:graphic>' +
      '</p:graphicFrame>'
    );
  }

  return (
    '<p:sp>' +
    `<p:nvSpPr><p:cNvPr id="${shape.id}" name="Shape ${shape.id}"${shape.hidden ? ' hidden="1"' : ''}/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>` +
    `<p:spPr><a:xfrm><a:off x="${shape.x}" y="${shape.y}"/><a:ext cx="2000" cy="2000"/></a:xfrm></p:spPr>` +
    '<p:txBody><a:bodyPr/><a:lstStyle/>' +
    (shape.paragraphs || [])
      .map((paragraph) => `<a:p><a:r><a:t>${escapeXml(paragraph)}</a:t></a:r></a:p>`)
      .join('') +
    '</p:txBody>' +
    '</p:sp>'
  );
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}