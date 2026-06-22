import axios from 'axios';
import {
  Document,
  Annotation,
  KnowledgeBaseFile,
  PPTXStructureResponse,
  PPTXRenderedSlidesResponse
} from '../types';

const API_BASE = '/api/v1';

const apiClient = axios.create({
  baseURL: API_BASE,
  headers: {
    'X-User-Id': 'user-poc-' + Math.random().toString(36).substr(2, 9)
  }
});

export const annotationApi = {
  /**
   * Upload a document
   */
  async uploadDocument(file: File): Promise<Document> {
    const formData = new FormData();
    formData.append('file', file);

    const response = await apiClient.post('/documents', formData, {
      headers: {
        'Content-Type': 'multipart/form-data'
      }
    });

    return response.data;
  },

  /**
   * Fetch PPTX slide structure for deck-style rendering
   */
  async getPptxStructure(documentId: string): Promise<PPTXStructureResponse> {
    const response = await apiClient.get(`/documents/${documentId}/pptx-structure`);
    return response.data;
  },

  /**
   * Fetch rendered slide images generated via local conversion engine.
   * If backend rendering is unavailable for this document/session, fall back to no rendered slides.
   */
  async getPptxRenderedSlides(documentId: string): Promise<PPTXRenderedSlidesResponse> {
    try {
      const response = await apiClient.get(`/documents/${documentId}/pptx-rendered-slides`);
      return response.data;
    } catch (error) {
      if (axios.isAxiosError(error) && error.response?.status === 422) {
        return {
          documentId,
          fileName: '',
          slides: [],
          engine: 'libreoffice-local'
        };
      }

      throw error;
    }
  },

  /**
   * Create an annotation
   */
  async createAnnotation(payload: {
    sourceDocumentId: string;
    highlightedText: string;
    highlightStartOffset: number;
    highlightEndOffset: number;
    searchQuery: string;
    supportingDocumentUrl: string;
    userComment?: string;
    tags?: string[];
  }): Promise<Annotation> {
    const response = await apiClient.post('/annotations', payload);
    return response.data;
  },

  /**
   * Get an annotation by ID
   */
  async getAnnotation(id: string): Promise<Annotation> {
    const response = await apiClient.get(`/annotations/${id}`);
    return response.data;
  },

  /**
   * List annotations
   */
  async listAnnotations(sourceDocumentId?: string, limit = 20, offset = 0): Promise<{
    annotations: Annotation[];
    pagination: { total: number; limit: number; offset: number };
  }> {
    const response = await apiClient.get('/annotations', {
      params: {
        sourceDocumentId,
        limit,
        offset
      }
    });
    return response.data;
  },

  /**
   * Update an annotation
   */
  async updateAnnotation(
    id: string,
    updates: {
      userComment?: string;
      tags?: string[];
      status?: 'active' | 'archived';
    }
  ): Promise<Annotation> {
    const response = await apiClient.patch(`/annotations/${id}`, updates);
    return response.data;
  },

  /**
   * Delete an annotation
   */
  async deleteAnnotation(id: string): Promise<void> {
    await apiClient.delete(`/annotations/${id}`);
  },

  /**
   * Upload a file into the local knowledge base
   */
  async uploadKnowledgeBaseFile(file: File): Promise<KnowledgeBaseFile> {
    const formData = new FormData();
    formData.append('file', file);

    const response = await apiClient.post('/knowledgebase/files', formData, {
      headers: {
        'Content-Type': 'multipart/form-data'
      }
    });

    return response.data;
  },

  /**
   * List locally stored knowledge base files
   */
  async listKnowledgeBaseFiles(): Promise<{ files: KnowledgeBaseFile[] }> {
    const response = await apiClient.get('/knowledgebase/files');
    return response.data;
  },

  /**
   * Export PPTX with annotations written to native PowerPoint notes section
   */
  async exportPptxWithNativeNotes(
    documentId: string,
    slides: Record<string, string[]>
  ): Promise<Blob> {
    const response = await apiClient.post(
      `/documents/${documentId}/export-pptx-with-native-notes`,
      { slides },
      {
        responseType: 'blob'
      }
    );
    return response.data;
  }
};

export default apiClient;
