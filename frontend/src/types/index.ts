/**
 * Frontend TypeScript Types
 */

export interface Document {
  documentId: string;
  fileName: string;
  contentType: 'docx' | 'pptx' | 'pdf';
  size: number;
  uploadedAt: string;
  uploadedBy: string;
  fullText?: string;
  pageCount?: number;
  paragraphCount?: number;
}

export interface PPTXStructureContainer {
  shapeId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  paragraphs: string[];
}

export interface PPTXStructureImage {
  elementId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  name?: string;
  contentType: string;
  dataUri: string;
}

export type PPTXStructureElement =
  | ({ type: 'text' } & PPTXStructureContainer)
  | ({ type: 'image' } & PPTXStructureImage);

export interface PPTXSlideStructure {
  slideNumber: number;
  containers: PPTXStructureContainer[];
  elements: PPTXStructureElement[];
  notes: string[];
}

export interface PPTXStructureResponse {
  fileName: string;
  slideWidth: number;
  slideHeight: number;
  slides: PPTXSlideStructure[];
}

export interface PPTXRenderedSlide {
  slideNumber: number;
  imageUrl: string;
  fileName: string;
}

export interface PPTXRenderedSlidesResponse {
  documentId: string;
  fileName: string;
  slides: PPTXRenderedSlide[];
  engine: 'libreoffice-local';
}

export interface KnowledgeBaseFile {
  fileId: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  size: number;
  url: string;
  uploadedAt: string;
}

export interface LocationReference {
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
  extractedAt: string;
  extractionMethod: string;
}

export interface Annotation {
  annotationId: string;
  sourceDocumentId: string;
  sourceDocumentTitle: string;
  highlightedText: string;
  highlightStartOffset: number;
  highlightEndOffset: number;
  searchQueryUsed: string;
  supportingDocumentUrl: string;
  locationReference: LocationReference;
  userComment: string;
  tags: string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  status: 'active' | 'archived';
}

export interface CreateAnnotationPayload {
  sourceDocumentId: string;
  highlightedText: string;
  highlightStartOffset: number;
  highlightEndOffset: number;
  searchQuery: string;
  supportingDocumentUrl: string;
  userComment?: string;
  tags?: string[];
}

export interface AppState {
  sourceDocument: Document | null;
  selectedText: string;
  selectedTextOffset: { start: number; end: number };
  searchQuery: string;
  isSearching: boolean;
  supportingDocumentUrl: string;
  supportingDocument: Document | null;
  currentAnnotation: Annotation | null;
  allAnnotations: Annotation[];
  error: string | null;
  success: string | null;

  // Actions
  setSourceDocument: (doc: Document | null) => void;
  setSelectedText: (text: string, start: number, end: number) => void;
  setSearchQuery: (query: string) => void;
  setSupportingDocument: (doc: Document, url: string) => void;
  createAnnotation: (payload: CreateAnnotationPayload) => Promise<void>;
  fetchAnnotations: (docId?: string) => Promise<void>;
  clearError: () => void;
  clearSuccess: () => void;
}
