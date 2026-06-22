import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import { v4 as uuid } from 'uuid';
import fs from 'fs';
import path from 'path';
import {
  AnnotationService,
  DocumentService,
  LocationResolutionService
} from '../../domain/services';
import {
  InMemoryAnnotationRepository,
  InMemoryDocumentRepository
} from '../../domain/repositories';
import {
  CreateAnnotationRequest,
  CreateAnnotationResponse,
  GetAnnotationResponse,
  ListAnnotationsResponse,
  ResolveLocationRequest,
  ResolveLocationResponse,
  PPTXStructureResponse,
  UploadDocumentResponse,
  UpdateAnnotationRequest
} from '../dto';
import { Document } from '../../domain/entities';
import axios from 'axios';
import { PPTAmaAnnotationGenerator } from '../../infrastructure/parsing/PPTAmaAnnotationGenerator';
import { PptxConversionEngine } from '../../infrastructure/rendering/PptxConversionEngine';

// Setup multer for file uploads
const upload = multer({ storage: multer.memoryStorage() });

// Create services (singleton for POC)
const annotationRepository = new InMemoryAnnotationRepository();
const documentRepository = new InMemoryDocumentRepository();
const locationResolutionService = new LocationResolutionService(documentRepository);
const annotationService = new AnnotationService(
  annotationRepository,
  documentRepository,
  locationResolutionService
);
const documentService = new DocumentService(documentRepository);
const pptAmaAnnotationGenerator = new PPTAmaAnnotationGenerator();

// Store uploaded files in memory (POC)
const documentBufferCache: Map<string, Buffer> = new Map();

type StoredKnowledgeFile = {
  fileId: string;
  originalName: string;
  storedName: string;
  mimeType: string;
  size: number;
  url: string;
  uploadedAt: string;
};

type SupportedDocumentContentType = 'docx' | 'pptx' | 'pdf';

const knowledgeFileRegistry: StoredKnowledgeFile[] = [];
const uploadsDir = path.resolve(__dirname, '../../../../uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}
const pptxConversionEngine = new PptxConversionEngine(uploadsDir);

const getDocumentContentType = (
  mimeType: string | undefined,
  fileNameOrUrl: string
): SupportedDocumentContentType => {
  const normalizedMimeType = (mimeType || '').toLowerCase();
  const normalizedName = fileNameOrUrl.toLowerCase();

  if (normalizedMimeType.includes('pdf') || normalizedName.endsWith('.pdf')) {
    return 'pdf';
  }

  if (normalizedMimeType.includes('presentationml') || normalizedName.endsWith('.pptx')) {
    return 'pptx';
  }

  return 'docx';
};

const findStoredKnowledgeFile = (documentUrl: string): StoredKnowledgeFile | undefined => {
  return knowledgeFileRegistry.find((file) => {
    return file.url === documentUrl || documentUrl.endsWith(`/uploads/${file.storedName}`);
  });
};

// Create router
const router = Router();

// Middleware for error handling
const asyncHandler = (fn: Function) => (req: Request, res: Response, next: NextFunction) => {
  return Promise.resolve(fn(req, res, next)).catch(next);
};

/**
 * POST /annotations
 * Create a new annotation
 */
router.post(
  '/annotations',
  asyncHandler(async (req: Request, res: Response) => {
    const body: CreateAnnotationRequest = req.body;
    const userId = req.headers['x-user-id'] as string || 'user-anonymous';

    // Validation
    if (
      !body.sourceDocumentId ||
      !body.highlightedText ||
      !body.searchQuery ||
      !body.supportingDocumentUrl
    ) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Missing required fields'
        }
      });
    }

    // For POC: retrieve document buffer from cache
    // In production: fetch from storage service
    const supportingDocId = uuid();
    const storedKnowledgeFile = findStoredKnowledgeFile(body.supportingDocumentUrl);
    let documentBuffer = documentBufferCache.get(body.supportingDocumentUrl);

    if (!documentBuffer) {
      // Try to fetch from URL (mock for POC)
      try {
        const response = await axios.get(body.supportingDocumentUrl, {
          responseType: 'arraybuffer',
          timeout: 5000
        });
        documentBuffer = Buffer.from(response.data);
        documentBufferCache.set(body.supportingDocumentUrl, documentBuffer);
      } catch (error) {
        return res.status(422).json({
          error: {
            code: 'DOCUMENT_RETRIEVAL_FAILED',
            message: `Failed to retrieve document from URL: ${body.supportingDocumentUrl}`
          }
        });
      }
    }

    if (documentBuffer.length === 0) {
      return res.status(422).json({
        error: {
          code: 'DOCUMENT_RETRIEVAL_FAILED',
          message: `Retrieved document is empty: ${body.supportingDocumentUrl}`
        }
      });
    }

    try {
      // Create document if not exists
      let supportingDoc = await documentRepository.findById(supportingDocId);
      if (!supportingDoc) {
        supportingDoc = new Document(
          storedKnowledgeFile?.originalName || 'Supporting Document',
          getDocumentContentType(storedKnowledgeFile?.mimeType, body.supportingDocumentUrl),
          storedKnowledgeFile?.size || documentBuffer.length,
          body.supportingDocumentUrl,
          userId,
          supportingDocId
        );
        await documentRepository.save(supportingDoc);
      }

      // Create annotation
      const annotation = await annotationService.createAnnotation({
        sourceDocumentId: body.sourceDocumentId,
        sourceDocumentTitle: 'Source Document',
        highlightedText: body.highlightedText,
        highlightStartOffset: body.highlightStartOffset || 0,
        highlightEndOffset: body.highlightEndOffset || body.highlightedText.length,
        searchQuery: body.searchQuery,
        supportingDocumentId: supportingDocId,
        supportingDocumentUrl: body.supportingDocumentUrl,
        supportingDocumentBuffer: documentBuffer,
        createdBy: userId,
        userComment: body.userComment,
        tags: body.tags
      });

      const response: CreateAnnotationResponse = {
        annotationId: annotation.annotationId,
        sourceDocumentId: annotation.sourceDocumentId,
        sourceDocumentTitle: annotation.sourceDocumentTitle,
        highlightedText: annotation.highlightedText,
        supportingDocumentUrl: annotation.supportingReference.documentUrl,
        locationReference: {
          referenceId: annotation.supportingReference.locationMetadata.referenceId,
          matchedText: annotation.supportingReference.locationMetadata.matchedText,
          confidence: annotation.supportingReference.locationMetadata.confidence,
          matchType: annotation.supportingReference.locationMetadata.matchType,
          pageNumber: annotation.supportingReference.locationMetadata.pageNumber,
          paragraphNumber: annotation.supportingReference.locationMetadata.paragraphNumber,
          lineNumber: annotation.supportingReference.locationMetadata.lineNumber,
          extractedAt: annotation.supportingReference.locationMetadata.extractedAt.toISOString(),
          extractionMethod: annotation.supportingReference.locationMetadata.extractionMethod
        },
        createdAt: annotation.createdAt.toISOString(),
        status: annotation.status
      };

      return res.status(201).json(response);
    } catch (error) {
      const errorMsg = (error as Error).message;

      if (errorMsg.includes('Could not locate text')) {
        return res.status(404).json({
          error: {
            code: 'NO_MATCH_FOUND',
            message: errorMsg
          }
        });
      }

      return res.status(422).json({
        error: {
          code: 'ANNOTATION_CREATION_FAILED',
          message: errorMsg
        }
      });
    }
  })
);

/**
 * GET /annotations/:id
 * Get annotation by ID
 */
router.get(
  '/annotations/:id',
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const annotation = await annotationService.getAnnotation(id);

    if (!annotation) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Annotation not found'
        }
      });
    }

    const response: GetAnnotationResponse = {
      annotationId: annotation.annotationId,
      sourceDocumentId: annotation.sourceDocumentId,
      sourceDocumentTitle: annotation.sourceDocumentTitle,
      highlightedText: annotation.highlightedText,
      highlightStartOffset: annotation.highlightStartOffset,
      highlightEndOffset: annotation.highlightEndOffset,
      searchQueryUsed: annotation.searchQueryUsed,
      supportingDocumentUrl: annotation.supportingReference.documentUrl,
      locationReference: {
        referenceId: annotation.supportingReference.locationMetadata.referenceId,
        matchedText: annotation.supportingReference.locationMetadata.matchedText,
        confidence: annotation.supportingReference.locationMetadata.confidence,
        matchType: annotation.supportingReference.locationMetadata.matchType,
        pageNumber: annotation.supportingReference.locationMetadata.pageNumber,
        paragraphNumber: annotation.supportingReference.locationMetadata.paragraphNumber,
        lineNumber: annotation.supportingReference.locationMetadata.lineNumber,
        slideNumber: annotation.supportingReference.locationMetadata.slideNumber,
        shapeNumber: annotation.supportingReference.locationMetadata.shapeNumber,
        textRunNumber: annotation.supportingReference.locationMetadata.textRunNumber,
        extractedAt: annotation.supportingReference.locationMetadata.extractedAt.toISOString(),
        extractionMethod: annotation.supportingReference.locationMetadata.extractionMethod
      },
      userComment: annotation.userComment,
      tags: annotation.tags,
      createdBy: annotation.createdBy,
      createdAt: annotation.createdAt.toISOString(),
      updatedAt: annotation.updatedAt.toISOString(),
      status: annotation.status
    };

    return res.json(response);
  })
);

/**
 * GET /annotations
 * List all annotations (with optional filtering)
 */
router.get(
  '/annotations',
  asyncHandler(async (req: Request, res: Response) => {
    const { sourceDocumentId, limit = 20, offset = 0 } = req.query;

    const annotations = await annotationService.listAnnotations(
      sourceDocumentId as string
    );

    const paginated = annotations.slice(Number(offset), Number(offset) + Number(limit));

    const response: ListAnnotationsResponse = {
      annotations: paginated.map(a => ({
        annotationId: a.annotationId,
        sourceDocumentId: a.sourceDocumentId,
        sourceDocumentTitle: a.sourceDocumentTitle,
        highlightedText: a.highlightedText,
        highlightStartOffset: a.highlightStartOffset,
        highlightEndOffset: a.highlightEndOffset,
        searchQueryUsed: a.searchQueryUsed,
        supportingDocumentUrl: a.supportingReference.documentUrl,
        locationReference: {
          referenceId: a.supportingReference.locationMetadata.referenceId,
          matchedText: a.supportingReference.locationMetadata.matchedText,
          confidence: a.supportingReference.locationMetadata.confidence,
          matchType: a.supportingReference.locationMetadata.matchType,
          pageNumber: a.supportingReference.locationMetadata.pageNumber,
          paragraphNumber: a.supportingReference.locationMetadata.paragraphNumber,
          lineNumber: a.supportingReference.locationMetadata.lineNumber,
          extractedAt: a.supportingReference.locationMetadata.extractedAt.toISOString(),
          extractionMethod: a.supportingReference.locationMetadata.extractionMethod
        },
        userComment: a.userComment,
        tags: a.tags,
        createdBy: a.createdBy,
        createdAt: a.createdAt.toISOString(),
        updatedAt: a.updatedAt.toISOString(),
        status: a.status
      })),
      pagination: {
        total: annotations.length,
        limit: Number(limit),
        offset: Number(offset)
      }
    };

    return res.json(response);
  })
);

/**
 * PATCH /annotations/:id
 * Update annotation
 */
router.patch(
  '/annotations/:id',
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const body: UpdateAnnotationRequest = req.body;

    const updated = await annotationService.updateAnnotation(id, body);

    if (!updated) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Annotation not found'
        }
      });
    }

    const response: GetAnnotationResponse = {
      annotationId: updated.annotationId,
      sourceDocumentId: updated.sourceDocumentId,
      sourceDocumentTitle: updated.sourceDocumentTitle,
      highlightedText: updated.highlightedText,
      highlightStartOffset: updated.highlightStartOffset,
      highlightEndOffset: updated.highlightEndOffset,
      searchQueryUsed: updated.searchQueryUsed,
      supportingDocumentUrl: updated.supportingReference.documentUrl,
      locationReference: {
        referenceId: updated.supportingReference.locationMetadata.referenceId,
        matchedText: updated.supportingReference.locationMetadata.matchedText,
        confidence: updated.supportingReference.locationMetadata.confidence,
        matchType: updated.supportingReference.locationMetadata.matchType,
        pageNumber: updated.supportingReference.locationMetadata.pageNumber,
        paragraphNumber: updated.supportingReference.locationMetadata.paragraphNumber,
        lineNumber: updated.supportingReference.locationMetadata.lineNumber,
        extractedAt: updated.supportingReference.locationMetadata.extractedAt.toISOString(),
        extractionMethod: updated.supportingReference.locationMetadata.extractionMethod
      },
      userComment: updated.userComment,
      tags: updated.tags,
      createdBy: updated.createdBy,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
      status: updated.status
    };

    return res.json(response);
  })
);

/**
 * DELETE /annotations/:id
 * Delete annotation
 */
router.delete(
  '/annotations/:id',
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const annotation = await annotationService.getAnnotation(id);
    if (!annotation) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Annotation not found'
        }
      });
    }

    await annotationService.deleteAnnotation(id);
    return res.status(204).send();
  })
);

/**
 * POST /documents
 * Upload a document
 */
router.post(
  '/documents',
  upload.single('file'),
  asyncHandler(async (req: Request, res: Response) => {
    if (!req.file) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'No file provided'
        }
      });
    }

    const contentType = req.file.mimetype;
    const fileName = req.file.originalname;
    const userId = req.headers['x-user-id'] as string || 'user-anonymous';

    // Validate content type
    let contentTypeEnum: 'docx' | 'pptx' | 'pdf';
    if (contentType.includes('wordprocessingml')) {
      contentTypeEnum = 'docx';
    } else if (contentType.includes('presentationml')) {
      contentTypeEnum = 'pptx';
    } else if (contentType.includes('pdf')) {
      contentTypeEnum = 'pdf';
    } else {
      return res.status(400).json({
        error: {
          code: 'UNSUPPORTED_FORMAT',
          message: 'Supported formats: DOCX, PPTX, PDF'
        }
      });
    }

    const document = await documentService.createDocument(
      fileName,
      contentTypeEnum,
      req.file.size,
      `file://${req.file.originalname}`, // POC: use file:// scheme
      userId
    );

    // Cache the file buffer
    documentBufferCache.set(document.documentId, req.file.buffer);

    // Parse document eagerly so the viewer can show real content
    let fullText: string | undefined;
    let pageCount: number | undefined;
    let paragraphCount: number | undefined;
    try {
      const { DocumentParser } = require('../../infrastructure/parsing/DocumentParser');
      const parser = new DocumentParser();
      const parsed = await parser.parse(req.file.buffer, fileName, contentTypeEnum);
      fullText = parsed.fullText;
      pageCount = parsed.pageCount;
      paragraphCount = parsed.paragraphCount;
    } catch (parseErr) {
      console.warn('Document preview parsing warning:', (parseErr as Error).message);
    }

    const response: UploadDocumentResponse = {
      documentId: document.documentId,
      fileName: document.fileName,
      contentType: document.contentType,
      size: document.size,
      message: 'Document uploaded successfully',
      fullText,
      pageCount,
      paragraphCount
    };

    return res.status(201).json(response);
  })
);

/**
 * GET /documents/:id/pptx-structure
 * Return OpenXML-derived slide structure for PPTX documents
 */
router.get(
  '/documents/:id/pptx-structure',
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const document = await documentRepository.findById(id);
    if (!document) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Document not found'
        }
      });
    }

    if (document.contentType !== 'pptx') {
      return res.status(400).json({
        error: {
          code: 'INVALID_DOCUMENT_TYPE',
          message: 'Slide structure is only available for PPTX documents'
        }
      });
    }

    const documentBuffer = documentBufferCache.get(document.documentId);
    if (!documentBuffer) {
      return res.json({
        documentId: document.documentId,
        fileName: document.fileName,
        slides: [],
        engine: 'libreoffice-local'
      });
    }

    const structure = await pptAmaAnnotationGenerator.generateStructureFromBuffer(
      document.fileName,
      documentBuffer
    );

    const response: PPTXStructureResponse = {
      fileName: structure.fileName,
      slideWidth: structure.slideWidth,
      slideHeight: structure.slideHeight,
      slides: structure.slides
    };

    return res.json(response);
  })
);

/**
 * GET /documents/:id/pptx-rendered-slides
 * Render slides as images using local LibreOffice binaries (project-level)
 */
router.get(
  '/documents/:id/pptx-rendered-slides',
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const document = await documentRepository.findById(id);
    if (!document) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Document not found'
        }
      });
    }

    if (document.contentType !== 'pptx') {
      return res.status(400).json({
        error: {
          code: 'INVALID_DOCUMENT_TYPE',
          message: 'Rendered slide export is only available for PPTX documents'
        }
      });
    }

    const documentBuffer = documentBufferCache.get(document.documentId);
    if (!documentBuffer) {
      return res.status(422).json({
        error: {
          code: 'DOCUMENT_RETRIEVAL_FAILED',
          message: 'Source document buffer is no longer available in memory'
        }
      });
    }

    const hostBaseUrl = `${req.protocol}://${req.get('host')}`;

    try {
      const rendered = await pptxConversionEngine.renderSlidesFromBuffer(
        document.documentId,
        document.fileName,
        documentBuffer,
        hostBaseUrl
      );

      return res.json(rendered);
    } catch (error) {
      console.warn('PPTX rendered slide export unavailable:', (error as Error).message);

      return res.json({
        documentId: document.documentId,
        fileName: document.fileName,
        slides: [],
        engine: 'libreoffice-local'
      });
    }
  })
);

/**
 * POST /knowledgebase/files
 * Upload a file to local backend storage and return a reusable URL
 */
router.post(
  '/knowledgebase/files',
  upload.single('file'),
  asyncHandler(async (req: Request, res: Response) => {
    if (!req.file) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'No file provided'
        }
      });
    }

    const fileId = uuid();
    const extension = path.extname(req.file.originalname);
    const storedName = `${fileId}${extension}`;
    const diskPath = path.join(uploadsDir, storedName);

    fs.writeFileSync(diskPath, req.file.buffer);

    const fileUrl = `${req.protocol}://${req.get('host')}/uploads/${storedName}`;

    const record: StoredKnowledgeFile = {
      fileId,
      originalName: req.file.originalname,
      storedName,
      mimeType: req.file.mimetype,
      size: req.file.size,
      url: fileUrl,
      uploadedAt: new Date().toISOString()
    };

    knowledgeFileRegistry.unshift(record);

    return res.status(201).json(record);
  })
);

/**
 * GET /knowledgebase/files
 * List files uploaded to local backend storage
 */
router.get(
  '/knowledgebase/files',
  asyncHandler(async (_req: Request, res: Response) => {
    return res.json({ files: knowledgeFileRegistry });
  })
);

/**
 * POST /documents/:id/export-pptx-with-native-notes
 * Export PPTX with annotations written to native PowerPoint notes section
 * 
 * Request body:
 * {
 *   "slides": {
 *     "1": ["Note 1", "Note 2"],
 *     "2": ["Note 3"]
 *   }
 * }
 */
router.post(
  '/documents/:id/export-pptx-with-native-notes',
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const { slides } = req.body as { slides?: Record<string, string[]> };

    // Validate input
    if (!slides || typeof slides !== 'object' || Object.keys(slides).length === 0) {
      return res.status(400).json({
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Request body must include "slides" object with slide numbers as keys and note arrays as values'
        }
      });
    }

    // Get document
    const document = await documentRepository.findById(id);
    if (!document) {
      return res.status(404).json({
        error: {
          code: 'NOT_FOUND',
          message: 'Document not found'
        }
      });
    }

    if (document.contentType !== 'pptx') {
      return res.status(400).json({
        error: {
          code: 'INVALID_DOCUMENT_TYPE',
          message: 'Native notes export is only available for PPTX documents'
        }
      });
    }

    // Get document buffer
    const documentBuffer = documentBufferCache.get(document.documentId);
    if (!documentBuffer) {
      return res.status(422).json({
        error: {
          code: 'DOCUMENT_RETRIEVAL_FAILED',
          message: 'Source document buffer is no longer available in memory'
        }
      });
    }

    try {
      // Import NotesSlideWriter
      const { NotesSlideWriter } = await import('../../infrastructure/rendering/NotesSlideWriter');
      const notesWriter = new NotesSlideWriter();

      // Convert notes format
      const notesContent: Array<{ slideNumber: number; noteText: string; author?: string }> = [];
      Object.entries(slides).forEach(([slideStr, notes]) => {
        const slideNumber = parseInt(slideStr, 10);
        if (!isNaN(slideNumber) && Array.isArray(notes)) {
          notes.forEach((note: string, index: number) => {
            if (note && typeof note === 'string' && note.trim()) {
              notesContent.push({
                slideNumber,
                noteText: note.trim(),
                author: `Annotation ${index + 1}`
              });
            }
          });
        }
      });

      if (notesContent.length === 0) {
        return res.status(400).json({
          error: {
            code: 'VALIDATION_ERROR',
            message: 'No valid notes provided for export'
          }
        });
      }

      // Add notes to PPTX
      const modifiedPptxBuffer = await notesWriter.addNotesToPptx(
        documentBuffer,
        notesContent
      );

      // Send response
      const fileName = document.fileName.replace(/\.pptx$/i, '-with-notes.pptx');
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.setHeader('Content-Length', modifiedPptxBuffer.length);

      return res.send(modifiedPptxBuffer);
    } catch (error) {
      console.error('Error exporting PPTX with notes:', error);
      return res.status(500).json({
        error: {
          code: 'EXPORT_FAILED',
          message: `Failed to export PPTX with notes: ${(error as Error).message}`
        }
      });
    }
  })
);

export { router as annotationRouter, documentBufferCache };
