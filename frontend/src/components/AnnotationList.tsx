import { useEffect } from 'react';
import { Trash2, Archive } from 'lucide-react';
import { useAppStore } from '../store';
import { Card, Button } from './UI';
import { annotationApi } from '../services/api';

export const AnnotationList = () => {
  const allAnnotations = useAppStore((s) => s.allAnnotations);
  const sourceDocument = useAppStore((s) => s.sourceDocument);
  const fetchAnnotations = useAppStore((s) => s.fetchAnnotations);

  useEffect(() => {
    if (sourceDocument) {
      fetchAnnotations(sourceDocument.documentId);
    }
  }, [sourceDocument, fetchAnnotations]);

  const handleArchive = async (id: string) => {
    try {
      await annotationApi.updateAnnotation(id, { status: 'archived' });
      if (sourceDocument) {
        await fetchAnnotations(sourceDocument.documentId);
      }
    } catch (err) {
      console.error('Failed to archive:', err);
    }
  };

  const handleDelete = async (id: string) => {
    if (confirm('Are you sure you want to delete this annotation?')) {
      try {
        await annotationApi.deleteAnnotation(id);
        if (sourceDocument) {
          await fetchAnnotations(sourceDocument.documentId);
        }
      } catch (err) {
        console.error('Failed to delete:', err);
      }
    }
  };

  if (!sourceDocument) {
    return null;
  }

  return (
    <div className="mt-8">
      <h2 className="text-2xl font-bold mb-4 text-slate-100">Annotations</h2>

      {allAnnotations.length === 0 ? (
        <Card className="p-8 text-center text-slate-400">
          <p>No annotations yet. Highlight text and search for evidence to create one.</p>
        </Card>
      ) : (
        <div className="space-y-4">
          {allAnnotations.map((annotation) => (
            <Card key={annotation.annotationId} className="p-4">
              <div className="flex items-start justify-between">
                <div className="flex-1">
                  <h3 className="font-semibold text-lg text-slate-100">
                    "{annotation.highlightedText}"
                  </h3>
                  <p className="text-sm text-slate-300 mt-2">
                    <strong>Supporting:</strong> {annotation.supportingDocumentUrl}
                  </p>
                  <p className="text-sm text-slate-300">
                    <strong>Location:</strong> Page{' '}
                    {annotation.locationReference.pageNumber || '?'},
                    Para {annotation.locationReference.paragraphNumber || '?'}
                  </p>
                  <p className="text-sm text-slate-300">
                    <strong>Confidence:</strong>{' '}
                    <span className="font-mono">
                      {(annotation.locationReference.confidence * 100).toFixed(0)}%
                    </span>
                  </p>
                  {annotation.userComment && (
                    <p className="text-sm text-slate-200 mt-2 italic">
                      "{annotation.userComment}"
                    </p>
                  )}
                  {annotation.tags.length > 0 && (
                    <div className="flex gap-2 mt-2">
                      {annotation.tags.map((tag) => (
                        <span
                          key={tag}
                          className="inline-block px-2 py-1 bg-cyan-900/40 text-cyan-200 text-xs rounded"
                        >
                          {tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex gap-2 ml-4">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleArchive(annotation.annotationId)}
                    title="Archive"
                  >
                    <Archive className="w-4 h-4" />
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => handleDelete(annotation.annotationId)}
                    title="Delete"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
};
