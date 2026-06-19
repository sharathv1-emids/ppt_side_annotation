# Document Annotation & Evidence Search POC

A production-quality Proof of Concept demonstrating document annotation, text highlighting, evidence search, and location resolution across multiple document formats (DOCX, PPTX, PDF).

## Architecture Overview

This is a full-stack implementation of the architectural design documented in [ARCHITECTURE.md](./ARCHITECTURE.md).

### Key Components

**Backend (Node.js + TypeScript):**
- **Domain Layer:** Entities (Annotation, Document, SupportingReference) and Services
- **Location Resolution Engine:** Multi-strategy text matching with confidence scoring
  - Exact match strategy
  - Case-insensitive match
  - Normalized whitespace match
  - Fuzzy match (Levenshtein distance)
  - Contextual match
- **Document Parsing Pipeline:** Format-specific parsers (DOCX, PPTX, PDF)
- **REST API:** CRUD endpoints for annotations and documents

**Frontend (React + TypeScript + Tailwind):**
- Document viewer with text selection
- Search panel for evidence discovery
- Annotation creation and management
- Zustand for state management

## Quick Start

### Prerequisites

- Node.js 20 LTS
- npm or pnpm

### 1. Backend Setup

```bash
cd backend

# Install dependencies
npm install

# Start development server
npm run dev
```

Backend will be available at `http://localhost:3000`

### 2. Frontend Setup

In a new terminal:

```bash
cd frontend

# Install dependencies
npm install

# Start development server
npm run dev
```

Frontend will be available at `http://localhost:5173`

### 3. Test the Application

1. **Open** `http://localhost:5173` in your browser
2. **Upload** a document (DOCX, PPTX, or PDF)
3. **Highlight** text in the document
4. **Click** "Find Evidence" and enter a supporting document URL
5. **View** the annotation with matched location and confidence score

## API Documentation

### Endpoints

```
POST   /api/v1/documents                 # Upload document
POST   /api/v1/annotations               # Create annotation with location resolution
GET    /api/v1/annotations               # List annotations
GET    /api/v1/annotations/:id           # Get annotation details
PATCH  /api/v1/annotations/:id           # Update annotation
DELETE /api/v1/annotations/:id           # Delete annotation
```

### Example: Create Annotation

```bash
curl -X POST http://localhost:3000/api/v1/annotations \
  -H "Content-Type: application/json" \
  -H "X-User-Id: user-demo" \
  -d '{
    "sourceDocumentId": "uuid-123",
    "highlightedText": "Cough tab with 0.5mg of phosphate",
    "highlightStartOffset": 0,
    "highlightEndOffset": 35,
    "searchQuery": "Cough tab with 0.5mg of phosphate",
    "supportingDocumentUrl": "https://storage.../supporting.pdf",
    "userComment": "Found supporting evidence",
    "tags": ["verified", "high-confidence"]
  }'
```

## Project Structure

```
backend/
├── src/
│   ├── api/                          # Express app & routes
│   ├── domain/
│   │   ├── entities/                 # Annotation, Document, LocationReference
│   │   ├── services/                 # Domain logic
│   │   ├── repositories/             # Data access (in-memory for POC)
│   │   └── valueObjects/
│   ├── infrastructure/
│   │   ├── parsing/                  # DOCX, PPTX, PDF parsing
│   │   ├── matching/                 # Location resolution engine
│   │   └── storage/                  # Database layer
│   └── index.ts                      # Entry point
└── package.json

frontend/
├── src/
│   ├── components/
│   │   ├── DocumentUploader.tsx
│   │   ├── DocumentViewer.tsx
│   │   ├── SearchPanel.tsx
│   │   ├── AnnotationList.tsx
│   │   ├── Navbar.tsx
│   │   └── UI.tsx
│   ├── services/                     # API client
│   ├── store/                        # Zustand state
│   ├── types/                        # TypeScript types
│   ├── App.tsx
│   └── main.tsx
└── package.json
```

## Core Features Implemented

### ✅ Phase 1 (POC)

- [x] **Document Parsing**
  - DOCX: ZIP extraction + XML parsing
  - PDF: Text extraction with page/paragraph structure
  - PPTX: Slide/shape extraction with text hierarchies

- [x] **Location Resolution Engine**
  - Exact text matching
  - Case-insensitive matching
  - Fuzzy matching (Levenshtein distance ≥85%)
  - Contextual matching
  - Confidence scoring (0-100%)

- [x] **Annotation Model**
  - Source document reference
  - Supporting document location
  - Confidence-based matching
  - User comments and tags
  - Status tracking (active/archived)

- [x] **REST APIs**
  - Document upload
  - Annotation CRUD
  - Error handling
  - Request validation

- [x] **Frontend UI**
  - Document upload with drag-and-drop
  - Text selection and highlighting
  - Evidence search panel
  - Annotation list with management
  - Real-time state management

### Future Enhancements (Phase 2+)

- [ ] PostgreSQL persistence
- [ ] Multi-tenancy support
- [ ] Advanced auth (OAuth2, SAML)
- [ ] Elasticsearch integration
- [ ] Webhook notifications
- [ ] Semantic matching (LLM)
- [ ] OCR for scanned PDFs
- [ ] Distributed tracing (OpenTelemetry)
- [ ] High availability setup

## How the Location Resolution Engine Works

When you highlight "Cough tab with 0.5mg of phosphate" and search:

1. **Strategy 1 (Exact Match):** Look for identical text → confidence: 100%
2. **Strategy 2 (Case-Insensitive):** Lowercase comparison → confidence: 95%
3. **Strategy 3 (Normalized Whitespace):** Collapse spaces → confidence: 93%
4. **Strategy 4 (Fuzzy Match):** Levenshtein distance ≥85% → confidence: 70-90%
5. **Strategy 5 (Contextual):** Keyword matching → confidence: 60-80%

Returns the best match along with alternatives and confidence scores.

## Development Notes

### In-Memory Storage (POC)
- Uses in-memory repositories
- Data persists during session only
- Perfect for testing and POC

### Document Buffer Cache
- Parsed documents cached in memory
- Speeds up location resolution
- Reduced parsing overhead

### Error Handling
- Comprehensive validation
- Type-safe error responses
- User-friendly error messages

## Testing Workflow

1. Upload a DOCX/PDF with sample text
2. Highlight text like "Cough tab with 0.5mg of phosphate"
3. Click "Find Evidence"
4. Observe:
   - Matched location (page, paragraph, line)
   - Confidence score
   - Match type (exact/fuzzy/contextual)

## Troubleshooting

### Backend won't start
```bash
# Clear node_modules and reinstall
rm -rf backend/node_modules backend/package-lock.json
cd backend && npm install
npm run dev
```

### Frontend can't connect to backend
- Ensure backend is running on `http://localhost:3000`
- Check CORS settings in `backend/src/api/app.ts`
- Frontend proxy configured in `frontend/vite.config.ts`

### Document upload fails
- Ensure file is valid DOCX, PPTX, or PDF
- Check file size (POC supports up to 50MB)
- Verify MIME types are correct

## Building for Production

### Backend
```bash
cd backend
npm run build
npm start
```

### Frontend
```bash
cd frontend
npm run build
```

Generated files in `frontend/dist/` ready for deployment.

## Architecture Highlights

### Domain-Driven Design
- Clear separation between domain, infrastructure, and application layers
- Type-safe entities and value objects
- Service-based business logic

### Design Patterns Used
- **Strategy Pattern** → Multiple text matching algorithms
- **Factory Pattern** → Document parser selection
- **Template Method** → Document processing pipeline
- **Adapter Pattern** → Search API integration
- **Chain of Responsibility** → Location resolution fallback

### Scalability Ready
- Async document parsing (via job queue in Phase 2)
- Event-driven architecture foundation
- CQRS separation potential
- Horizontal scaling design

## Files Modified/Created

```
d:\POC_apps\AMA_annotation_POC\
├── ARCHITECTURE.md                    # Design document (17 sections)
├── backend/
│   ├── src/
│   │   ├── api/
│   │   ├── domain/
│   │   ├── infrastructure/
│   │   ├── application/
│   │   └── index.ts
│   ├── package.json
│   ├── tsconfig.json
│   └── .env.example
└── frontend/
    ├── src/
    │   ├── components/
    │   ├── services/
    │   ├── store/
    │   ├── types/
    │   ├── App.tsx
    │   ├── main.tsx
    │   └── index.css
    ├── index.html
    ├── package.json
    ├── vite.config.ts
    ├── tailwind.config.js
    └── postcss.config.js
```

## Support

For issues or questions:
1. Check the ARCHITECTURE.md for design details
2. Review API response schemas in DTOs
3. Examine component implementations in src/components/

## License

MIT

## Next Steps

1. **Complete Phase 1:**
   - [ ] Full end-to-end testing with real DOCX/PDF files
   - [ ] Unit tests for text matching algorithms
   - [ ] Integration tests for API endpoints

2. **Plan Phase 2:**
   - [ ] PostgreSQL schema and migrations
   - [ ] Background job processing (Bull/Kafka)
   - [ ] Multi-tenancy implementation
   - [ ] Advanced authentication

3. **Phase 3:**
   - [ ] Observability (Prometheus, OpenTelemetry)
   - [ ] Semantic matching (LLM integration)
   - [ ] High availability setup
   - [ ] Performance optimization

---

**Created:** June 2026  
**Architecture Version:** 1.0  
**POC Status:** Ready for End-to-End Testing
