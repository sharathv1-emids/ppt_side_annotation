import { Annotation, Document, SupportingReference } from '../entities';
import { LocationResolutionEngine } from '../../infrastructure/matching/LocationResolutionEngine';
import { DocumentParser, ParsedDocument } from '../../infrastructure/parsing/DocumentParser';
import { IAnnotationRepository, IDocumentRepository } from '../repositories';

/**
 * Location Resolution Service
 * Coordinates document parsing and location resolution
 */
export class LocationResolutionService {
  private parser: DocumentParser;
  private engine: LocationResolutionEngine;
  private documentRepository: IDocumentRepository;

  // Cache for parsed documents (for POC)
  private parsedDocumentCache: Map<string, ParsedDocument> = new Map();

  constructor(documentRepository: IDocumentRepository) {
    this.parser = new DocumentParser();
    this.engine = new LocationResolutionEngine();
    this.documentRepository = documentRepository;
  }

  async resolveLocation(
    document: Document,
    searchText: string,
    documentBuffer: Buffer
  ) {
    // Check cache first
    if (this.parsedDocumentCache.has(document.documentId)) {
      const parsed = this.parsedDocumentCache.get(document.documentId)!;
      return this.engine.resolve(parsed, searchText);
    }

    // Parse document
    const parsed = await this.parser.parse(
      documentBuffer,
      document.fileName,
      document.contentType
    );

    // Cache for future use
    this.parsedDocumentCache.set(document.documentId, parsed);

    // Update document metadata
    document.markAsParsed(parsed.pageCount, parsed.paragraphCount, parsed.fullText);
    await this.documentRepository.update(document);

    // Resolve location
    return this.engine.resolve(parsed, searchText);
  }

  clearCache(): void {
    this.parsedDocumentCache.clear();
  }
}

/**
 * Annotation Service
 * Core business logic for annotations
 */
export class AnnotationService {
  private annotationRepository: IAnnotationRepository;
  private documentRepository: IDocumentRepository;
  private locationResolutionService: LocationResolutionService;

  constructor(
    annotationRepository: IAnnotationRepository,
    documentRepository: IDocumentRepository,
    locationResolutionService: LocationResolutionService
  ) {
    this.annotationRepository = annotationRepository;
    this.documentRepository = documentRepository;
    this.locationResolutionService = locationResolutionService;
  }

  /**
   * Create annotation with location resolution
   */
  async createAnnotation(params: {
    sourceDocumentId: string;
    sourceDocumentTitle: string;
    highlightedText: string;
    highlightStartOffset: number;
    highlightEndOffset: number;
    searchQuery: string;
    supportingDocumentId: string;
    supportingDocumentUrl: string;
    supportingDocumentBuffer: Buffer;
    createdBy: string;
    userComment?: string;
    tags?: string[];
  }): Promise<Annotation> {
    // Fetch supporting document
    const supportingDocument = await this.documentRepository.findById(
      params.supportingDocumentId
    );

    if (!supportingDocument) {
      throw new Error(`Supporting document not found: ${params.supportingDocumentId}`);
    }

    // Resolve location
    const matchResult = await this.locationResolutionService.resolveLocation(
      supportingDocument,
      params.highlightedText,
      params.supportingDocumentBuffer
    );

    if (!matchResult.hasMatch) {
      throw new Error(
        `Could not locate text "${params.highlightedText}" in supporting document`
      );
    }

    // Create supporting reference
    const reference = new SupportingReference(
      params.supportingDocumentId,
      params.supportingDocumentUrl,
      matchResult.primary!
    );

    // Create annotation
    const annotation = new Annotation(
      params.sourceDocumentId,
      params.sourceDocumentTitle,
      params.highlightedText,
      params.highlightStartOffset,
      params.highlightEndOffset,
      params.searchQuery,
      reference,
      params.createdBy,
      params.userComment,
      params.tags
    );

    // Persist
    await this.annotationRepository.save(annotation);

    return annotation;
  }

  async getAnnotation(id: string): Promise<Annotation | null> {
    return this.annotationRepository.findById(id);
  }

  async listAnnotations(sourceDocumentId?: string): Promise<Annotation[]> {
    if (sourceDocumentId) {
      return this.annotationRepository.findBySourceDocument(sourceDocumentId);
    }
    return this.annotationRepository.findAll();
  }

  async updateAnnotation(
    id: string,
    updates: { comment?: string; tags?: string[]; status?: 'active' | 'archived' }
  ): Promise<Annotation | null> {
    const annotation = await this.annotationRepository.findById(id);
    if (!annotation) return null;

    if (updates.comment !== undefined) {
      annotation.updateComment(updates.comment);
    }
    if (updates.tags !== undefined) {
      annotation.updateTags(updates.tags);
    }
    if (updates.status === 'archived') {
      annotation.archive();
    }

    await this.annotationRepository.update(annotation);
    return annotation;
  }

  async deleteAnnotation(id: string): Promise<void> {
    await this.annotationRepository.delete(id);
  }
}

/**
 * Document Management Service
 */
export class DocumentService {
  private documentRepository: IDocumentRepository;

  constructor(documentRepository: IDocumentRepository) {
    this.documentRepository = documentRepository;
  }

  async createDocument(
    fileName: string,
    contentType: 'docx' | 'pptx' | 'pdf',
    size: number,
    storageUrl: string,
    uploadedBy: string
  ): Promise<Document> {
    const document = new Document(fileName, contentType, size, storageUrl, uploadedBy);
    await this.documentRepository.save(document);
    return document;
  }

  async getDocument(id: string): Promise<Document | null> {
    return this.documentRepository.findById(id);
  }

  async listDocuments(): Promise<Document[]> {
    return this.documentRepository.findAll();
  }
}
