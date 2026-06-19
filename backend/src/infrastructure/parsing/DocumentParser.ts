/**
 * Parsed Document Structure
 * Common structure across all document types
 */
export interface Paragraph {
  number: number;
  text: string;
  lines: TextLine[];
}

export interface TextLine {
  number: number;
  text: string;
  startOffset: number;
  endOffset: number;
}

export interface Page {
  number: number;
  paragraphs: Paragraph[];
  fullText: string;
  boundingBox?: {
    width: number;
    height: number;
  };
}

export interface Slide {
  number: number;
  shapes: Shape[];
  fullText: string;
}

export interface Shape {
  number: number;
  text: string;
  paragraphs: Paragraph[];
}

export interface ParsedDocument {
  format: 'docx' | 'pptx' | 'pdf';
  fileName: string;
  pageCount: number;
  paragraphCount: number;
  fullText: string;
  pages?: Page[];
  slides?: Slide[];
  characterIndex: Map<number, { page: number; paragraph: number; line: number }>;
}

/**
 * Document Parsing Strategy
 * Abstract strategy for format-specific parsing
 */
export interface DocumentParsingStrategy {
  canHandle(contentType: string): boolean;
  parse(fileBuffer: Buffer, fileName: string): Promise<ParsedDocument>;
}

/**
 * DOCX Parsing Strategy
 */
export class DocxParsingStrategy implements DocumentParsingStrategy {
  canHandle(contentType: string): boolean {
    return (
      contentType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' ||
      contentType === 'docx'
    );
  }

  async parse(fileBuffer: Buffer, fileName: string): Promise<ParsedDocument> {
    try {
      const JSZip = require('jszip');
      const zip = await JSZip.loadAsync(fileBuffer);

      // Extract document.xml
      const documentXmlFile = zip.file('word/document.xml');
      if (!documentXmlFile) {
        throw new Error('Invalid DOCX: document.xml not found');
      }

      const documentXml = await documentXmlFile.async('text');

      // Simple regex-based parsing (for POC)
      // In production, use proper XML parser
      const paragraphs = this.extractParagraphs(documentXml);

      const fullText = paragraphs.map(p => p.text).join('\n');
      const characterIndex = this.buildCharacterIndex(paragraphs);

      const pages: Page[] = [
        {
          number: 1,
          paragraphs: paragraphs,
          fullText: fullText
        }
      ];

      return {
        format: 'docx',
        fileName,
        pageCount: 1,
        paragraphCount: paragraphs.length,
        fullText,
        pages,
        characterIndex
      };
    } catch (error) {
      throw new Error(`Failed to parse DOCX: ${(error as Error).message}`);
    }
  }

  private extractParagraphs(xml: string): Paragraph[] {
    const paragraphs: Paragraph[] = [];
    const paragraphRegex = /<w:p[^>]*>([\s\S]*?)<\/w:p>/g;

    let match;
    let paragraphNumber = 0;
    let globalOffset = 0;

    while ((match = paragraphRegex.exec(xml)) !== null) {
      const paragraphXml = match[1];
      const text = this.extractTextFromParagraphXml(paragraphXml);

      if (text.trim()) {
        paragraphNumber++;
        const lines = this.splitIntoLines(text);

        const paragraph: Paragraph = {
          number: paragraphNumber,
          text,
          lines: lines.map((lineText, idx) => ({
            number: idx + 1,
            text: lineText,
            startOffset: globalOffset,
            endOffset: globalOffset + lineText.length
          }))
        };

        paragraphs.push(paragraph);
        globalOffset += text.length + 1; // +1 for newline
      }
    }

    return paragraphs;
  }

  private extractTextFromParagraphXml(xml: string): string {
    // Extract text from <w:t> tags
    const textRegex = /<w:t[^>]*>([\s\S]*?)<\/w:t>/g;
    const texts: string[] = [];

    let match;
    while ((match = textRegex.exec(xml)) !== null) {
      texts.push(match[1]);
    }

    return texts.join('');
  }

  private splitIntoLines(text: string): string[] {
    return text
      .split(/\n|\r\n/)
      .filter(line => line.trim().length > 0)
      .map(line => line.trim());
  }

  private buildCharacterIndex(paragraphs: Paragraph[]): Map<number, any> {
    const index = new Map();
    let offset = 0;

    paragraphs.forEach((para, pageNum) => {
      para.lines.forEach((line, lineNum) => {
        for (let i = 0; i < line.text.length; i++) {
          index.set(offset + i, {
            page: 1,
            paragraph: para.number,
            line: lineNum + 1
          });
        }
        offset += line.text.length + 1; // +1 for newline
      });
    });

    return index;
  }
}

/**
 * PPTX Parsing Strategy
 */
export class PptxParsingStrategy implements DocumentParsingStrategy {
  canHandle(contentType: string): boolean {
    return (
      contentType ===
        'application/vnd.openxmlformats-officedocument.presentationml.presentation' ||
      contentType === 'pptx'
    );
  }

  async parse(fileBuffer: Buffer, fileName: string): Promise<ParsedDocument> {
    try {
      const JSZip = require('jszip');
      const zip = await JSZip.loadAsync(fileBuffer);

      const slides: Slide[] = [];
      let slideCount = 0;
      let totalParagraphs = 0;
      let globalOffset = 0;
      const characterIndex = new Map();

      // Find all slide XMLs
      const slideXmlPromises: Promise<void>[] = [];

      for (let i = 1; i <= 100; i++) {
        // Check up to 100 slides
        const slideFile = zip.file(`ppt/slides/slide${i}.xml`);
        if (!slideFile) break;

        slideCount++;
        slideXmlPromises.push(
          (async () => {
            const slideXml = await slideFile.async('text');
            const slide = this.parseSlideXml(slideXml, i, characterIndex, globalOffset);
            slides.push(slide);
            totalParagraphs += slide.shapes.reduce((sum, s) => sum + s.paragraphs.length, 0);
            globalOffset += slide.fullText.length + 1;
          })()
        );
      }

      await Promise.all(slideXmlPromises);

      const fullText = slides.map(s => s.fullText).join('\n');

      return {
        format: 'pptx',
        fileName,
        pageCount: slideCount,
        paragraphCount: totalParagraphs,
        fullText,
        slides,
        characterIndex
      };
    } catch (error) {
      throw new Error(`Failed to parse PPTX: ${(error as Error).message}`);
    }
  }

  private parseSlideXml(xml: string, slideNumber: number, index: Map<number, any>, offset: number): Slide {
    const shapes: Shape[] = [];
    const allText: string[] = [];

    // Extract text from shapes (simplified)
    const shapeRegex = /<p:sp[^>]*>([\s\S]*?)<\/p:sp>/g;
    let match;
    let shapeNumber = 0;

    while ((match = shapeRegex.exec(xml)) !== null) {
      const shapeXml = match[1];
      const text = this.extractTextFromShapeXml(shapeXml);

      if (text.trim()) {
        shapeNumber++;
        const paragraphs = this.splitIntoParagraphs(text);

        shapes.push({
          number: shapeNumber,
          text,
          paragraphs
        });

        allText.push(text);
      }
    }

    const slideText = allText.join('\n');

    return {
      number: slideNumber,
      shapes,
      fullText: slideText
    };
  }

  private extractTextFromShapeXml(xml: string): string {
    const textRegex = /<a:t>([\s\S]*?)<\/a:t>/g;
    const texts: string[] = [];

    let match;
    while ((match = textRegex.exec(xml)) !== null) {
      texts.push(match[1]);
    }

    return texts.join(' ');
  }

  private splitIntoParagraphs(text: string): Paragraph[] {
    return text.split(/\n/).map((line, idx) => ({
      number: idx + 1,
      text: line.trim(),
      lines: [
        {
          number: 1,
          text: line.trim(),
          startOffset: 0,
          endOffset: line.length
        }
      ]
    }));
  }
}

/**
 * PDF Parsing Strategy
 */
export class PdfParsingStrategy implements DocumentParsingStrategy {
  canHandle(contentType: string): boolean {
    return contentType === 'application/pdf' || contentType === 'pdf';
  }

  async parse(fileBuffer: Buffer, fileName: string): Promise<ParsedDocument> {
    try {
      const pdfParse = require('pdf-parse');

      const pageTexts: string[] = [];
      const renderPage = async (pageData: any): Promise<string> => {
        const textContent = await pageData.getTextContent();
        const items = textContent.items || [];

        let text = '';
        let lastY: number | null = null;

        for (const item of items) {
          const currentY = Array.isArray(item.transform) ? item.transform[5] : null;

          // Add a newline when Y changes (new visual line in the PDF layout).
          if (lastY !== null && currentY !== null && Math.abs(currentY - lastY) > 0.1) {
            text += '\n';
          }

          text += item.str || '';

          if (item.hasEOL) {
            text += '\n';
          }

          lastY = currentY;
        }

        const normalized = text
          .replace(/[ \t]+\n/g, '\n')
          .replace(/\n{3,}/g, '\n\n')
          .trim();

        pageTexts.push(normalized);
        return normalized;
      };

      const pdfData = await pdfParse(fileBuffer, { pagerender: renderPage });
      const pages = this.buildPagesFromTexts(pageTexts.length > 0 ? pageTexts : [pdfData.text || '']);
      const fullText = pages.map((p) => p.fullText).join('\n');
      const pageCount = pages.length || pdfData.numpages || 1;

      // Build character index
      const characterIndex = new Map();
      let offset = 0;

      pages.forEach((page) => {
        page.paragraphs.forEach((para) => {
          para.lines.forEach((line) => {
            for (let i = 0; i < line.text.length; i++) {
              characterIndex.set(offset + i, {
                page: page.number,
                paragraph: para.number,
                line: line.number
              });
            }
            offset += line.text.length + 1;
          });
        });
      });

      // Count total paragraphs
      const paragraphCount = pages.reduce((sum, p) => sum + p.paragraphs.length, 0);

      return {
        format: 'pdf',
        fileName,
        pageCount,
        paragraphCount,
        fullText,
        pages,
        characterIndex
      };
    } catch (error) {
      throw new Error(`Failed to parse PDF: ${(error as Error).message}`);
    }
  }

  private buildPagesFromTexts(pageTexts: string[]): Page[] {
    const pages: Page[] = [];

    for (let i = 0; i < pageTexts.length; i++) {
      const pageText = pageTexts[i] || '';
      const pageLines = pageText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);

      const paragraphs: Paragraph[] = pageLines.map((line, idx) => ({
        number: idx + 1,
        text: line,
        lines: [
          {
            number: 1,
            text: line,
            startOffset: 0,
            endOffset: line.length
          }
        ]
      }));

      pages.push({
        number: i + 1,
        paragraphs,
        fullText: pageText
      });
    }

    return pages;
  }
}

/**
 * Document Parser Factory
 */
export class DocumentParser {
  private strategies: DocumentParsingStrategy[];

  constructor() {
    this.strategies = [
      new DocxParsingStrategy(),
      new PptxParsingStrategy(),
      new PdfParsingStrategy()
    ];
  }

  async parse(fileBuffer: Buffer, fileName: string, contentType: string): Promise<ParsedDocument> {
    const strategy = this.strategies.find(s => s.canHandle(contentType));

    if (!strategy) {
      throw new Error(
        `Unsupported document format: ${contentType}. Supported: docx, pptx, pdf`
      );
    }

    return strategy.parse(fileBuffer, fileName);
  }
}
