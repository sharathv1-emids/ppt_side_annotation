import { useState } from 'react';
import { Upload } from 'lucide-react';
import { annotationApi } from '../services/api';
import { useAppStore } from '../store';
import { Button, Alert } from './UI';

export const DocumentUploader = () => {
  const [dragActive, setDragActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const setSourceDocument = useAppStore((s) => s.setSourceDocument);
  const sourceDocument = useAppStore((s) => s.sourceDocument);

  const handleFile = async (file: File) => {
    // Validate file type
    const validTypes = [
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/pdf'
    ];

    if (!validTypes.includes(file.type)) {
      setError('Invalid file type. Supported: DOCX, PPTX, PDF');
      return;
    }

    try {
      setLoading(true);
      setError('');

      const doc = await annotationApi.uploadDocument(file);
      setSourceDocument(doc);
      setSuccess(`Document uploaded: ${file.name}`);
      setLoading(false);
    } catch (err: any) {
      const msg =
        err.response?.data?.error?.message ||
        err.message ||
        'Failed to upload document';
      setError(msg);
      setLoading(false);
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);

    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFile(e.dataTransfer.files[0]);
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      handleFile(e.target.files[0]);
    }
  };

  if (sourceDocument) {
    return (
      <div className="bg-emerald-950/30 border-l-4 border-emerald-500 p-4 rounded flex items-start justify-between gap-4">
        <div>
          <h3 className="font-semibold text-emerald-100">
            ✓ Document Loaded: {sourceDocument.fileName}
          </h3>
          <p className="text-sm text-emerald-300 mt-1">
            Size: {(sourceDocument.size / 1024 / 1024).toFixed(2)} MB | Type:{' '}
            {sourceDocument.contentType.toUpperCase()}
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => {
            setSourceDocument(null);
            setSuccess('');
            setError('');
          }}
        >
          Replace document
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && (
        <Alert
          type="error"
          title="Upload Failed"
          message={error}
          onClose={() => setError('')}
        />
      )}
      {success && (
        <Alert
          type="success"
          title="Upload Successful"
          message={success}
          onClose={() => setSuccess('')}
        />
      )}

      <div
        onDragEnter={handleDrag}
        onDragLeave={handleDrag}
        onDragOver={handleDrag}
        onDrop={handleDrop}
        className={`border-2 border-dashed rounded-lg p-8 text-center transition-colors ${
          dragActive ? 'border-cyan-400 bg-cyan-950/30' : 'border-slate-700 bg-slate-900/60'
        }`}
      >
        <Upload className="w-12 h-12 mx-auto text-slate-400 mb-3" />
        <h3 className="font-semibold mb-2">Upload a Document</h3>
        <p className="text-slate-400 text-sm mb-4">
          Drag and drop a DOCX, PPTX, or PDF file here
        </p>

        <label>
          <input
            type="file"
            accept=".docx,.pptx,.pdf"
            onChange={handleInputChange}
            disabled={loading}
            className="hidden"
          />
          <Button
            variant="primary"
            onClick={() => {
              const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
              fileInput?.click();
            }}
            disabled={loading}
          >
            {loading ? 'Uploading...' : 'Choose File'}
          </Button>
        </label>
      </div>
    </div>
  );
};
