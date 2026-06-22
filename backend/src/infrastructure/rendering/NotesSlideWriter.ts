import JSZip from 'jszip';
import { XMLParser, XMLBuilder } from 'fast-xml-parser';

/**
 * NotesSlideWriter - Injects user annotations into PowerPoint native notes section
 * 
 * Handles:
 * - Reading existing notes from notesSlide XML
 * - Writing new notes to notesSlide XML
 * - Creating missing notesSlide files
 * - Updating relationship files
 * - Preserving PPTX structure integrity
 */

export interface NoteContent {
  slideNumber: number;
  noteText: string;
  author?: string;
  timestamp?: string;
}

export class NotesSlideWriter {
  private parser: XMLParser;
  private builder: XMLBuilder;
  private readonly NOTES_TEMPLATE: string;

  constructor() {
    this.parser = new XMLParser({
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
      trimValues: false,
      parseTagValue: false
    });

    this.builder = new XMLBuilder({
      ignoreAttributes: false,
      attributeNamePrefix: '@_',
      preserveOrder: false,
      format: true
    });

    // Standard PowerPoint notes slide template with native placeholders.
    this.NOTES_TEMPLATE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
         xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
         xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld>
    <p:bg>
      <p:bgPr>
        <a:solidFill>
          <a:srgbClr val="FFFFFF"/>
        </a:solidFill>
        <a:effectLst/>
      </p:bgPr>
    </p:bg>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name="Group 1"/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm>
          <a:off x="0" y="0"/>
          <a:ext cx="9144000" cy="6858000"/>
          <a:chOff x="0" y="0"/>
          <a:chExt cx="9144000" cy="6858000"/>
        </a:xfrm>
      </p:grpSpPr>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="2" name="Slide Image Placeholder 1"/>
          <p:cNvSpPr/>
          <p:nvPr>
            <p:ph type="sldImg" idx="2"/>
          </p:nvPr>
        </p:nvSpPr>
        <p:spPr/>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p/>
        </p:txBody>
      </p:sp>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="3" name="Notes Placeholder 2"/>
          <p:cNvSpPr/>
          <p:nvPr>
            <p:ph type="body" idx="1"/>
          </p:nvPr>
        </p:nvSpPr>
        <p:spPr/>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p/>
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
  <p:notesGuideList/>
</p:notes>`;
  }

  /**
   * Main method: Add notes to PPTX and return modified buffer
   */
  async addNotesToPptx(
    pptxBuffer: Buffer,
    notesContent: NoteContent[]
  ): Promise<Buffer> {
    try {
      const zip = await JSZip.loadAsync(pptxBuffer);

      // Group notes by slide
      const notesBySlide = new Map<number, NoteContent[]>();
      notesContent.forEach(note => {
        if (!notesBySlide.has(note.slideNumber)) {
          notesBySlide.set(note.slideNumber, []);
        }
        notesBySlide.get(note.slideNumber)!.push(note);
      });

      // Only process slides that actually have notes to write
      for (const [slideNum, notes] of notesBySlide) {
        if (notes.length > 0) {
          await this.writeNotesForSlide(zip, slideNum, notes);
        }
      }

      // Generate and return modified PPTX
      return zip.generateAsync({ type: 'nodebuffer' }) as Promise<Buffer>;
    } catch (error) {
      throw new Error(`Failed to add notes to PPTX: ${(error as Error).message}`);
    }
  }

  /**
   * Write notes for a specific slide
   */
  private async writeNotesForSlide(
    zip: JSZip,
    slideNumber: number,
    notes: NoteContent[]
  ): Promise<void> {
    const notesPath = `ppt/notesSlides/notesSlide${slideNumber}.xml`;
    const relsPath = `ppt/notesSlides/_rels/notesSlide${slideNumber}.xml.rels`;

    // Get or create notes slide XML
    let notesXml: string;
    const existingNotesFile = zip.file(notesPath);

    if (existingNotesFile) {
      notesXml = await existingNotesFile.async('text');
    } else {
      notesXml = this.NOTES_TEMPLATE;
      // Create default relationships file if needed
      await this.ensureNotesRelationships(zip, slideNumber);
    }

    // Parse existing notes
    let notesDoc = this.parser.parse(notesXml) as any;

    // Inject new notes into the text body
    notesDoc = this.injectNotesIntoXml(notesDoc, notes);

    // Convert back to XML string
    const modifiedNotesXml = this.builder.build(notesDoc) as string;

    // Write modified notes back to zip
    zip.file(notesPath, modifiedNotesXml);

    // Ensure relationship exists in slide relationships
    await this.ensureSlideNotesRelationship(zip, slideNumber);
  }

  /**
   * Inject note content into notes slide XML structure
   */
  private injectNotesIntoXml(doc: any, notes: NoteContent[]): any {
    try {
      // Navigate to the text body of the notes shape
      const cSld = doc?.['p:notes']?.['p:cSld'];
      if (!cSld) {
        throw new Error('Invalid notes slide structure');
      }

      const spTree = cSld['p:spTree'];
      if (!spTree) {
        throw new Error('Shape tree not found in notes slide');
      }

      // Find the native notes body placeholder first.
      let shapes = spTree['p:sp'];
      if (!Array.isArray(shapes)) {
        shapes = shapes ? [shapes] : [];
      }

      let notesShape = shapes.find((sp: any) => {
        const ph = sp?.['p:nvSpPr']?.['p:nvPr']?.['p:ph'];
        const phType = ph?.['@_type'];
        const phIdx = ph?.['@_idx'];
        const name = sp?.['p:nvSpPr']?.['p:cNvPr']?.['@_name'];
        const hasTextBody = !!sp?.['p:txBody'];

        return (
          phType === 'body' ||
          (hasTextBody && typeof name === 'string' && name.toLowerCase().includes('notes placeholder')) ||
          (hasTextBody && phType === undefined && phIdx === '1')
        );
      });

      if (!notesShape) {
        // Create default notes shape
        notesShape = this.createDefaultNotesShape();
        shapes.push(notesShape);
      }

      // Keep existing text and append new notes below it.
      if (!notesShape['p:txBody']) {
        notesShape['p:txBody'] = {
          'a:bodyPr': {},
          'a:lstStyle': {},
          'a:p': []
        };
      }

      const txBody = notesShape['p:txBody'];
      const existingParagraphsRaw = txBody['a:p'];
      const existingParagraphs = Array.isArray(existingParagraphsRaw)
        ? existingParagraphsRaw
        : existingParagraphsRaw
          ? [existingParagraphsRaw]
          : [];

      // Build paragraphs from incoming notes.
      const newParagraphs: any[] = [];

      notes.forEach((note, index) => {
        if (note.noteText && note.noteText.trim()) {
          const paragraph = this.createNoteParagraph(
            note.noteText,
            note.author,
            index === 0
          );
          newParagraphs.push(paragraph);
        }
      });

      const hasExistingContent = existingParagraphs.some((paragraph: any) => {
        const text = this.extractParagraphText(paragraph);
        return text.length > 0;
      });

      let mergedParagraphs = existingParagraphs.slice();

      // Add an empty separator line when appending after existing notes.
      if (hasExistingContent && newParagraphs.length > 0) {
        mergedParagraphs.push({
          'a:pPr': {
            '@_lvl': '0'
          },
          'a:endParaRPr': {
            '@_lang': 'en-US',
            '@_dirty': '0',
            '@_sz': '1200'
          }
        });
      }

      mergedParagraphs = [...mergedParagraphs, ...newParagraphs];

      // Keep at least one paragraph node to preserve valid OpenXML.
      txBody['a:p'] = mergedParagraphs.length > 0 ? mergedParagraphs : [{ 'a:pPr': {} }];

      spTree['p:sp'] = shapes;

      return doc;
    } catch (error) {
      console.warn('Failed to inject notes into XML, using fallback:', error);
      // Return original doc if injection fails
      return doc;
    }
  }

  private extractParagraphText(paragraph: any): string {
    if (!paragraph) {
      return '';
    }

    const runs = paragraph['a:r'];
    const runList = Array.isArray(runs) ? runs : runs ? [runs] : [];

    const textFromRuns = runList
      .map((run: any) => (typeof run?.['a:t'] === 'string' ? run['a:t'] : ''))
      .join('')
      .trim();

    if (textFromRuns) {
      return textFromRuns;
    }

    const directText = typeof paragraph['a:t'] === 'string' ? paragraph['a:t'].trim() : '';
    return directText;
  }

  /**
   * Create a note paragraph with proper formatting
   */
  private createNoteParagraph(
    text: string,
    author?: string,
    isFirst: boolean = false
  ): any {
    const label = author ? `${author}: ` : '';
    const fullText = label + text;

    return {
      'a:pPr': {
        '@_lvl': '0'
      },
      'a:r': [
        {
          'a:rPr': {
            '@_lang': 'en-US',
            '@_dirty': '0',
            '@_sz': '1200' // 12pt
          },
          'a:t': fullText
        }
      ],
      'a:endParaRPr': {
        '@_lang': 'en-US',
        '@_dirty': '0',
        '@_sz': '1200'
      }
    };
  }

  /**
   * Create default notes shape if it doesn't exist
   */
  private createDefaultNotesShape(): any {
    return {
      'p:nvSpPr': {
        'p:cNvPr': {
          '@_id': '3',
          '@_name': 'Notes Placeholder 2'
        },
        'p:cNvSpPr': {
          'a:spLocks': {
            '@_noGrp': '1'
          }
        },
        'p:nvPr': {
          'p:ph': {
            '@_type': 'body',
            '@_idx': '1'
          }
        }
      },
      'p:spPr': {},
      'p:txBody': {
        'a:bodyPr': {
          '@_anchor': 't'
        },
        'a:lstStyle': {},
        'a:p': []
      }
    };
  }

  /**
   * Ensure notes relationships file exists
   */
  private async ensureNotesRelationships(
    zip: JSZip,
    slideNumber: number
  ): Promise<void> {
    const relsPath = `ppt/notesSlides/_rels/notesSlide${slideNumber}.xml.rels`;
    const existingRels = zip.file(relsPath);

    if (!existingRels) {
      // Create minimal relationships file for notes slide
      const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide${slideNumber}.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="../notesMasters/notesMaster1.xml"/>
</Relationships>`;
      zip.file(relsPath, relsXml);
    }
  }

  /**
   * Ensure slide has relationship to notes slide
   */
  private async ensureSlideNotesRelationship(
    zip: JSZip,
    slideNumber: number
  ): Promise<void> {
    const slideRelsPath = `ppt/slides/_rels/slide${slideNumber}.xml.rels`;
    const relsFile = zip.file(slideRelsPath);

    if (relsFile) {
      let relsXml = await relsFile.async('text');
      const relsDoc = this.parser.parse(relsXml) as any;

      // Check if notes relationship already exists
      const relationships = relsDoc['Relationships']['Relationship'];
      const hasNotesRel = Array.isArray(relationships)
        ? relationships.some((rel: any) =>
          rel['@_Target']?.includes(`../notesSlides/notesSlide${slideNumber}`)
        )
        : relationships?.['@_Target']?.includes(`../notesSlides/notesSlide${slideNumber}`);

      if (!hasNotesRel) {
        // Add notes relationship
        const nextId = this.getNextRelationshipId(relsDoc);
        const newRel = {
          '@_Id': nextId,
          '@_Type': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide',
          '@_Target': `../notesSlides/notesSlide${slideNumber}.xml`
        };

        let rels = relsDoc['Relationships']['Relationship'];
        if (!Array.isArray(rels)) {
          rels = rels ? [rels] : [];
        }
        rels.push(newRel);

        relsDoc['Relationships']['Relationship'] = rels;
        const modifiedRelsXml = this.builder.build(relsDoc) as string;
        zip.file(slideRelsPath, modifiedRelsXml);
      }
    }
  }

  /**
   * Get next available relationship ID
   */
  private getNextRelationshipId(relsDoc: any): string {
    const relationships = relsDoc['Relationships']['Relationship'];
    const rels = Array.isArray(relationships) ? relationships : [relationships];
    
    let maxId = 0;
    rels.forEach((rel: any) => {
      const id = rel['@_Id'];
      if (id?.startsWith('rId')) {
        const num = parseInt(id.substring(3), 10);
        maxId = Math.max(maxId, num);
      }
    });

    return `rId${maxId + 1}`;
  }

}
