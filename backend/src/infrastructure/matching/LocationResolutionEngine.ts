import { LocationMetadata, MatchResult } from '../../domain/entities';
import { ParsedDocument, Page, Paragraph, Slide, Shape, TextLine } from '../parsing/DocumentParser';

/**
 * Text Matching Strategy
 */
export interface TextMatchingStrategy {
  name: string;
  priority: number;
  match(sourceText: string, targetText: string): number | null; // null if no match, 0-1 confidence
}

/**
 * Exact Match Strategy
 */
export class ExactMatchStrategy implements TextMatchingStrategy {
  name = 'exact_match';
  priority = 1;

  match(sourceText: string, targetText: string): number | null {
    const source = sourceText.trim();
    const target = targetText.trim();

    if (source === target) {
      return 1.0;
    }
    return null;
  }
}

/**
 * Case-Insensitive Match Strategy
 */
export class CaseInsensitiveMatchStrategy implements TextMatchingStrategy {
  name = 'case_insensitive';
  priority = 2;

  match(sourceText: string, targetText: string): number | null {
    const source = sourceText.toLowerCase().trim();
    const target = targetText.toLowerCase().trim();

    if (source === target) {
      return 0.95;
    }
    return null;
  }
}

/**
 * Normalized Whitespace Match Strategy
 */
export class NormalizedWhitespaceMatchStrategy implements TextMatchingStrategy {
  name = 'normalized_whitespace';
  priority = 3;

  match(sourceText: string, targetText: string): number | null {
    const normalize = (text: string) =>
      text
        .trim()
        .replace(/\s+/g, ' ')
        .toLowerCase();

    if (normalize(sourceText) === normalize(targetText)) {
      return 0.93;
    }
    return null;
  }
}

/**
 * Levenshtein Fuzzy Match Strategy
 */
export class FuzzyMatchStrategy implements TextMatchingStrategy {
  name = 'fuzzy_match';
  priority = 4;

  private threshold = 0.85; // 85% similarity

  match(sourceText: string, targetText: string): number | null {
    const source = sourceText.toLowerCase().trim();
    const target = targetText.toLowerCase().trim();

    if (source === target) return 1.0;

    const distance = this.levenshteinDistance(source, target);
    const maxLength = Math.max(source.length, target.length);
    const similarity = 1 - distance / maxLength;

    if (similarity >= this.threshold) {
      return Math.max(0.7, similarity * 0.95); // Confidence between 0.7 and 0.95
    }

    return null;
  }

  private levenshteinDistance(a: string, b: string): number {
    const matrix: number[][] = [];

    for (let i = 0; i <= b.length; i++) {
      matrix[i] = [i];
    }

    for (let j = 0; j <= a.length; j++) {
      matrix[0][j] = j;
    }

    for (let i = 1; i <= b.length; i++) {
      for (let j = 1; j <= a.length; j++) {
        if (b.charAt(i - 1) === a.charAt(j - 1)) {
          matrix[i][j] = matrix[i - 1][j - 1];
        } else {
          matrix[i][j] = Math.min(
            matrix[i - 1][j - 1] + 1,
            matrix[i][j - 1] + 1,
            matrix[i - 1][j] + 1
          );
        }
      }
    }

    return matrix[b.length][a.length];
  }
}

/**
 * Contextual Match Strategy
 * Matches by surrounding context
 */
export class ContextualMatchStrategy implements TextMatchingStrategy {
  name = 'contextual_match';
  priority = 5;

  private contextWindow = 5; // Words on each side

  match(sourceText: string, targetText: string): number | null {
    // This is a simplified implementation
    // In production, would compare embeddings or more sophisticated context
    const sourceWords = sourceText.split(/\s+/);
    const targetWords = targetText.split(/\s+/);

    // Check if key words from source appear in target
    const keyWords = sourceWords.filter(w => w.length > 4); // Words with >4 chars
    const matchedWords = keyWords.filter(kw =>
      targetWords.some(tw => tw.toLowerCase().includes(kw.toLowerCase()))
    );

    const matchRatio = matchedWords.length / Math.max(keyWords.length, 1);

    if (matchRatio >= 0.6) {
      return 0.6 + matchRatio * 0.2; // Confidence between 0.6-0.8
    }

    return null;
  }
}

/**
 * Location Resolution Engine
 * Core component for converting text to document locations
 */
export class LocationResolutionEngine {
  private strategies: TextMatchingStrategy[] = [
    new ExactMatchStrategy(),
    new CaseInsensitiveMatchStrategy(),
    new NormalizedWhitespaceMatchStrategy(),
    new FuzzyMatchStrategy(),
    new ContextualMatchStrategy()
  ];

  private confidenceThreshold = 0.6;

  async resolve(
    document: ParsedDocument,
    searchText: string,
    context?: { sourceContext?: string }
  ): Promise<MatchResult> {
    const matches: LocationMetadata[] = [];

    // Try each strategy in order
    for (const strategy of this.strategies) {
      // First try paragraph-level matching
      let strategyMatches = this.findMatches(document, searchText, strategy);

      // If no paragraph match, try full-text matching (for text spanning paragraphs)
      if (strategyMatches.length === 0) {
        strategyMatches = this.findFullTextMatches(document, searchText, strategy);
      }

      // Rank matches by confidence
      const rankedMatches = strategyMatches.sort((a, b) => b.confidence - a.confidence);

      // Filter by threshold
      const validMatches = rankedMatches.filter(m => m.confidence >= this.confidenceThreshold);

      if (validMatches.length > 0) {
        // Return best match + alternatives
        const primary = validMatches[0];
        const alternatives = validMatches.slice(1, 5);

        return new MatchResult(primary, alternatives, strategy.name);
      }
    }

    // No match found
    return new MatchResult(null, [], 'NO_MATCH');
  }

  /**
   * Search for text within the full document text
   * Returns location based on character position mapping
   */
  private findFullTextMatches(
    document: ParsedDocument,
    searchText: string,
    strategy: TextMatchingStrategy
  ): LocationMetadata[] {
    const matches: LocationMetadata[] = [];

    if (!document.fullText) {
      return matches;
    }

    const fullText = document.fullText;
    const searchNormalized = searchText.toLowerCase().trim();
    const fullTextNormalized = fullText.toLowerCase();

    // Try to find the search text in the full document
    let startIndex = 0;
    let foundIndex = -1;

    // Case-insensitive substring search
    foundIndex = fullTextNormalized.indexOf(searchNormalized);

    if (foundIndex >= 0) {
      const matchedText = fullText.substring(foundIndex, foundIndex + searchText.length);
      
      // Resolve position to page/paragraph/line
      const location = this.resolveCharacterPosition(document, foundIndex);

      if (location) {
        const match: LocationMetadata = {
          referenceId: `ref-${Date.now()}-${Math.random()}`,
          matchedText: matchedText.trim(),
          confidence: 0.95, // High confidence for direct substring match
          matchType: 'exact',
          pageNumber: location.pageNumber,
          paragraphNumber: location.paragraphNumber,
          lineNumber: location.lineNumber,
          slideNumber: location.slideNumber,
          shapeNumber: location.shapeNumber,
          extractedAt: new Date(),
          extractionMethod: 'contextual'
        };

        matches.push(match);
      }
    }

    return matches;
  }

  /**
   * Resolve a character position in fullText to a specific page/paragraph/line
   */
  private resolveCharacterPosition(
    document: ParsedDocument,
    characterIndex: number
  ): Partial<LocationMetadata> | null {
    // Prefer parser-provided character index when available.
    // This keeps page/paragraph metadata aligned with extraction output.
    const indexedLocation = document.characterIndex.get(characterIndex);
    if (indexedLocation) {
      return {
        pageNumber: indexedLocation.page,
        paragraphNumber: indexedLocation.paragraph,
        lineNumber: indexedLocation.line
      };
    }

    if (document.format === 'docx' || document.format === 'pdf') {
      const pages = document.pages || [];
      let currentPos = 0;

      for (const page of pages) {
        for (const paragraph of page.paragraphs) {
          // Paragraph text + newline
          const paragraphText = paragraph.text;
          const paragraphLength = paragraphText.length + 1;

          if (currentPos + paragraphLength > characterIndex) {
            // Found the paragraph
            const lineOffset = characterIndex - currentPos;
            
            // Find the line within the paragraph
            let lineNum = 1;
            let lineStart = 0;
            for (const line of paragraph.lines) {
              const lineLength = line.text.length + 1;
              if (lineStart + lineLength > lineOffset) {
                return {
                  pageNumber: page.number,
                  paragraphNumber: paragraph.number,
                  lineNumber: lineNum
                };
              }
              lineStart += lineLength;
              lineNum++;
            }

            // Default to first line if not found
            return {
              pageNumber: page.number,
              paragraphNumber: paragraph.number,
              lineNumber: 1
            };
          }

          currentPos += paragraphLength;
        }
      }
    } else if (document.format === 'pptx') {
      const slides = document.slides || [];
      let currentPos = 0;

      for (const slide of slides) {
        for (const shape of slide.shapes) {
          for (const paragraph of shape.paragraphs) {
            const paragraphText = paragraph.text;
            const paragraphLength = paragraphText.length + 1;

            if (currentPos + paragraphLength > characterIndex) {
              return {
                slideNumber: slide.number,
                shapeNumber: shape.number,
                paragraphNumber: paragraph.number,
                lineNumber: 1
              };
            }

            currentPos += paragraphLength;
          }
        }
      }
    }

    return null;
  }

  private findMatches(
    document: ParsedDocument,
    searchText: string,
    strategy: TextMatchingStrategy
  ): LocationMetadata[] {
    const matches: LocationMetadata[] = [];

    if (document.format === 'docx' || document.format === 'pdf') {
      const pages = document.pages || [];

      pages.forEach((page: Page) => {
        page.paragraphs.forEach((paragraph: Paragraph) => {
          const matchConfidence = strategy.match(searchText, paragraph.text);

          if (matchConfidence !== null) {
            const lineNumber = paragraph.lines.length > 0 ? 1 : undefined;

            const match: LocationMetadata = {
              referenceId: `ref-${Date.now()}-${Math.random()}`,
              matchedText: paragraph.text,
              confidence: matchConfidence,
              matchType: this.getMatchType(strategy.name),
              pageNumber: page.number,
              paragraphNumber: paragraph.number,
              lineNumber,
              extractedAt: new Date(),
              extractionMethod: this.getExtractionMethod(strategy.name)
            };

            matches.push(match);
          }

          // Also check individual lines
          paragraph.lines.forEach((line: TextLine) => {
            const lineConfidence = strategy.match(searchText, line.text);

            if (lineConfidence !== null && lineConfidence > (matchConfidence ?? 0)) {
              const match: LocationMetadata = {
                referenceId: `ref-${Date.now()}-${Math.random()}`,
                matchedText: line.text,
                confidence: lineConfidence,
                matchType: this.getMatchType(strategy.name),
                pageNumber: page.number,
                paragraphNumber: paragraph.number,
                lineNumber: line.number,
                extractedAt: new Date(),
                extractionMethod: this.getExtractionMethod(strategy.name)
              };

              matches.push(match);
            }
          });
        });
      });
    } else if (document.format === 'pptx') {
      const slides = document.slides || [];

      slides.forEach((slide: Slide) => {
        slide.shapes.forEach((shape: Shape) => {
          shape.paragraphs.forEach((paragraph: Paragraph) => {
            const matchConfidence = strategy.match(searchText, paragraph.text);

            if (matchConfidence !== null) {
              const match: LocationMetadata = {
                referenceId: `ref-${Date.now()}-${Math.random()}`,
                matchedText: paragraph.text,
                confidence: matchConfidence,
                matchType: this.getMatchType(strategy.name),
                slideNumber: slide.number,
                shapeNumber: shape.number,
                paragraphNumber: paragraph.number,
                textRunNumber: 1,
                extractedAt: new Date(),
                extractionMethod: this.getExtractionMethod(strategy.name)
              };

              matches.push(match);
            }
          });
        });
      });
    }

    return matches;
  }

  private getMatchType(strategyName: string): LocationMetadata['matchType'] {
    if (strategyName.includes('exact') || strategyName.includes('case_insensitive')) {
      return 'exact';
    }
    if (strategyName.includes('fuzzy')) {
      return 'fuzzy';
    }
    return 'contextual';
  }

  private getExtractionMethod(strategyName: string): LocationMetadata['extractionMethod'] {
    if (strategyName.includes('exact')) return 'exact_match';
    if (strategyName.includes('fuzzy')) return 'fuzzy_match';
    return 'contextual';
  }
}
