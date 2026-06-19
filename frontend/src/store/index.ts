import { create } from 'zustand';
import { AppState } from '../types';
import { annotationApi } from '../services/api';

export const useAppStore = create<AppState>((set, get) => ({
  // State
  sourceDocument: null,
  selectedText: '',
  selectedTextOffset: { start: 0, end: 0 },
  searchQuery: '',
  isSearching: false,
  supportingDocumentUrl: '',
  supportingDocument: null,
  currentAnnotation: null,
  allAnnotations: [],
  error: null,
  success: null,

  // Actions
  setSourceDocument: (doc) => set({ sourceDocument: doc }),

  setSelectedText: (text, start, end) =>
    set({
      selectedText: text,
      selectedTextOffset: { start, end }
    }),

  setSearchQuery: (query) => set({ searchQuery: query }),

  setSupportingDocument: (doc, url) =>
    set({
      supportingDocument: doc,
      supportingDocumentUrl: url
    }),

  createAnnotation: async (payload) => {
    try {
      set({ isSearching: true, error: null });

      const annotation = await annotationApi.createAnnotation(payload);

      set({
        currentAnnotation: annotation,
        success: `Annotation created successfully! Found match with ${(annotation.locationReference.confidence * 100).toFixed(0)}% confidence.`,
        isSearching: false
      });

      // Refresh annotations list
      const state = get();
      if (state.sourceDocument) {
        await state.fetchAnnotations(state.sourceDocument.documentId);
      }
    } catch (err: any) {
      const message =
        err.response?.data?.error?.message ||
        err.message ||
        'Failed to create annotation';
      set({ error: message, isSearching: false });
    }
  },

  fetchAnnotations: async (docId?) => {
    try {
      const result = await annotationApi.listAnnotations(docId);
      set({ allAnnotations: result.annotations });
    } catch (err: any) {
      const message =
        err.response?.data?.error?.message ||
        err.message ||
        'Failed to fetch annotations';
      set({ error: message });
    }
  },

  clearError: () => set({ error: null }),
  clearSuccess: () => set({ success: null })
}));
