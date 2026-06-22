/**
 * Request/Response DTOs for the Annotation API
 */

// ============ Document DTOs ============

export interface DocumentMetadataDTO {
  documentId: string;
  fileName: string;
  contentType: 'docx' | 'pptx' | 'pdf';
  size: number;
  uploadedAt: string; // ISO8601
  uploadedBy: string;
  parseStatus: 'pending' | 'success' | 'failed';
  pageCount?: number;
  paragraphCount?: number;
}

// ============ Location Reference DTOs ============

export interface LocationReferenceDTO {
  referenceId: string;
  matchedText: string;
  confidence: number;
  matchType: 'exact' | 'fuzzy' | 'contextual';
  pageNumber?: number;
  paragraphNumber?: number;
  lineNumber?: number;
  slideNumber?: number;
  shapeNumber?: number;
  textRunNumber?: number;
  extractedAt: string; // ISO8601
  extractionMethod: string;
}

// ============ Annotation DTOs ============

export interface CreateAnnotationRequest {
  sourceDocumentId: string;
  highlightedText: string;
  highlightStartOffset: number;
  highlightEndOffset: number;
  searchQuery: string;
  supportingDocumentUrl: string;
  userComment?: string;
  tags?: string[];
}

export interface CreateAnnotationResponse {
  annotationId: string;
  sourceDocumentId: string;
  sourceDocumentTitle: string;
  highlightedText: string;
  supportingDocumentUrl: string;
  locationReference: LocationReferenceDTO;
  createdAt: string;
  status: string;
}

export interface GetAnnotationResponse {
  annotationId: string;
  sourceDocumentId: string;
  sourceDocumentTitle: string;
  highlightedText: string;
  highlightStartOffset: number;
  highlightEndOffset: number;
  searchQueryUsed: string;
  supportingDocumentUrl: string;
  locationReference: LocationReferenceDTO;
  userComment: string;
  tags: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  status: string;
}

export interface ListAnnotationsResponse {
  annotations: GetAnnotationResponse[];
  pagination: {
    total: number;
    limit: number;
    offset: number;
  };
}

export interface UpdateAnnotationRequest {
  userComment?: string;
  tags?: string[];
  status?: 'active' | 'archived';
}

// ============ Location Resolution DTOs ============

export interface ResolveLocationRequest {
  documentUrl: string;
  searchText: string;
  contentType: 'docx' | 'pptx' | 'pdf';
}

export interface ResolveLocationResponse {
  primary: LocationReferenceDTO | null;
  alternatives: LocationReferenceDTO[];
  strategy: string;
  resolutionTime: number; // ms
}

// ============ Upload DTOs ============

export interface UploadDocumentResponse {
  documentId: string;
  fileName: string;
  contentType: string;
  size: number;
  message: string;
  fullText?: string;
  pageCount?: number;
  paragraphCount?: number;
}

// ============ PPTX Structure DTOs ============

export interface PPTXStructureContainerDTO {
  shapeId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  paragraphs: string[];
}

export interface PPTXStructureImageDTO {
  elementId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  name?: string;
  contentType: string;
  dataUri: string;
}

export type PPTXStructureElementDTO =
  | ({ type: 'text' } & PPTXStructureContainerDTO)
  | ({ type: 'image' } & PPTXStructureImageDTO);

export interface PPTXSlideStructureDTO {
  slideNumber: number;
  containers: PPTXStructureContainerDTO[];
  elements: PPTXStructureElementDTO[];
  notes: string[];
}

export interface PPTXStructureResponse {
  fileName: string;
  slideWidth: number;
  slideHeight: number;
  slides: PPTXSlideStructureDTO[];
}

// ============ Error Response ============

export interface ErrorResponse {
  error: {
    code: string;
    message: string;
    details?: Record<string, any>;
  };
}
