# PPTX AMA Annotation Generator

This backend includes a dedicated `PPTAmaAnnotationGenerator` for producing AMA annotations from `.pptx` files using OpenXML parsing only.

## Output Format

`<filename>/<slideNumber>/<paragraphNumber>/<lineOrBulletNumber>`

Example:

`deck.pptx/5/3/1`

## Supported Content

- Text boxes
- Placeholders
- Grouped shapes containing text
- Tables
- Bulleted and nested bulleted paragraphs

## Explicitly Ignored

- SmartArt
- Charts
- Speaker notes
- Comments
- Images
- OCR
- Embedded PDFs
- Audio/video
- Animations

## Reading Order

Text containers are processed in deterministic order using:

1. Top to Bottom (`Y` ascending)
2. Left to Right (`X` ascending)
3. Shape Id ascending

## Assumptions

- Each slide is treated as one AMA page.
- Each PowerPoint paragraph (`a:p`) becomes one AMA paragraph.
- `lineOrBulletNumber` is always `1` in V1.
- Table cells participate in slide reading order using table position, then row order, then column order.
- Grouped shapes are supported using group transforms when coordinates are available.

## Edge Cases

- Hidden slides are excluded when the PPTX exposes `show="0"` on the slide XML.
- Hidden shapes are excluded when the PPTX exposes `hidden="1"` on the non-visual shape properties.
- Different producers may serialize grouped shapes or hidden-state metadata slightly differently; this generator is designed for PowerPoint 2016, 2019, Office 365, and common Google Slides exports, but unsupported custom XML variants may need follow-up handling.
- SmartArt and charts are intentionally ignored even if they visually contain text.

## CLI

Run from the backend directory:

`node generate-ama.js sample.pptx`

Or via TypeScript script:

`npm run generate:ama -- sample.pptx`

## Error Handling

- Malformed zip container: throws `Malformed PPTX: unable to open ZIP container`
- Missing OpenXML parts: throws a `Malformed PPTX` error with the missing part path
- Missing slide relationship entries: throws a `Malformed PPTX` error with the missing relationship id