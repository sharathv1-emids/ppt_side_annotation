import { useState } from 'react';
import { Search, Zap } from 'lucide-react';
import { useAppStore } from '../store';
import { Button, Card, Alert } from './UI';

interface SearchPanelProps {
  selectedText: string;
}

export const SearchPanel = ({ selectedText }: SearchPanelProps) => {
  const [searchUrl, setSearchUrl] = useState('');
  const [loading, setLoading] = useState(false);

  const sourceDocument = useAppStore((s) => s.sourceDocument);
  const currentAnnotation = useAppStore((s) => s.currentAnnotation);
  const error = useAppStore((s) => s.error);
  const success = useAppStore((s) => s.success);
  const isSearching = useAppStore((s) => s.isSearching);

  const createAnnotation = useAppStore((s) => s.createAnnotation);
  const clearError = useAppStore((s) => s.clearError);
  const clearSuccess = useAppStore((s) => s.clearSuccess);

  const handleSearch = async () => {
    if (!selectedText.trim()) {
      alert('Please select text first');
      return;
    }

    if (!searchUrl.trim()) {
      alert('Please enter supporting document URL');
      return;
    }

    if (!sourceDocument) {
      alert('Please upload source document first');
      return;
    }

    try {
      setLoading(true);

      // Create annotation
      await createAnnotation({
        sourceDocumentId: sourceDocument.documentId,
        highlightedText: selectedText,
        highlightStartOffset: 0,
        highlightEndOffset: selectedText.length,
        searchQuery: selectedText,
        supportingDocumentUrl: searchUrl,
        userComment: 'Found supporting evidence',
        tags: ['verified', 'manual-search']
      });

      setSearchUrl('');
      setLoading(false);
    } catch (err) {
      console.error('Error:', err);
      setLoading(false);
    }
  };

  return (
    <Card className="p-6 flex flex-col h-full">
      <h2 className="text-xl font-semibold mb-4 flex items-center gap-2">
        <Search className="w-5 h-5" />
        Find Evidence
      </h2>

      {error && (
        <Alert
          type="error"
          title="Search Error"
          message={error}
          onClose={clearError}
        />
      )}

      {success && (
        <Alert
          type="success"
          title="Success"
          message={success}
          onClose={clearSuccess}
        />
      )}

      {!selectedText ? (
        <div className="text-center py-8 text-gray-500">
          <p className="text-sm">Highlight text in the document to start</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Selected Text
            </label>
            <div className="bg-blue-50 border border-blue-200 rounded p-3 text-sm">
              "{selectedText}"
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">
              Supporting Document URL
            </label>
            <input
              type="text"
              value={searchUrl}
              onChange={(e) => setSearchUrl(e.target.value)}
              placeholder="https://storage.../document.pdf"
              className="w-full px-3 py-2 border border-gray-300 rounded-md text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
            />
            <p className="text-xs text-gray-500 mt-1">
              Use a URL from Knowledge Base Files upload page
            </p>
          </div>

          <Button
            variant="primary"
            onClick={handleSearch}
            disabled={loading || isSearching || !selectedText}
            className="w-full flex items-center justify-center gap-2"
          >
            <Zap className="w-4 h-4" />
            {isSearching ? 'Searching...' : 'Find Evidence'}
          </Button>
        </div>
      )}

      {currentAnnotation && (
        <div className="mt-6 pt-6 border-t border-gray-200">
          <h3 className="font-semibold mb-3 text-sm">Result</h3>
          <div className="space-y-2 text-sm">
            <div>
              <p className="text-gray-600">Confidence:</p>
              <div className="flex items-center gap-2 mt-1">
                <div className="flex-1 bg-gray-200 rounded-full h-2">
                  <div
                    className="bg-green-500 h-2 rounded-full"
                    style={{
                      width: `${currentAnnotation.locationReference.confidence * 100}%`
                    }}
                  />
                </div>
                <span className="font-mono">
                  {(currentAnnotation.locationReference.confidence * 100).toFixed(0)}%
                </span>
              </div>
            </div>
            <div>
              <p className="text-gray-600">Location:</p>
              <p className="font-mono text-xs bg-gray-50 p-2 rounded mt-1">
                {currentAnnotation.locationReference.pageNumber &&
                  `Page ${currentAnnotation.locationReference.pageNumber} | `}
                {currentAnnotation.locationReference.paragraphNumber &&
                  `Para ${currentAnnotation.locationReference.paragraphNumber}`}
              </p>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
};
