# Document Annotation & Evidence Search Platform
## Enterprise Architecture Design Document (ADD)

**Document Status:** Architecture Design Review  
**Date:** June 2026  
**Version:** 1.0  
**Audience:** Senior Architects, Engineering Managers, Technical Leadership

---

## Executive Summary

This document describes the architecture for an enterprise-grade document annotation and evidence search platform. The system enables users to highlight text in source documents, search for supporting evidence, and create rich annotations linked to precise document locations across multiple formats (DOCX, PPTX, PDF).

**Key Challenge:** The Search API returns only document URLs, not location metadata. Our system must reverse-engineer precise document locations (page numbers, paragraph indices, line numbers) from highlighted text.

**Core Solution:** A **Location Resolution Engine** that combines exact/fuzzy matching, confidence scoring, and format-specific parsing to build structured location references.

---

## 1. High-Level Architecture

### 1.1 System Context Diagram

```
┌─────────────────────────────────────────────────────────────────────┐
│                     Document Review Application (UI)                 │
│  - Document Viewer                                                   │
│  - Text Highlighting                                                 │
│  - Annotation UI                                                     │
└──────────────────────────┬──────────────────────────────────────────┘
                           │
        ┌──────────────────┴──────────────────┐
        │                                      │
        ▼                                      ▼
┌───────────────────┐            ┌─────────────────────────┐
│  Annotation API   │            │  Search API (External)  │
│  - Create         │            │  Input: Query String    │
│  - Retrieve       │            │  Output: Document URL   │
│  - Navigate       │            └─────────────────────────┘
└────────┬──────────┘
         │
         ▼
┌─────────────────────────────────────────────────────────────┐
│              Document Processing Pipeline                    │
│                                                               │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────┐  │
│  │ Document     │  │ Document     │  │ Location         │  │
│  │ Retrieval    │→ │ Parsing      │→ │ Resolution       │  │
│  │              │  │              │  │ Engine           │  │
│  └──────────────┘  └──────────────┘  └──────────────────┘  │
│                                                               │
└────────────┬─────────────────────────────────────────────────┘
             │
             ▼
┌──────────────────────────────────────┐
│  Persistence Layer                   │
│  - PostgreSQL                        │
│  - Document Store (S3/Blob Storage)  │
│  - Audit Event Log                   │
└──────────────────────────────────────┘
```

### 1.2 Core Components

#### **UI Layer**
- **Document Viewer:** Renders DOCX, PPTX, PDF with text selection capability
- **Annotation UI:** Displays annotations, comments, and evidence links
- **Evidence Navigator:** Shows supporting document location with preview

#### **API Layer** (Annotation Service)
- RESTful APIs for annotation CRUD operations
- Coordinates between Search API and Document Processing Pipeline
- Request validation, error handling, rate limiting

#### **Document Processing Pipeline**
- **Document Retrieval Service:** Fetches documents from storage via URL
- **Document Parser:** Format-specific parsing (DOCX→XML, PPTX→XML, PDF→text/binary)
- **Location Resolution Engine:** Determines precise location metadata
- **Annotation Builder:** Constructs final annotation with reference data

#### **Persistence Layer**
- PostgreSQL for relational data (annotations, documents, audit logs)
- Object Storage (S3/Azure Blob) for document binaries
- Optional: Document Cache (Redis) for frequently accessed documents

---

## 2. Domain-Driven Design

### 2.1 Aggregates

#### **Annotation Aggregate** (Root: Annotation)
```
Annotation (Aggregate Root)
├── AnnotationId (UUID)
├── SourceDocument (ValueObject)
│   ├── DocumentId
│   ├── FileName
│   ├── HighlightedText
│   └── HighlightLocation (StartOffset, EndOffset)
├── SupportingReference (Entity)
│   ├── ReferenceId
│   ├── SupportingDocument (ValueObject)
│   │   ├── DocumentId
│   │   ├── DocumentUrl
│   │   └── RetrievalStatus
│   └── LocationMetadata (ValueObject)
│       ├── PageNumber
│       ├── ParagraphNumber
│       ├── LineNumber
│       ├── MatchedText
│       ├── MatchType (exact|fuzzy)
│       └── ConfidenceScore
├── SearchRequest (ValueObject)
│   ├── QueryText
│   ├── SearchTimestamp
│   └── SearchResult
├── Metadata (ValueObject)
│   ├── CreatedBy (UserId)
│   ├── CreatedAt (Timestamp)
│   ├── UpdatedAt (Timestamp)
│   └── Status (active|archived)
└── AuditTrail (Collection of AuditEvent)
    └── AuditEvent (ValueObject)
        ├── EventType
        ├── Timestamp
        ├── Actor
        └── Details
```

#### **Document Aggregate** (Root: Document)
```
Document (Aggregate Root)
├── DocumentId (UUID)
├── DocumentMetadata (Entity)
│   ├── FileName
│   ├── ContentType (docx|pptx|pdf)
│   ├── Size (bytes)
│   ├── UploadedAt
│   ├── UploadedBy
│   └── StorageUrl
├── ParsedContent (Entity) - Lazy-loaded
│   ├── Format-specific structure
│   ├── CacheKey
│   └── ExpiresAt
└── DocumentIndex (Entity)
    ├── PageCount
    ├── ParagraphCount
    ├── FullTextIndex (for search)
    └── LastIndexedAt
```

### 2.2 Entities

- **Annotation:** Document root, mutable lifecycle
- **SupportingReference:** Immutable after creation, linked to annotation
- **Document:** Document metadata and structure information
- **AuditEvent:** Immutable event record

### 2.3 Value Objects

- **DocumentLocation:** {pageNumber, paragraphNumber, lineNumber}
- **LocationMetadata:** Immutable location data with confidence
- **MatchResult:** {matchedText, matchType, confidence}
- **DocumentUrl:** Type-safe URL abstraction
- **TextRange:** {startOffset, endOffset, text}

### 2.4 Domain Services

#### **LocationResolutionService**
Resolves highlighted text to precise document location:
- Input: `{document: Document, searchText: string}`
- Output: `LocationMetadata`
- Strategies: Exact match → Fuzzy match → Contextual match

#### **SearchCoordinationService**
Orchestrates Search API and local resolution:
- Input: `{query: string, sourceDocument: Document}`
- Output: `{documentUrl: string, references: LocationMetadata[]}`

#### **AnnotationService**
Creates and manages annotations:
- Input: `{sourceDoc, highlightedText, supportingDocUrl}`
- Output: `Annotation`
- Side effects: Triggers document processing pipeline

### 2.5 Repositories

- **AnnotationRepository:** Persists annotations
- **DocumentRepository:** Persists document metadata
- **AuditEventRepository:** Append-only event log

---

## 3. Design Patterns

### 3.1 Strategy Pattern: Document Parsing

**Problem:** Different document formats (DOCX, PPTX, PDF) have different structures.

**Solution:** Strategy pattern for format-specific parsers:

```typescript
interface DocumentParsingStrategy {
  canHandle(contentType: string): boolean;
  parse(documentStream: Stream): Promise<ParsedDocument>;
  extractPages(parsed: ParsedDocument): Page[];
  extractParagraphs(page: Page): Paragraph[];
}

// Implementations: DocxParsingStrategy, PptxParsingStrategy, PdfParsingStrategy

class DocumentParser {
  constructor(strategies: DocumentParsingStrategy[]) {}
  
  async parse(document: Document): Promise<ParsedDocument> {
    const strategy = this.strategies.find(s => s.canHandle(document.contentType));
    return strategy.parse(document.stream);
  }
}
```

**Why:** Encapsulates format-specific complexity, enables new format support without modifying existing code.

### 3.2 Strategy Pattern: Text Matching

**Problem:** Exact matches fail when document has slight variations.

**Solution:** Matching strategy hierarchy:

```typescript
interface TextMatchingStrategy {
  match(sourceText: string, targetText: string): MatchResult | null;
  priority: number;
}

// Implementations:
// - ExactMatchStrategy (priority: 1, confidence: 1.0)
// - LevenshteinFuzzyMatchStrategy (priority: 2, confidence: 0.85-0.95)
// - NormalizedWhitespaceStrategy (priority: 3, confidence: 0.95)
// - ContextualMatchStrategy (priority: 4, confidence: 0.70-0.85)

class LocationResolutionEngine {
  async resolve(document: Document, text: string): Promise<LocationMetadata[]> {
    for (const strategy of this.strategies.sortByPriority()) {
      const matches = await strategy.match(text, document.content);
      if (matches && matches.confidence >= CONFIDENCE_THRESHOLD) {
        return matches;
      }
    }
  }
}
```

**Why:** Graceful degradation from precise to approximate matching; scoring reflects confidence.

### 3.3 Factory Pattern: Document Service Creation

**Problem:** Different document types require different retrieval mechanisms (HTTP, S3, SharePoint).

**Solution:** Factory pattern:

```typescript
interface DocumentRetrievalService {
  canHandle(url: URL): boolean;
  retrieve(url: URL): Promise<DocumentStream>;
}

// Implementations: HttpDocumentRetrieval, S3DocumentRetrieval, SharePointRetrieval

class DocumentRetrievalFactory {
  static createService(url: URL): DocumentRetrievalService {
    if (url.protocol === 'https:') return new HttpDocumentRetrieval();
    if (url.hostname.includes('s3')) return new S3DocumentRetrieval();
    if (url.hostname.includes('sharepoint')) return new SharePointRetrieval();
  }
}
```

**Why:** Extensible source support; new storage providers added without modifying core logic.

### 3.4 Adapter Pattern: Legacy Document API Integration

**Problem:** Existing Search API returns different response structure than our internal models.

**Solution:** Adapter layer:

```typescript
interface SearchApiResponse {
  documentUrl: string;
}

class DocumentLocationAdapter {
  adapt(searchResponse: SearchApiResponse): Document {
    return new Document({
      url: searchResponse.documentUrl,
      retrievalStatus: RetrievalStatus.PENDING
    });
  }
}
```

**Why:** Decouples domain model from external API contracts; enables API version changes.

### 3.5 Template Method Pattern: Document Processing Pipeline

**Problem:** All document types follow similar processing steps but with format-specific details.

**Solution:** Template method:

```typescript
abstract class DocumentProcessingTemplate {
  async process(document: Document): Promise<ProcessedDocument> {
    const retrieved = await this.retrieve(document);
    const parsed = await this.parse(retrieved);
    const indexed = await this.buildIndex(parsed);
    return { ...parsed, index: indexed };
  }

  protected abstract parse(stream: Stream): Promise<ParsedDocument>;
  protected abstract buildIndex(parsed: ParsedDocument): Promise<Index>;
}

class DocxProcessor extends DocumentProcessingTemplate {
  protected async parse(stream: Stream): Promise<ParsedDocument> {
    // DOCX-specific parsing: extract from ZIP, process XML
  }
}
```

**Why:** Code reuse; enforces consistent pipeline across formats.

### 3.6 Chain of Responsibility Pattern: Location Resolution Fallback

**Problem:** Multiple matching strategies with different confidence levels and computational costs.

**Solution:** Chain pattern:

```typescript
abstract class LocationResolver {
  protected next: LocationResolver | null = null;

  setNext(resolver: LocationResolver): LocationResolver {
    this.next = resolver;
    return resolver;
  }

  async resolve(document: Document, text: string): Promise<LocationMetadata | null> {
    const result = await this.doResolve(document, text);
    if (result && result.confidence >= THRESHOLD) return result;
    return this.next?.resolve(document, text) ?? null;
  }

  protected abstract doResolve(
    document: Document, 
    text: string
  ): Promise<LocationMetadata | null>;
}

// Chain setup:
const exactResolver = new ExactMatchResolver();
const fuzzyResolver = new FuzzyMatchResolver();
const contextualResolver = new ContextualMatchResolver();

exactResolver.setNext(fuzzyResolver).setNext(contextualResolver);
```

**Why:** Graceful degradation; adds new match strategies by extending chain; clear separation of concerns.

### 3.7 CQRS for Audit Trail

**Problem:** Heavy read/write asymmetry; audit events are write-heavy, annotations are read-heavy.

**Solution:** Command-Query Responsibility Segregation:

```typescript
// Command side (writes)
class CreateAnnotationCommand {
  execute(params: CreateAnnotationParams): Promise<AnnotationId> {
    // 1. Create annotation (write to primary model)
    // 2. Emit AnnotationCreatedEvent
    // 3. PublishEvent (to audit stream, analytics, etc.)
  }
}

// Query side (reads)
class AnnotationQueryService {
  async getAnnotationWithReferences(annotationId: AnnotationId): Promise<AnnotationView> {
    // Optimized read model, possibly denormalized
  }
}

// Event store (append-only)
class AuditEventStore {
  async append(event: DomainEvent): Promise<void> {
    // Immutable append - perfect for compliance
  }
}
```

**Why:** Audit trail is compliance-critical; append-only event store provides tamper-proof records; separate read/write optimization.

---

## 4. Document Parsing Strategy

### 4.1 DOCX (.docx) Format

**Format Details:**
- ZIP archive containing XML files
- Main content in `word/document.xml`
- Comments in `word/comments.xml`
- Document structure:
  ```
  document.xml:
    ├── body
    │   └── p (paragraph)
    │       └── r (run/text segment)
    │           └── t (text content)
    ├── Paragraph numbering determined by p element index
    ├── Line breaks by text content and layout
    └── Comments stored separately with range references
  ```

**Parsing Approach:**

```
1. Extract ZIP → get word/document.xml
2. Parse XML using DOM/XPath
3. Build logical structure:
   - Iterate through <p> elements (paragraphs)
   - For each <p>, extract all <r><t> sequences
   - Assign paragraph number (sequential index)
   - Track character offsets for line breaks
4. Index paragraph text for matching
5. Build reverse mapping: (searchText) → (paragraphNumber, lineNumber)
```

**Location Metadata Output:**
```json
{
  "pageNumber": 12,
  "paragraphNumber": 47,
  "lineNumber": 3,
  "matchedText": "Cough tab with 0.5mg of phosphate",
  "paragraphContent": "The drug consisted of Cough tab with 0.5mg of phosphate as active ingredient...",
  "matchType": "exact",
  "confidence": 1.0
}
```

**Comment Attachment Strategy:**
- DOCX comments are stored separately with range references
- Store annotation reference in `word/comments.xml` as custom comment
- Alternative (POC): Create separate annotation metadata file in package

### 4.2 PPTX (.pptx) Format

**Format Details:**
- ZIP archive with slide XMLs in `ppt/slides/slide1.xml`, etc.
- Slide structure:
  ```
  slide.xml:
    ├── cSld (common slide)
    │   └── spTree (shape tree)
    │       ├── sp (shape - text box)
    │       │   ├── nvSpPr (non-visual props)
    │       │   └── txBody
    │       │       └── p (paragraph)
    │       │           └── r (run)
    │       │               └── t (text)
    │       ├── grpSp (group shape)
    │       └── graphicFrame (table, chart)
    └── Shape numbering by spTree index
  ```

**Parsing Approach:**

```
1. Extract ZIP → iterate slide XMLs
2. For each slide:
   - Parse slide number from filename
   - Build shape tree from spTree
   - For each shape (sp element):
     - Assign shape number (spTree index)
     - Extract text from txBody
     - Extract paragraphs
     - Build line-level index
3. Create slide-shape-paragraph mapping
4. Index text content
```

**Location Metadata Output:**
```json
{
  "slideNumber": 5,
  "shapeNumber": 3,
  "paragraphNumber": 2,
  "textRunNumber": 1,
  "matchedText": "Cough tab with 0.5mg of phosphate",
  "matchType": "exact",
  "confidence": 1.0
}
```

**Special Considerations:**
- Text may span multiple shapes
- Table cells are separate shapes
- Headers/footers are master slide elements
- Animations may affect layout visibility

### 4.3 PDF Format

**Format Details:**
- Binary format with content streams
- Text extraction is lossy; coordinates may be approximate
- Structure:
  ```
  PDF:
    ├── Catalog
    ├── Pages (tree structure)
    │   └── Page objects
    │       ├── MediaBox (page dimensions)
    │       ├── Contents (text/drawing operations)
    │       └── Resources
    └── Text is encoded in content stream with positioning
  ```

**Parsing Approach:**

```
1. Use PDF extraction library (pdfjs, pypdf, pdfplumber)
2. For each page:
   - Extract text with positioning information
   - Build character-level coordinate mapping
   - Group text into logical lines/paragraphs (heuristic-based)
3. Create reverse mapping: text → coordinates
4. For matches:
   - Identify character positions
   - Extract bounding box coordinates
   - Estimate "line number" from vertical position
5. Optional: OCR for scanned PDFs (Phase 2+)
```

**Location Metadata Output:**
```json
{
  "pageNumber": 12,
  "boundingBox": {
    "x0": 72.5,
    "y0": 650.3,
    "x1": 320.2,
    "y1": 665.8
  },
  "estimatedLineNumber": 15,
  "matchedText": "Cough tab with 0.5mg of phosphate",
  "matchType": "fuzzy",
  "confidence": 0.92,
  "extractionMethod": "text_extraction"
}
```

**Special Considerations:**
- Text extraction from scanned PDFs requires OCR (not in Phase 1)
- Coordinate systems vary (origin at bottom-left vs top-left)
- Text may be split across form fields
- Tables may not preserve logical structure

---

## 5. Location Resolution Engine

### 5.1 Overview

The Location Resolution Engine is the **core intellectual property** of this system. It converts:

**Input:**
```
{
  document: ParsedDocument,
  selectedText: string,
  documentMetadata: DocumentMetadata
}
```

**Output:**
```
{
  pageNumber: number,
  paragraphNumber: number,
  lineNumber: number,
  matchedText: string,
  confidence: number,
  matchType: "exact" | "fuzzy" | "contextual",
  metadata: {...}
}
```

### 5.2 Resolution Strategy Hierarchy

```
Priority 1: EXACT MATCH (confidence: 1.0)
├─ Byte-for-byte text match
├─ Case-sensitive
└─ Used when document structure is preserved

Priority 2: NORMALIZED WHITESPACE (confidence: 0.95-0.98)
├─ Collapse multiple whitespace
├─ Normalize line breaks
├─ Trim leading/trailing
└─ Handles minor formatting changes

Priority 3: CASE-INSENSITIVE (confidence: 0.92-0.95)
├─ Lowercase both strings
├─ Account for capitalization differences
└─ Common when display vs source differ

Priority 4: LEVENSHTEIN FUZZY MATCH (confidence: 0.85-0.92)
├─ Edit distance algorithm
├─ Threshold: 90% similarity
├─ Accounts for:
│  ├─ OCR errors
│  ├─ Missing hyphens
│  ├─ Spelling variations
│  └─ Character encoding issues
└─ Computational cost: O(n*m)

Priority 5: CONTEXTUAL MATCH (confidence: 0.70-0.85)
├─ Match surrounding sentences
├─ Match key phrases within document context
├─ Useful when exact text unavailable
└─ High computational cost

Priority 6: SEMANTIC MATCH (Future - Phase 2+)
├─ LLM/embedding-based matching
├─ Handles paraphrasing
└─ Requires ML infrastructure
```

### 5.3 Algorithm: Multi-Strategy Resolution

```typescript
async function resolveLocation(
  document: ParsedDocument,
  selectedText: string,
  context: ResolutionContext
): Promise<MatchResult> {
  
  // Phase 1: Preprocessing
  const normalizedText = normalize(selectedText);
  const documentIndex = buildIndex(document);
  
  // Phase 2: Strategy execution
  for (const strategy of STRATEGY_CHAIN) {
    const matches = await strategy.findMatches(
      normalizedText,
      documentIndex,
      context
    );
    
    // Phase 3: Ranking
    const rankedMatches = rankMatches(matches, normalizedText);
    
    // Phase 4: Filtering
    const filtered = rankedMatches.filter(
      m => m.confidence >= CONFIDENCE_THRESHOLD
    );
    
    if (filtered.length > 0) {
      // Return best match with alternatives
      return {
        primary: filtered[0],
        alternatives: filtered.slice(1, 5),
        strategy: strategy.name
      };
    }
  }
  
  // Fallback
  return {
    primary: null,
    alternatives: [],
    strategy: "NO_MATCH"
  };
}
```

### 5.4 Handling Ambiguity

**Problem:** Text appears multiple times in document.

**Solution:** Confidence-weighted matching:

```
1. Find all occurrences
2. Calculate confidence for each:
   - Exact match context (surrounding sentences match?)
   - Position probability (earlier in doc = more likely?)
   - Frequency (unique text = higher confidence?)
   - Source document structure (in expected section?)
3. Return top N matches with confidence scores
4. UI shows alternatives for user selection
```

Example:
```json
{
  "matches": [
    {
      "location": { "pageNumber": 12, "paragraphNumber": 4, ... },
      "confidence": 0.99,
      "reason": "Exact match with strong context alignment"
    },
    {
      "location": { "pageNumber": 8, "paragraphNumber": 12, ... },
      "confidence": 0.65,
      "reason": "Fuzzy match, weak context"
    }
  ]
}
```

### 5.5 Confidence Scoring Formula

```
confidence = (
  exactnessScore * 0.5 +
  contextualityScore * 0.3 +
  positionalScore * 0.1 +
  frequencyScore * 0.1
)

where:
- exactnessScore: 1.0 for exact, 0.85-0.95 for fuzzy, <0.85 for contextual
- contextualityScore: how well surrounding text matches
- positionalScore: probability based on document structure
- frequencyScore: 1.0 if unique, <1.0 if repeated
```

---

## 6. Annotation Model

### 6.1 Normalized Annotation Schema

```typescript
// Primary annotation record
interface Annotation {
  annotationId: UUID;
  
  // Source (what user highlighted)
  sourceDocumentId: UUID;
  sourceDocumentTitle: string;
  highlightedText: string;
  highlightStartOffset: number;  // Character offset in document
  highlightEndOffset: number;
  
  // Search & discovery
  searchQueryUsed: string;
  searchTimestamp: ISO8601DateTime;
  
  // Supporting reference
  supportingDocumentId: UUID;
  supportingDocumentUrl: URL;
  locationReference: LocationReference;  // See below
  
  // Metadata
  createdBy: UserId;
  createdAt: ISO8601DateTime;
  updatedAt: ISO8601DateTime;
  status: "active" | "archived" | "invalid";
  
  // Comment/note
  userComment: string;
  tags: string[];
  
  // Audit
  auditTrail: AuditEvent[];
}

// Location reference (supports multiple formats)
interface LocationReference {
  referenceId: UUID;
  matchedText: string;
  
  // Common fields
  confidence: number;  // 0.0-1.0
  matchType: "exact" | "fuzzy" | "contextual";
  
  // Format-specific: DOCX/PDF
  pageNumber?: number;
  paragraphNumber?: number;
  lineNumber?: number;
  
  // Format-specific: PPTX
  slideNumber?: number;
  shapeNumber?: number;
  textRunNumber?: number;
  
  // Format-specific: PDF
  boundingBox?: {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
  };
  
  // Fallback
  characterOffset?: number;
  
  // Metadata
  extractedAt: ISO8601DateTime;
  extractionMethod: "exact_match" | "fuzzy_match" | "contextual" | "semantic";
}

interface AuditEvent {
  eventId: UUID;
  annotationId: UUID;
  eventType: "created" | "updated" | "viewed" | "archived" | "error";
  actor: UserId;
  timestamp: ISO8601DateTime;
  details: Record<string, any>;
}
```

### 6.2 Example Annotation

```json
{
  "annotationId": "uuid-1234",
  "sourceDocumentId": "uuid-doc-src",
  "sourceDocumentTitle": "Clinical Trial Report A.docx",
  "highlightedText": "Cough tab with 0.5mg of phosphate",
  "highlightStartOffset": 2847,
  "highlightEndOffset": 2881,
  
  "searchQueryUsed": "Cough tab with 0.5mg of phosphate",
  "searchTimestamp": "2026-06-15T10:30:00Z",
  
  "supportingDocumentId": "uuid-doc-ref",
  "supportingDocumentUrl": "https://storage.example.com/SupportingDocument.docx",
  
  "locationReference": {
    "referenceId": "uuid-loc-ref",
    "matchedText": "Cough tab with 0.5mg of phosphate",
    "confidence": 0.98,
    "matchType": "exact",
    "pageNumber": 12,
    "paragraphNumber": 4,
    "lineNumber": 17,
    "extractedAt": "2026-06-15T10:30:05Z",
    "extractionMethod": "exact_match"
  },
  
  "createdBy": "user-123",
  "createdAt": "2026-06-15T10:30:06Z",
  "updatedAt": "2026-06-15T10:30:06Z",
  "status": "active",
  
  "userComment": "This matches the supporting documentation",
  "tags": ["verified", "high-confidence"],
  
  "auditTrail": [
    {
      "eventId": "uuid-evt-1",
      "eventType": "created",
      "actor": "user-123",
      "timestamp": "2026-06-15T10:30:06Z",
      "details": {
        "source": "annotation_service",
        "processingTime": 450  // ms
      }
    }
  ]
}
```

---

## 7. Persistence Model

### 7.1 Database Schema (PostgreSQL)

```sql
-- Core tables

CREATE TABLE documents (
  document_id UUID PRIMARY KEY,
  file_name VARCHAR(255) NOT NULL,
  content_type VARCHAR(50) NOT NULL,  -- docx, pptx, pdf
  size_bytes BIGINT NOT NULL,
  storage_url VARCHAR(2048) NOT NULL,
  uploaded_by UUID NOT NULL,
  uploaded_at TIMESTAMP NOT NULL,
  parsed_at TIMESTAMP,
  parse_status VARCHAR(50) DEFAULT 'pending',  -- pending, success, failed
  page_count INTEGER,
  paragraph_count INTEGER,
  full_text_search TSVECTOR,  -- PostgreSQL full-text search
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  CONSTRAINT ck_content_type CHECK (content_type IN ('docx', 'pptx', 'pdf'))
);

CREATE INDEX idx_documents_uploaded_by ON documents(uploaded_by);
CREATE INDEX idx_documents_parse_status ON documents(parse_status);
CREATE INDEX idx_documents_full_text ON documents USING GIN(full_text_search);

-- Annotations (main entity)

CREATE TABLE annotations (
  annotation_id UUID PRIMARY KEY,
  source_document_id UUID NOT NULL REFERENCES documents(document_id),
  source_document_title VARCHAR(255) NOT NULL,
  highlighted_text TEXT NOT NULL,
  highlight_start_offset INTEGER NOT NULL,
  highlight_end_offset INTEGER NOT NULL,
  
  search_query_used TEXT NOT NULL,
  search_timestamp TIMESTAMP NOT NULL,
  
  supporting_document_id UUID NOT NULL REFERENCES documents(document_id),
  supporting_document_url VARCHAR(2048) NOT NULL,
  
  user_comment TEXT,
  status VARCHAR(50) DEFAULT 'active',  -- active, archived, invalid
  
  created_by UUID NOT NULL,
  created_at TIMESTAMP DEFAULT NOW(),
  updated_at TIMESTAMP DEFAULT NOW(),
  
  CONSTRAINT ck_status CHECK (status IN ('active', 'archived', 'invalid'))
);

CREATE INDEX idx_annotations_source_doc ON annotations(source_document_id);
CREATE INDEX idx_annotations_supporting_doc ON annotations(supporting_document_id);
CREATE INDEX idx_annotations_created_by ON annotations(created_by);
CREATE INDEX idx_annotations_created_at ON annotations(created_at DESC);

-- Location references (immutable)

CREATE TABLE location_references (
  reference_id UUID PRIMARY KEY,
  annotation_id UUID NOT NULL REFERENCES annotations(annotation_id) ON DELETE CASCADE,
  
  matched_text TEXT NOT NULL,
  confidence NUMERIC(3,2) NOT NULL,  -- 0.00-1.00
  match_type VARCHAR(50) NOT NULL,  -- exact, fuzzy, contextual
  
  -- DOCX/PDF fields
  page_number INTEGER,
  paragraph_number INTEGER,
  line_number INTEGER,
  
  -- PPTX fields
  slide_number INTEGER,
  shape_number INTEGER,
  text_run_number INTEGER,
  
  -- PDF fields
  bounding_box_x0 NUMERIC(10,2),
  bounding_box_y0 NUMERIC(10,2),
  bounding_box_x1 NUMERIC(10,2),
  bounding_box_y1 NUMERIC(10,2),
  
  -- Fallback
  character_offset INTEGER,
  
  extracted_at TIMESTAMP NOT NULL,
  extraction_method VARCHAR(50) NOT NULL,  -- exact_match, fuzzy_match, etc.
  
  created_at TIMESTAMP DEFAULT NOW(),
  
  CONSTRAINT ck_match_type CHECK (match_type IN ('exact', 'fuzzy', 'contextual'))
);

CREATE INDEX idx_location_refs_annotation ON location_references(annotation_id);
CREATE INDEX idx_location_refs_confidence ON location_references(confidence DESC);

-- Annotation tags

CREATE TABLE annotation_tags (
  annotation_id UUID NOT NULL REFERENCES annotations(annotation_id) ON DELETE CASCADE,
  tag VARCHAR(100) NOT NULL,
  PRIMARY KEY (annotation_id, tag)
);

CREATE INDEX idx_annotation_tags ON annotation_tags(tag);

-- Audit event log (append-only)

CREATE TABLE audit_events (
  event_id UUID PRIMARY KEY,
  annotation_id UUID REFERENCES annotations(annotation_id) ON DELETE SET NULL,
  event_type VARCHAR(50) NOT NULL,  -- created, updated, viewed, archived, error
  actor UUID NOT NULL,
  event_timestamp TIMESTAMP NOT NULL,
  
  -- Flexible details
  details JSONB,
  
  created_at TIMESTAMP DEFAULT NOW(),
  
  CONSTRAINT ck_event_type CHECK (event_type IN (
    'created', 'updated', 'viewed', 'archived', 'error', 'location_resolved'
  ))
);

CREATE INDEX idx_audit_events_annotation ON audit_events(annotation_id);
CREATE INDEX idx_audit_events_actor ON audit_events(actor);
CREATE INDEX idx_audit_events_timestamp ON audit_events(event_timestamp DESC);

-- Search requests (telemetry/analytics)

CREATE TABLE search_requests (
  request_id UUID PRIMARY KEY,
  query_text TEXT NOT NULL,
  source_document_id UUID NOT NULL REFERENCES documents(document_id),
  
  api_response_status VARCHAR(50),  -- success, failed, timeout
  api_response_time_ms INTEGER,
  document_url VARCHAR(2048),
  
  user_id UUID NOT NULL,
  requested_at TIMESTAMP DEFAULT NOW()
);

CREATE INDEX idx_search_requests_user ON search_requests(user_id);
CREATE INDEX idx_search_requests_timestamp ON search_requests(requested_at DESC);

-- Document cache metadata

CREATE TABLE document_cache (
  document_id UUID PRIMARY KEY REFERENCES documents(document_id),
  cache_key VARCHAR(255) UNIQUE NOT NULL,
  cached_at TIMESTAMP NOT NULL,
  expires_at TIMESTAMP NOT NULL,
  hit_count INTEGER DEFAULT 0,
  
  CONSTRAINT ck_cache_valid CHECK (expires_at > cached_at)
);

CREATE INDEX idx_document_cache_expires ON document_cache(expires_at);
```

### 7.2 Data Relationships

```
documents (1) ──────────────────────── (N) annotations
                   source_document
documents (1) ──────────────────────── (N) annotations
                supporting_document
annotations (1) ──────────────────────── (N) location_references
annotations (1) ──────────────────────── (N) annotation_tags
annotations (1) ──────────────────────── (N) audit_events
```

### 7.3 Consistency & ACID Guarantees

**Transaction: Create Annotation**
```
BEGIN TRANSACTION;
  1. INSERT annotation (source_doc, supporting_doc, highlighted_text)
  2. INSERT location_reference (matched location metadata)
  3. INSERT annotation_tags (if provided)
  4. INSERT audit_event (type: 'created')
  5. UPDATE documents SET updated_at = NOW()
COMMIT;
```

**Isolation Level:** READ_COMMITTED or REPEATABLE_READ to balance consistency and throughput.

**Constraints:**
- Foreign key constraints ensure referential integrity
- Check constraints on enums (status, match_type, event_type)
- Not-null constraints on critical fields

---

## 8. API Design

### 8.1 REST Endpoints

#### **1. Create Annotation (POST /annotations)**

**Request:**
```http
POST /api/v1/annotations HTTP/1.1
Content-Type: application/json
Authorization: Bearer <token>

{
  "sourceDocumentId": "uuid-doc-src",
  "highlightedText": "Cough tab with 0.5mg of phosphate",
  "highlightStartOffset": 2847,
  "highlightEndOffset": 2881,
  
  "searchQuery": "Cough tab with 0.5mg of phosphate",
  "supportingDocumentUrl": "https://storage.../SupportingDocument.docx",
  
  "userComment": "This matches the supporting documentation",
  "tags": ["verified", "high-confidence"]
}
```

**Response (202 Accepted - Async Processing):**
```http
HTTP/1.1 202 Accepted
Location: /api/v1/annotations/uuid-1234
X-Request-Id: req-trace-id

{
  "annotationId": "uuid-1234",
  "status": "processing",
  "statusUrl": "/api/v1/annotations/uuid-1234/status"
}
```

**Processing Flow:**
1. Validate request
2. Queue async job: `ProcessAnnotationJob`
3. Return 202 with tracking URL
4. Background job:
   - Retrieve supporting document
   - Parse document
   - Resolve location
   - Persist annotation
   - Emit events

**Response (200 OK - Synchronous, if configured):**
```http
HTTP/1.1 201 Created
Location: /api/v1/annotations/uuid-1234

{
  "annotationId": "uuid-1234",
  "sourceDocumentId": "uuid-doc-src",
  "sourceDocumentTitle": "Clinical Trial Report A.docx",
  "highlightedText": "Cough tab with 0.5mg of phosphate",
  
  "supportingDocumentId": "uuid-doc-ref",
  "locationReference": {
    "referenceId": "uuid-loc-ref",
    "matchedText": "Cough tab with 0.5mg of phosphate",
    "confidence": 0.98,
    "matchType": "exact",
    "pageNumber": 12,
    "paragraphNumber": 4,
    "lineNumber": 17
  },
  
  "createdAt": "2026-06-15T10:30:06Z",
  "status": "active"
}
```

**Error Response (400 Bad Request):**
```http
HTTP/1.1 400 Bad Request
Content-Type: application/problem+json

{
  "type": "https://api.example.com/errors/invalid-request",
  "title": "Invalid Request",
  "status": 400,
  "detail": "highlightedText must not be empty",
  "instance": "/api/v1/annotations",
  "requestId": "req-trace-id"
}
```

---

#### **2. Resolve Location (POST /annotations/resolve-location)**

**Purpose:** Standalone location resolution (useful for batch processing, testing).

**Request:**
```http
POST /api/v1/annotations/resolve-location HTTP/1.1
Content-Type: application/json
Authorization: Bearer <token>

{
  "documentId": "uuid-doc-ref",
  "documentUrl": "https://storage.../SupportingDocument.docx",
  "searchText": "Cough tab with 0.5mg of phosphate"
}
```

**Response (200 OK):**
```http
HTTP/1.1 200 OK
Content-Type: application/json

{
  "primary": {
    "referenceId": "uuid-loc-ref",
    "matchedText": "Cough tab with 0.5mg of phosphate",
    "confidence": 0.98,
    "matchType": "exact",
    "pageNumber": 12,
    "paragraphNumber": 4,
    "lineNumber": 17,
    "extractionMethod": "exact_match"
  },
  "alternatives": [
    {
      "matchedText": "cough tab with 0.5mg of phosphate",
      "confidence": 0.95,
      "matchType": "case_insensitive",
      "pageNumber": 8,
      "paragraphNumber": 12,
      "lineNumber": 3
    }
  ],
  "resolutionTime": 245  // milliseconds
}
```

**Error Response (404 Not Found):**
```http
HTTP/1.1 404 Not Found
Content-Type: application/problem+json

{
  "type": "https://api.example.com/errors/no-match-found",
  "title": "No Match Found",
  "status": 404,
  "detail": "Could not locate 'Cough tab with 0.5mg of phosphate' in document",
  "searchText": "Cough tab with 0.5mg of phosphate",
  "attemptedStrategies": [
    "exact_match",
    "normalized_whitespace",
    "case_insensitive",
    "fuzzy_match",
    "contextual"
  ]
}
```

---

#### **3. Get Annotation (GET /annotations/:id)**

**Request:**
```http
GET /api/v1/annotations/uuid-1234 HTTP/1.1
Authorization: Bearer <token>
```

**Response (200 OK):**
```http
HTTP/1.1 200 OK
Content-Type: application/json

{
  "annotationId": "uuid-1234",
  "sourceDocumentId": "uuid-doc-src",
  "sourceDocumentTitle": "Clinical Trial Report A.docx",
  "highlightedText": "Cough tab with 0.5mg of phosphate",
  
  "supportingDocumentId": "uuid-doc-ref",
  "supportingDocumentUrl": "https://storage.../SupportingDocument.docx",
  "locationReference": {
    "referenceId": "uuid-loc-ref",
    "matchedText": "Cough tab with 0.5mg of phosphate",
    "confidence": 0.98,
    "matchType": "exact",
    "pageNumber": 12,
    "paragraphNumber": 4,
    "lineNumber": 17
  },
  
  "userComment": "This matches the supporting documentation",
  "tags": ["verified", "high-confidence"],
  "status": "active",
  
  "createdBy": "user-123",
  "createdAt": "2026-06-15T10:30:06Z",
  "updatedAt": "2026-06-15T10:30:06Z"
}
```

---

#### **4. List Annotations (GET /annotations)**

**Request:**
```http
GET /api/v1/annotations?sourceDocId=uuid-doc-src&status=active&limit=20&offset=0 HTTP/1.1
Authorization: Bearer <token>
```

**Response (200 OK):**
```http
HTTP/1.1 200 OK
Content-Type: application/json

{
  "annotations": [
    { ... },
    { ... }
  ],
  "pagination": {
    "limit": 20,
    "offset": 0,
    "total": 150,
    "hasMore": true
  }
}
```

---

#### **5. Navigate to Evidence (GET /annotations/:id/navigate)**

**Purpose:** Generate a shareable link or embedded view for navigating to supporting document location.

**Request:**
```http
GET /api/v1/annotations/uuid-1234/navigate?format=html HTTP/1.1
Authorization: Bearer <token>
```

**Response (200 OK):**
```http
HTTP/1.1 200 OK
Content-Type: text/html

<html>
  <head>
    <title>Evidence: Supporting Document</title>
  </head>
  <body>
    <div class="evidence-viewer">
      <h1>SupportingDocument.docx</h1>
      <div class="document-info">
        <p>Page: 12 | Paragraph: 4 | Line: 17</p>
        <p>Matched Text: "Cough tab with 0.5mg of phosphate"</p>
      </div>
      <div class="document-preview">
        <!-- Document viewer with location highlighted -->
      </div>
    </div>
  </body>
</html>
```

**Alternative Response (JSON - for API clients):**
```json
{
  "navigationUrl": "https://viewer.example.com/doc/uuid-doc-ref?page=12&para=4&line=17",
  "documentPreview": {
    "fileName": "SupportingDocument.docx",
    "pageNumber": 12,
    "paragraphNumber": 4,
    "lineNumber": 17,
    "contextBefore": "The medication consisted of...",
    "matchedText": "Cough tab with 0.5mg of phosphate",
    "contextAfter": "...as the active ingredient."
  }
}
```

---

#### **6. Archive Annotation (PATCH /annotations/:id)**

**Request:**
```http
PATCH /api/v1/annotations/uuid-1234 HTTP/1.1
Content-Type: application/json
Authorization: Bearer <token>

{
  "status": "archived"
}
```

**Response (200 OK):**
```http
HTTP/1.1 200 OK

{
  "annotationId": "uuid-1234",
  "status": "archived",
  "archivedAt": "2026-06-15T11:00:00Z"
}
```

---

### 8.2 Error Handling & Status Codes

| Code | Scenario | Recovery |
|------|----------|----------|
| 202 | Async processing started | Poll status endpoint |
| 400 | Invalid request (validation failed) | Fix request payload |
| 401 | Unauthorized | Provide valid token |
| 403 | Forbidden (user lacks permission) | Admin escalation |
| 404 | Resource not found | Verify resource ID |
| 409 | Conflict (annotation already exists) | Use existing annotation |
| 422 | Unprocessable (document parsing failed) | Retry or escalate |
| 429 | Rate limited | Backoff and retry |
| 500 | Internal server error | Log and investigate |
| 503 | Service unavailable | Retry later |

---

### 8.3 Async Processing & Webhooks

**Polling Approach (Recommended for POC):**
```http
GET /api/v1/annotations/uuid-1234/status HTTP/1.1

Response:
{
  "annotationId": "uuid-1234",
  "status": "completed",
  "result": { ... },
  "completedAt": "2026-06-15T10:30:15Z"
}
```

**Webhook Approach (Production):**
```
Client registers webhook:
POST /api/v1/webhooks
{
  "url": "https://client.example.com/webhooks/annotations",
  "events": ["annotation.completed", "annotation.failed"]
}

System POSTs to webhook on completion:
POST https://client.example.com/webhooks/annotations
{
  "event": "annotation.completed",
  "annotationId": "uuid-1234",
  "result": { ... }
}
```

---

## 9. Scalability Considerations

### 9.1 Document Indexing Strategy

**Problem:** Parsing large documents (500+ MB PDFs) synchronously blocks users.

**Solution:** Asynchronous indexing pipeline:

```
Document Upload
      ↓
Document Metadata Persisted (immediate)
      ↓
Async Job Queued (Redis/RabbitMQ)
      ↓
┌─────────────────────────────────────┐
│ Background Worker Pool              │
├─────────────────────────────────────┤
│ 1. Retrieve document from storage   │
│ 2. Parse by format                  │
│ 3. Build full-text index            │
│ 4. Cache parsed structure (Redis)   │
│ 5. Update document.parse_status     │
│ 6. Emit DocumentIndexedEvent        │
└─────────────────────────────────────┘
      ↓
User notified (polling or webhook)
```

**Benefits:**
- Non-blocking document uploads
- Parallel processing of multiple documents
- Resilient to individual job failures
- Scales horizontally (add workers)

### 9.2 Document Caching

**Multi-tier caching strategy:**

```
Tier 1: In-Memory Cache (Process-local)
├─ 100 MB per instance
├─ TTL: 1 hour
├─ LRU eviction
└─ For hot documents

Tier 2: Distributed Cache (Redis)
├─ 10 GB shared across fleet
├─ TTL: 24 hours
├─ Key: hash(documentUrl + parseVersion)
└─ For recently accessed documents

Tier 3: Object Storage (S3/Blob)
├─ Persistent parsed document cache
├─ Store compressed parsed structure
├─ Cache key: document_id + parse_version
└─ For re-access without parsing
```

**Cache Invalidation:**
- Document re-uploaded → invalidate all tiers
- Parse algorithm updated → version bump
- LRU + TTL for automatic cleanup

### 9.3 Event-Driven Architecture

**Event Stream (Kafka/RabbitMQ):**

```
Events:
├── AnnotationCreatedEvent
│   ├─ Used by: audit service, analytics, search indexing
│   └─ Consumers: 3+ services
├── DocumentIndexedEvent
│   ├─ Used by: notification service, UI refresh
│   └─ Consumers: 2+ services
├── LocationResolvedEvent
│   ├─ Used by: audit, analytics, compliance
│   └─ Consumers: 3+ services
└── AnnotationArchivedEvent
    ├─ Used by: audit, cleanup jobs
    └─ Consumers: 2+ services

Event Schema:
{
  "eventId": UUID,
  "eventType": string,
  "aggregateId": UUID,  // annotation ID
  "timestamp": ISO8601,
  "version": number,
  "data": {...},
  "metadata": {
    "userId": UUID,
    "traceId": string,
    "spanId": string
  }
}
```

**Benefits:**
- Decoupled services
- Auditable event stream
- Enables CQRS (separate read/write models)
- Foundation for event sourcing

### 9.4 Background Processing

**Job Queue Architecture:**

```
User Request
    ↓
Create Job: ProcessAnnotationJob
    ↓
Queue Job (Priority: HIGH for user-initiated)
    ↓
Worker Pool (Scaled by queue depth)
    ├─ Worker 1: Processing annotation 1
    ├─ Worker 2: Processing annotation 2
    ├─ Worker 3: Processing annotation 3
    └─ Worker N: Processing annotation N
    ↓
Update Job Status
    ↓
Emit Completion Event
    ↓
User Notification (Polling/Webhook)
```

**Retry Strategy:**
- Exponential backoff: 1s → 4s → 16s → 64s
- Max retries: 3
- Dead-letter queue for permanent failures
- Manual review required for dead-lettered jobs

### 9.5 Query Optimization

**PostgreSQL Tuning:**

```sql
-- Index for common queries
CREATE INDEX idx_annotations_created_by_created_at 
ON annotations(created_by, created_at DESC);

-- Full-text search on documents
CREATE INDEX idx_documents_full_text 
ON documents USING GIN(full_text_search);

-- Composite index for location filtering
CREATE INDEX idx_location_refs_annotation_confidence 
ON location_references(annotation_id, confidence DESC);

-- Partitioning by date (for large audit tables)
CREATE TABLE audit_events_2026_06 PARTITION OF audit_events
FOR VALUES FROM ('2026-06-01') TO ('2026-07-01');
```

**Query Optimization:**
- Use pagination (limit/offset) for list endpoints
- Avoid SELECT * (specify columns)
- Use EXPLAIN ANALYZE for slow queries
- Consider materialized views for complex aggregations

### 9.6 Read Replicas & Sharding

**Architecture:**

```
Write Master (PostgreSQL Primary)
    ├─ Replication lag: ~100ms
    ├─ Synchronous for critical transactions
    └─ Asynchronous for audit logs

Read Replicas (2-3 instances)
    ├─ Handle all SELECT queries
    ├─ Scaled independently
    └─ Eventual consistency acceptable

Sharding (Phase 2+)
    ├─ Shard key: user_id or source_document_id
    ├─ Enables per-tenant data isolation
    └─ Supports growth beyond single DB capacity
```

---

## 10. POC/MVP/Production Scope

### 10.1 Phase 1: POC (8-12 weeks)

**Goal:** Validate core architecture with single-tenant, single-user workflows.

**In Scope:**

✅ **Document Processing:**
- DOCX parsing (via open-source libraries)
- PDF text extraction
- Basic paragraph/page structure

✅ **Location Resolution:**
- Exact match strategy
- Fuzzy match (Levenshtein distance)
- Normalized whitespace matching
- Confidence scoring

✅ **Core APIs:**
- Create Annotation
- Get Annotation
- Resolve Location
- List Annotations

✅ **Persistence:**
- PostgreSQL schema (basic version)
- Document metadata storage
- Annotation storage

✅ **Basic UI:**
- Upload source document
- Highlight text, trigger search
- Display supporting document with location
- View annotation details

**Out of Scope:**

❌ Multi-tenancy
❌ Advanced auth/RBAC
❌ PPTX support (Phase 2)
❌ Performance optimization (indexing, caching)
❌ Webhook integrations
❌ Audit compliance features
❌ Analytics/telemetry
❌ OCR for scanned PDFs
❌ Semantic matching (ML)

### 10.2 Phase 2: MVP (12-16 weeks after POC)

**Goal:** Production-ready with multi-tenant support and enterprise features.

**Additional In Scope:**

✅ PPTX parsing
✅ Multi-tenancy (separate databases per tenant or row-level security)
✅ Role-based access control (RBAC)
✅ Document caching (Redis)
✅ Async job processing (background workers)
✅ Audit event logging
✅ Webhook notifications
✅ Basic analytics (annotations created, search volume)
✅ Document versioning
✅ Comment threading on annotations
✅ Export annotations (CSV, JSON)

### 10.3 Phase 3: Production (Ongoing)

**Additional In Scope:**

✅ Observability (distributed tracing, metrics, logs)
✅ Advanced auth (OAuth2, SAML)
✅ High availability (load balancing, failover)
✅ Disaster recovery (backup/restore procedures)
✅ Performance optimization (query optimization, indexing)
✅ OCR for scanned PDFs
✅ Semantic matching (LLM-based)
✅ Advanced search (Elasticsearch integration)
✅ Data archival policies
✅ Compliance certifications (SOC2, HIPAA if needed)
✅ Advanced API features (webhooks, OAuth)

---

## 11. Technology Recommendations

### 11.1 Frontend

**Technology Stack:**

```
Framework:        React 18+
State Management: React Context API or Zustand (lightweight)
UI Components:    Shadcn/ui or Material-UI
Document Viewer: 
  - DOCX: mammoth.js or docx-viewer
  - PPTX: pptx.js or reveal.js
  - PDF: pdfjs-dist
Styling:         Tailwind CSS
Build Tool:       Vite (faster than Create React App)
HTTP Client:      axios or fetch with custom wrapper
```

**Key Dependencies:**

```json
{
  "dependencies": {
    "react": "^18.3.0",
    "react-dom": "^18.3.0",
    "zustand": "^4.4.0",
    "axios": "^1.6.0",
    "pdfjs-dist": "^4.0.0",
    "mammoth": "^1.6.0"
  }
}
```

### 11.2 Backend

**Technology Stack:**

```
Runtime:         Node.js 20 LTS + TypeScript
Framework:       Express.js (lightweight) or Fastify (high-performance)
Language:        TypeScript (type safety, better IDE support)
Package Manager: npm or pnpm
```

**Alternative: Python Stack** (if Python expertise exists)

```
Framework:       FastAPI or Flask
Language:        Python 3.11+
Package Manager: pip + poetry
Async:           asyncio, uvicorn
```

**Recommendation:** Node.js + TypeScript for:
- Unified language (JS/TS across frontend and backend)
- Rich ecosystem for document processing
- Excellent async/await support
- Better performance for I/O-heavy operations

### 11.3 Document Processing Libraries

**DOCX (Word Documents):**
```typescript
// Library: js-docx or python-docx
import { Document } from 'docx';

// Parse: extract XML from ZIP
const docx = await JSZip.loadAsync(docxBuffer);
const documentXml = await docx.file('word/document.xml').async('text');
const dom = new DOMParser().parseFromString(documentXml);
```

**PPTX (PowerPoint):**
```typescript
// Library: pptx.js or python-pptx
import { readFileSync } from 'fs';
import { Pptx } from 'pptx.js';

const pptx = new Pptx(pptxBuffer);
pptx.slides.forEach((slide, idx) => {
  slide.shapes.forEach((shape) => {
    // Extract text from shapes
  });
});
```

**PDF:**
```typescript
// Library: pdf-parse or pdfjs-dist
import * as pdfjsLib from 'pdfjs-dist';

const doc = await pdfjsLib.getDocument(pdfBuffer).promise;
const page = await doc.getPage(1);
const text = await page.getTextContent();
```

**Open-Source Libraries (No licensing concerns):**
- `docx`: DOCX parsing (MIT)
- `pptx.js`: PPTX parsing (MIT)
- `pdfjs-dist`: PDF.js (Apache 2.0)
- `mammoth`: DOCX to HTML (BSD)

### 11.4 Data Storage

**Primary Database: PostgreSQL**
```
Version:    14+ (LTS)
Hosting:    Self-managed or managed (AWS RDS, Azure Database)
Features:   Full-text search, JSONB, partitioning
Driver:     pg or prisma (TypeScript ORM)
```

**Caching: Redis**
```
Use Case:  Parsed document cache, session storage
Version:   7+
Hosting:   Self-managed or managed (AWS ElastiCache)
Driver:    ioredis or redis
```

**Object Storage: S3 or Azure Blob**
```
Use Case:  Store original documents, parsed cache
Pricing:   Pay-per-GB
Cost:      ~$0.025/GB/month (S3 standard)
```

### 11.5 Message Queue

**For background jobs & events:**

```
Option A: Bull (Redis-backed) - Simple
├─ Good for: Single-machine or small deployments
├─ Library: bull or bullmq
└─ Cost: Included with Redis

Option B: RabbitMQ - Distributed
├─ Good for: Multi-machine, complex workflows
├─ Library: amqplib
└─ Cost: Self-managed overhead

Option C: Kafka - High-throughput
├─ Good for: Event streaming at scale
├─ Library: kafkajs
└─ Cost: Significant operational complexity

Recommendation for POC/MVP: Bull (Redis-backed)
- Simple to set up
- Scales to thousands of jobs/sec
- Sufficient for phase 1-2
```

### 11.6 Observability

**Logging:**
```typescript
// Library: Winston or Pino
import pino from 'pino';
const logger = pino();
logger.info({ userId, action }, 'User created annotation');
```

**Metrics:**
```typescript
// Library: Prometheus client
import promClient from 'prom-client';
const annotationCounter = new promClient.Counter({
  name: 'annotations_created_total',
  help: 'Total annotations created'
});
```

**Distributed Tracing:**
```typescript
// Library: OpenTelemetry
import { NodeTracerProvider } from '@opentelemetry/node';
// Traces requests across services
```

**Recommendation:** Structured logging (JSON) + Prometheus metrics for MVP; add OpenTelemetry in Phase 3.

---

## 12. Sequence Diagrams

### 12.1 Happy Path: User Creates Annotation

```
User                UI                API               Search API        Processing       DB         Storage
 │                  │                  │                   │                Pipeline        │           │
 │ 1. Highlight      │                  │                   │                   │           │           │
 │ text in source ──>│                  │                   │                   │           │           │
 │                   │                  │                   │                   │           │           │
 │ 2. Click "Find    │                  │                   │                   │           │           │
 │ Supporting        │                  │                   │                   │           │           │
 │ Evidence"         │                  │                   │                   │           │           │
 │                   │                  │                   │                   │           │           │
 │                   │ 3. POST           │                   │                   │           │           │
 │                   │ /annotations ────>│                   │                   │           │           │
 │                   │                   │                   │                   │           │           │
 │                   │                   │ 4. Search API Call(query)               │           │           │
 │                   │                   │──────────────────────────────────────>│           │           │
 │                   │                   │                   │                   │           │           │
 │                   │                   │ 5. DocumentUrl    │                   │           │           │
 │                   │                   │<──────────────────────────────────────│           │           │
 │                   │                   │                   │                   │           │           │
 │                   │ 6. 202 Accepted   │                   │                   │           │           │
 │                   │ + status URL      │                   │                   │           │           │
 │                   │<─────────────────│                    │                   │           │           │
 │                   │                   │                   │                   │           │           │
 │                   │ 7. Poll status    │                   │                   │           │           │
 │                   │ endpoint [loop]   │                   │                   │           │           │
 │                   │                   │                   │                   │           │           │
 │                   │                   │                   │ 8. Async Job Started       │           │
 │                   │                   │                   │       (Background Worker)   │           │
 │                   │                   │                   │                   │           │           │
 │                   │                   │                   │ 9. Retrieve Doc           │           │
 │                   │                   │                   │─────────────────────────────────────>│
 │                   │                   │                   │                   │           │ Return
 │                   │                   │                   │                   │           │ Stream
 │                   │                   │                   │                   │<─────────────────
 │                   │                   │                   │                   │           │
 │                   │                   │                   │ 10. Parse Document(DOCX)   │
 │                   │                   │                   │<──────────────────         │
 │                   │                   │                   │                   │           │
 │                   │                   │                   │ 11. Resolve Location      │
 │                   │                   │                   │ ("Cough tab...")          │
 │                   │                   │                   │                   │           │
 │                   │                   │                   │ 12. Match found at page 12, para 4
 │                   │                   │                   │                   │           │
 │                   │                   │                   │ 13. Create Annotation     │           │
 │                   │                   │                   │─────────────────>│           │
 │                   │                   │                   │                   │ INSERT   │
 │                   │                   │                   │                   │ ◄────────┤
 │                   │                   │                   │                   │           │
 │                   │ 14. Emit          │                   │                   │           │
 │                   │ AnnotationCreated │                   │                   │           │
 │                   │ Event + Update    │                   │                   │           │
 │                   │ Status            │                   │                   │           │
 │                   │                   │                   │                   │           │
 │                   │ 15. Status: Ready │                   │                   │           │
 │                   │<─────────────────│                    │                   │           │
 │                   │                   │                   │                   │           │
 │ 16. Display       │                   │                   │                   │           │
 │ Annotation with   │                   │                   │                   │           │
 │ Supporting Ref    │                   │                   │                   │           │
 │<─────────────────│                    │                   │                   │           │
 │                   │                   │                   │                   │           │
```

### 12.2 Error Handling: Document Not Found

```
User                UI                API               Search API        DB
 │                  │                  │                   │                │
 │ 1. Search for    │                  │                   │                │
 │ evidence         │                  │                   │                │
 │                  │ 2. POST           │                   │                │
 │                  │ /annotations ────>│                   │                │
 │                  │                   │                   │                │
 │                  │                   │ 3. Query Search API              │
 │                  │                   │──────────────────────────────────>│
 │                  │                   │                   │                │
 │                  │                   │ 4. No document URL found          │
 │                  │                   │<──────────────────────────────────│
 │                  │                   │                   │                │
 │                  │ 5. 404 Error      │                   │                │
 │                  │ "No evidence found"│                   │                │
 │                  │<─────────────────│                    │                │
 │                  │                   │                   │                │
 │ 6. Display error │                   │                   │                │
 │ message          │                   │                   │                │
 │<─────────────────│                   │                   │                │
 │                  │                   │                   │                │
```

### 12.3 Navigation: User Views Evidence

```
User                UI                API               Storage        File System
 │                  │                  │                   │                │
 │ 1. Click "View   │                  │                   │                │
 │ Evidence"        │                  │                   │                │
 │                  │                  │                   │                │
 │                  │ 2. GET            │                   │                │
 │                  │ /annotations/:id/navigate              │                │
 │                  │────────────────>│                   │                │
 │                  │                  │                   │                │
 │                  │                  │ 3. Retrieve       │                │
 │                  │                  │ document metadata │                │
 │                  │                  │ + location ref    │                │
 │                  │                  │                   │                │
 │                  │                  │ 4. Generate       │                │
 │                  │                  │ navigation URL    │                │
 │                  │                  │ (page, para, line)│                │
 │                  │                  │                   │                │
 │                  │ 5. HTML Response  │                   │                │
 │                  │ with embedded doc │                   │                │
 │                  │<────────────────│                   │                │
 │                  │                  │                   │                │
 │ 6. Display doc   │                  │                   │                │
 │ with location    │                  │                   │                │
 │ highlighted      │                  │                   │                │
 │ (page 12, para 4)│                  │                   │                │
 │<──────────────────│                  │                   │                │
 │                  │                  │                   │                │
```

---

## 13. Risks and Mitigations

### 13.1 Architectural Risks

| Risk | Severity | Mitigation |
|------|----------|-----------|
| **Text matching accuracy varies by document format** | HIGH | Implement confidence scoring; allow user review of alternatives; build test corpus for each format |
| **Large documents (500+ MB) cause timeout/memory issues** | HIGH | Streaming document parsing; chunked processing; document size limits with clear messaging |
| **Duplicate matches in document cause ambiguity** | MEDIUM | Return ranked matches; allow user selection; add contextual scoring |
| **Document format variations (corrupted DOCX, atypical PDF encoding)** | MEDIUM | Format validation on upload; graceful error handling; fallback strategies |
| **Search API unavailability blocks user workflow** | MEDIUM | Implement retry logic with exponential backoff; cache recent searches; provide offline mode for previously fetched documents |
| **OCR errors in scanned PDFs reduce match accuracy** | MEDIUM | Phase 2+; start with native PDFs only; document OCR limitations clearly |

### 13.2 Data & Privacy Risks

| Risk | Severity | Mitigation |
|------|----------|-----------|
| **Sensitive data in documents** | HIGH | Implement audit logging; enable data masking in logs; require user consent for processing; support document encryption at rest |
| **Unauthorized access to annotations** | HIGH | Implement RBAC; enforce row-level security; API authentication (OAuth2); audit access logs |
| **Data loss during processing failure** | MEDIUM | Implement transaction boundaries; store intermediate results; implement recovery procedures |
| **User annotation data exposure** | MEDIUM | Encrypt sensitive fields; implement field-level access controls; separate user data from system data |

### 13.3 Performance & Scalability Risks

| Risk | Severity | Mitigation |
|------|----------|-----------|
| **Location resolution engine becomes CPU bottleneck** | MEDIUM | Implement caching for parsed documents; optimize fuzzy matching algorithms; horizontal scaling |
| **Database query performance degrades with data growth** | MEDIUM | Implement proper indexing strategy; use query optimization; consider read replicas; partition audit logs |
| **Memory leak in document parsing pipeline** | MEDIUM | Implement stream-based parsing; memory profiling; process recycling; set memory limits per worker |
| **Concurrent user load causes request queue buildup** | MEDIUM | Implement rate limiting; auto-scaling of background workers; priority queue for user-initiated jobs |

### 13.4 Integration & Dependency Risks

| Risk | Severity | Mitigation |
|------|----------|-----------|
| **Search API contract changes** | MEDIUM | Version API responses; maintain adapter layer; monitor for breaking changes; communicate with API team |
| **Third-party library vulnerabilities** | MEDIUM | Regular dependency scanning (npm audit); automated updates; maintain security advisories |
| **Storage service outage** | MEDIUM | Implement retry logic; multi-region storage for phase 2+; document restore procedures |
| **Document parsing library bugs** | LOW | Maintain error handling; implement fallback parsing strategies; contribute fixes upstream |

### 13.5 Operational Risks

| Risk | Severity | Mitigation |
|------|----------|-----------|
| **Background job failure causes cascading errors** | MEDIUM | Implement dead-letter queue; monitoring/alerting; manual recovery procedures; circuit breaker pattern |
| **Database backup incomplete or corrupted** | HIGH | Test recovery procedures regularly; implement point-in-time recovery; document RPO/RTO |
| **Missing or unclear observability** | MEDIUM | Implement structured logging from day one; set up metrics collection; create dashboards; establish alerting thresholds |
| **Insufficient capacity for projected load** | MEDIUM | Capacity planning based on user growth; load testing; auto-scaling policies |

### 13.6 Security Risks

| Risk | Severity | Mitigation |
|------|----------|-----------|
| **API endpoint enumeration reveals sensitive data** | MEDIUM | Implement rate limiting; request validation; API versioning; monitor for abuse |
| **Insufficient input validation** | MEDIUM | Validate all inputs (type, size, format); sanitize before processing; implement allowlists where possible |
| **Unencrypted data transmission** | HIGH | Enforce TLS 1.2+; use HTTPS for all endpoints; validate certificates |
| **Audit trail tampering** | HIGH | Implement immutable audit logs; cryptographic hashing; access controls; regular audits |

---

## 14. Implementation Approach

### 14.1 Proof of Concept Timeline (8-12 weeks)

**Week 1-2: Architecture & Setup**
- Finalize tech stack decisions
- Set up development environment
- Create GitHub repositories
- Bootstrap Express/Fastify backend
- Bootstrap React frontend
- Set up PostgreSQL (local + RDS)

**Week 3-4: Document Parsing Foundation**
- Implement DOCX parser
- Implement PDF text extraction
- Build ParsedDocument model
- Create unit tests

**Week 5-6: Location Resolution Engine**
- Implement exact match strategy
- Implement fuzzy match strategy
- Build confidence scoring
- Implement match ranking

**Week 7-8: Core APIs & Persistence**
- Implement Create Annotation endpoint
- Implement Resolve Location endpoint
- Build annotation repository
- Set up audit logging

**Week 9-10: UI & Integration**
- Build document upload UI
- Build text highlighting UI
- Build annotation display UI
- Integrate with APIs
- Connect to Search API

**Week 11-12: Testing & Documentation**
- End-to-end testing
- Performance testing
- Create architecture documentation
- Create API documentation
- Create user documentation

### 14.2 Code Structure (Recommended)

```
project/
├── backend/
│   ├── src/
│   │   ├── api/
│   │   │   ├── routes/
│   │   │   │   ├── annotations.ts
│   │   │   │   └── documents.ts
│   │   │   ├── middleware/
│   │   │   │   ├── auth.ts
│   │   │   │   └── errorHandler.ts
│   │   │   └── dto/  // Request/response models
│   │   │
│   │   ├── domain/
│   │   │   ├── entities/
│   │   │   │   ├── Annotation.ts
│   │   │   │   ├── Document.ts
│   │   │   │   └── LocationReference.ts
│   │   │   ├── valueObjects/
│   │   │   │   ├── DocumentLocation.ts
│   │   │   │   └── MatchResult.ts
│   │   │   ├── services/
│   │   │   │   ├── LocationResolutionService.ts
│   │   │   │   ├── AnnotationService.ts
│   │   │   │   └── SearchCoordinationService.ts
│   │   │   └── repositories/
│   │   │       ├── AnnotationRepository.ts
│   │   │       └── DocumentRepository.ts
│   │   │
│   │   ├── infrastructure/
│   │   │   ├── parsing/
│   │   │   │   ├── DocumentParser.ts
│   │   │   │   ├── DocxParsingStrategy.ts
│   │   │   │   ├── PdfParsingStrategy.ts
│   │   │   │   └── PptxParsingStrategy.ts
│   │   │   ├── retrieval/
│   │   │   │   ├── DocumentRetrieval.ts
│   │   │   │   └── HttpDocumentRetrieval.ts
│   │   │   ├── matching/
│   │   │   │   ├── TextMatchingStrategy.ts
│   │   │   │   ├── ExactMatchStrategy.ts
│   │   │   │   ├── FuzzyMatchStrategy.ts
│   │   │   │   └── LocationResolutionEngine.ts
│   │   │   ├── storage/
│   │   │   │   ├── Database.ts
│   │   │   │   ├── PostgresConnection.ts
│   │   │   │   └── RedisCache.ts
│   │   │   ├── queue/
│   │   │   │   ├── JobQueue.ts
│   │   │   │   └── ProcessAnnotationJob.ts
│   │   │   └── events/
│   │   │       ├── EventBus.ts
│   │   │       └── DomainEventHandlers.ts
│   │   │
│   │   ├── application/
│   │   │   └── usecases/
│   │   │       ├── CreateAnnotationUseCase.ts
│   │   │       ├── ResolveLocationUseCase.ts
│   │   │       └── GetAnnotationUseCase.ts
│   │   │
│   │   ├── config/
│   │   │   ├── database.ts
│   │   │   ├── queue.ts
│   │   │   └── env.ts
│   │   │
│   │   └── index.ts  // Application entry point
│   │
│   ├── tests/
│   │   ├── unit/
│   │   ├── integration/
│   │   └── e2e/
│   │
│   ├── migrations/  // Database migrations
│   ├── docker/
│   ├── .env.example
│   ├── package.json
│   ├── tsconfig.json
│   └── README.md
│
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   │   ├── DocumentViewer/
│   │   │   ├── AnnotationUI/
│   │   │   ├── EvidenceNavigator/
│   │   │   └── SearchForm/
│   │   ├── pages/
│   │   ├── services/  // API clients
│   │   │   └── api.ts
│   │   ├── hooks/  // Custom React hooks
│   │   ├── store/  // State management (Zustand)
│   │   ├── types/  // TypeScript interfaces
│   │   └── App.tsx
│   │
│   ├── tests/
│   ├── public/
│   ├── .env.example
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts
│   └── README.md
│
├── docs/
│   ├── ARCHITECTURE.md  // This document
│   ├── API.md
│   ├── DEVELOPER_GUIDE.md
│   └── DEPLOYMENT.md
│
└── README.md
```

---

## 15. Key Decision Points for Team Discussion

1. **Sync vs. Async Processing:** Should location resolution block the user (faster POC) or process asynchronously (more scalable)?
   - **POC Recommendation:** Async with polling
   
2. **Multi-tenancy:** Should POC support multiple organizations/tenants, or single-tenant?
   - **POC Recommendation:** Single-tenant initially; design for multi-tenant in MVP
   
3. **PPTX Support in Phase 1:** Include PPTX parsing in POC or defer to Phase 2?
   - **POC Recommendation:** Defer to Phase 2; focus on DOCX + PDF
   
4. **Exact vs. Fuzzy Matching Default:** What threshold triggers fuzzy matching?
   - **Recommendation:** 90%+ similarity for fuzzy; < 90% requires contextual matching
   
5. **API Authentication:** OAuth2, API Keys, or Bearer tokens for POC?
   - **POC Recommendation:** Bearer token (simple); OAuth2 in Phase 2+
   
6. **Storage Backend:** Self-managed S3, Azure Blob, or local filesystem for POC?
   - **POC Recommendation:** Local filesystem; migrate to S3 in MVP

---

## 16. Success Metrics & KPIs

**Phase 1 (POC):**
- Core workflow completes end-to-end
- ≥95% exact match accuracy on test corpus
- ≥85% fuzzy match accuracy
- Location resolution latency: <500ms for documents <50MB
- API response time: <1s for happy path (with async)

**Phase 2 (MVP):**
- Support 100 concurrent users
- Process 10,000 annotations/day
- 99.5% uptime
- Location resolution latency: <200ms (cached)
- User satisfaction: ≥4.0/5.0

**Phase 3 (Production):**
- Support 10,000 concurrent users
- Process 1M annotations/day
- 99.95% uptime
- Location resolution latency: <100ms (cached)
- User satisfaction: ≥4.5/5.0
- Compliance: SOC2 Type II, HIPAA (if applicable)

---

## 17. Conclusion

This architecture provides a **scalable, maintainable, enterprise-grade foundation** for document annotation and evidence search. Key strengths:

✅ **Domain-Driven Design:** Clear separation of concerns; flexible design patterns  
✅ **Extensible Document Support:** Strategy pattern enables new formats  
✅ **Sophisticated Location Resolution:** Multi-strategy approach with confidence scoring  
✅ **Enterprise Observability:** Audit logging, event sourcing, compliance-ready  
✅ **Scalability Path:** Clear progression from single-machine to multi-region  
✅ **Technology Agnostic:** Can implement with Node.js or Python backend  

**Recommended Next Steps:**
1. Review architecture with senior architects & engineering managers
2. Finalize technology stack decisions
3. Begin POC development (Week 1-2: setup, Week 3-4: core parsing, Week 5-8: resolution engine)
4. Establish success metrics and monitoring strategy
5. Create detailed API specification document
6. Begin database schema design and migrations

---

**Document Prepared For:** Senior Architecture Review  
**Version:** 1.0  
**Last Updated:** June 2026
