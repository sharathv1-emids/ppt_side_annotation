import { v4 as uuid } from 'uuid';

/**
 * LocationMetadata ValueObject
 * Represents the precise location of text within a document
 */
export interface LocationMetadata {
  referenceId: string;
  matchedText: string;
  confidence: number; // 0.0-1.0
  matchType: 'exact' | 'fuzzy' | 'contextual';

  // Format-agnostic fields
  pageNumber?: number;
  paragraphNumber?: number;
  lineNumber?: number;

  // PPTX-specific fields
  slideNumber?: number;
  shapeNumber?: number;
  textRunNumber?: number;

  // PDF-specific fields
  boundingBox?: {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  };

  characterOffset?: number;
  extractedAt: Date;
  extractionMethod: 'exact_match' | 'fuzzy_match' | 'contextual' | 'semantic';
}

/**
 * MatchResult ValueObject
 * Represents a single text match with confidence
 */
export class MatchResult {
  public readonly primary: LocationMetadata | null;
  public readonly alternatives: LocationMetadata[];
  public readonly strategy: string;

  constructor(
    primary: LocationMetadata | null,
    alternatives: LocationMetadata[] = [],
    strategy: string = 'unknown'
  ) {
    this.primary = primary;
    this.alternatives = alternatives;
    this.strategy = strategy;
  }

  get hasMatch(): boolean {
    return this.primary !== null;
  }

  get bestConfidence(): number {
    return this.primary?.confidence ?? 0;
  }
}

/**
 * SupportingReference Entity
 * Immutable reference to supporting document location
 */
export class SupportingReference {
  public readonly referenceId: string;
  public readonly supportingDocumentId: string;
  public readonly documentUrl: string;
  public readonly locationMetadata: LocationMetadata;
  public readonly createdAt: Date;

  constructor(
    supportingDocumentId: string,
    documentUrl: string,
    locationMetadata: LocationMetadata,
    referenceId: string = uuid()
  ) {
    this.referenceId = referenceId;
    this.supportingDocumentId = supportingDocumentId;
    this.documentUrl = documentUrl;
    this.locationMetadata = locationMetadata;
    this.createdAt = new Date();
  }
}

/**
 * Annotation Entity (Aggregate Root)
 * Represents a user annotation linking source document to supporting evidence
 */
export class Annotation {
  public readonly annotationId: string;

  // Source document information
  public readonly sourceDocumentId: string;
  public readonly sourceDocumentTitle: string;
  public readonly highlightedText: string;
  public readonly highlightStartOffset: number;
  public readonly highlightEndOffset: number;

  // Search information
  public readonly searchQueryUsed: string;
  public readonly searchTimestamp: Date;

  // Supporting reference
  public readonly supportingReference: SupportingReference;

  // Metadata
  public readonly createdBy: string;
  public readonly createdAt: Date;
  public updatedAt: Date;
  public status: 'active' | 'archived' | 'invalid';

  // Additional info
  public userComment: string;
  public tags: string[];

  constructor(
    sourceDocumentId: string,
    sourceDocumentTitle: string,
    highlightedText: string,
    highlightStartOffset: number,
    highlightEndOffset: number,
    searchQueryUsed: string,
    supportingReference: SupportingReference,
    createdBy: string,
    userComment: string = '',
    tags: string[] = [],
    annotationId: string = uuid()
  ) {
    this.annotationId = annotationId;
    this.sourceDocumentId = sourceDocumentId;
    this.sourceDocumentTitle = sourceDocumentTitle;
    this.highlightedText = highlightedText;
    this.highlightStartOffset = highlightStartOffset;
    this.highlightEndOffset = highlightEndOffset;
    this.searchQueryUsed = searchQueryUsed;
    this.searchTimestamp = new Date();
    this.supportingReference = supportingReference;
    this.createdBy = createdBy;
    this.createdAt = new Date();
    this.updatedAt = new Date();
    this.status = 'active';
    this.userComment = userComment;
    this.tags = tags;
  }

  archive(): void {
    this.status = 'archived';
    this.updatedAt = new Date();
  }

  updateComment(comment: string): void {
    this.userComment = comment;
    this.updatedAt = new Date();
  }

  updateTags(tags: string[]): void {
    this.tags = tags;
    this.updatedAt = new Date();
  }

  toJSON() {
    return {
      annotationId: this.annotationId,
      sourceDocumentId: this.sourceDocumentId,
      sourceDocumentTitle: this.sourceDocumentTitle,
      highlightedText: this.highlightedText,
      highlightStartOffset: this.highlightStartOffset,
      highlightEndOffset: this.highlightEndOffset,
      searchQueryUsed: this.searchQueryUsed,
      searchTimestamp: this.searchTimestamp,
      supportingDocumentId: this.supportingReference.supportingDocumentId,
      supportingDocumentUrl: this.supportingReference.documentUrl,
      locationReference: this.supportingReference.locationMetadata,
      userComment: this.userComment,
      tags: this.tags,
      createdBy: this.createdBy,
      createdAt: this.createdAt,
      updatedAt: this.updatedAt,
      status: this.status
    };
  }
}

/**
 * Document Entity
 * Represents document metadata and structure
 */
export class Document {
  public readonly documentId: string;
  public readonly fileName: string;
  public readonly contentType: 'docx' | 'pptx' | 'pdf';
  public readonly size: number;
  public readonly storageUrl: string;
  public readonly uploadedBy: string;
  public readonly uploadedAt: Date;

  public parsedAt?: Date;
  public parseStatus: 'pending' | 'success' | 'failed' = 'pending';
  public pageCount?: number;
  public paragraphCount?: number;
  public fullText?: string;

  constructor(
    fileName: string,
    contentType: 'docx' | 'pptx' | 'pdf',
    size: number,
    storageUrl: string,
    uploadedBy: string,
    documentId: string = uuid()
  ) {
    this.documentId = documentId;
    this.fileName = fileName;
    this.contentType = contentType;
    this.size = size;
    this.storageUrl = storageUrl;
    this.uploadedBy = uploadedBy;
    this.uploadedAt = new Date();
  }

  markAsParsed(pageCount: number, paragraphCount: number, fullText: string): void {
    this.parseStatus = 'success';
    this.parsedAt = new Date();
    this.pageCount = pageCount;
    this.paragraphCount = paragraphCount;
    this.fullText = fullText;
  }

  markAsFailed(): void {
    this.parseStatus = 'failed';
    this.parsedAt = new Date();
  }

  toJSON() {
    return {
      documentId: this.documentId,
      fileName: this.fileName,
      contentType: this.contentType,
      size: this.size,
      storageUrl: this.storageUrl,
      uploadedBy: this.uploadedBy,
      uploadedAt: this.uploadedAt,
      parsedAt: this.parsedAt,
      parseStatus: this.parseStatus,
      pageCount: this.pageCount,
      paragraphCount: this.paragraphCount
    };
  }
}
