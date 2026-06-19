import { useEffect, useState } from 'react';
import { annotationApi } from '../services/api';
import { KnowledgeBaseFile } from '../types';
import { Alert, Card } from '../components/UI';

const formatBytes = (bytes: number): string => {
  if (bytes === 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const size = bytes / Math.pow(1024, idx);
  return `${size.toFixed(size >= 10 ? 0 : 1)} ${units[idx]}`;
};

export const KnowledgeBasePage = () => {
  const [files, setFiles] = useState<KnowledgeBaseFile[]>([]);
  const [selectedFiles, setSelectedFiles] = useState<FileList | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadFiles = async () => {
    try {
      setIsLoading(true);
      const response = await annotationApi.listKnowledgeBaseFiles();
      setFiles(response.files);
    } catch (err) {
      setError('Failed to load uploaded files.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadFiles();
  }, []);

  const handleUpload = async () => {
    if (!selectedFiles || selectedFiles.length === 0) {
      setError('Select at least one file before uploading.');
      return;
    }

    try {
      setError(null);
      setSuccess(null);
      setIsUploading(true);

      const uploadedFiles: KnowledgeBaseFile[] = [];

      // Upload all files sequentially
      for (let i = 0; i < selectedFiles.length; i++) {
        const file = selectedFiles[i];
        try {
          const uploaded = await annotationApi.uploadKnowledgeBaseFile(file);
          uploadedFiles.push(uploaded);
        } catch (err) {
          console.error(`Failed to upload ${file.name}:`, err);
        }
      }

      if (uploadedFiles.length > 0) {
        setFiles((prev) => [...uploadedFiles, ...prev]);
        const fileNames = uploadedFiles.map((f) => f.originalName).join(', ');
        setSuccess(
          `Uploaded ${uploadedFiles.length} file${uploadedFiles.length > 1 ? 's' : ''}: ${fileNames}`
        );
        setSelectedFiles(null);
      } else {
        setError('All uploads failed. Try again.');
      }
    } catch (err) {
      setError('Upload failed. Try again.');
    } finally {
      setIsUploading(false);
    }
  };

  return (
    <div className="space-y-6">
      {error && (
        <Alert
          type="error"
          title="Upload Error"
          message={error}
          onClose={() => setError(null)}
        />
      )}

      {success && (
        <Alert
          type="success"
          title="Upload Complete"
          message={success}
          onClose={() => setSuccess(null)}
        />
      )}

      <Card className="p-6">
        <h2 className="text-xl font-semibold text-gray-900">Knowledge Base File Upload</h2>
        <p className="text-sm text-gray-600 mt-1">
          Upload multiple files to backend local storage. Each file gets a URL that can be used later for reference search.
        </p>

        <div className="mt-4 flex flex-col md:flex-row gap-3 md:items-center">
          <input
            type="file"
            multiple
            onChange={(e) => setSelectedFiles(e.target.files)}
            className="block w-full text-sm text-gray-700 file:mr-4 file:py-2 file:px-4 file:rounded-md file:border-0 file:text-sm file:font-medium file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100"
          />
          <button
            type="button"
            onClick={handleUpload}
            disabled={isUploading || !selectedFiles || selectedFiles.length === 0}
            className="bg-blue-600 text-white hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed px-4 py-2 rounded-md font-medium whitespace-nowrap"
          >
            {isUploading ? 'Uploading...' : 'Upload'}
          </button>
        </div>

        {selectedFiles && selectedFiles.length > 0 && (
          <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded">
            <p className="text-sm font-medium text-blue-900 mb-2">
              {selectedFiles.length} file{selectedFiles.length > 1 ? 's' : ''} selected:
            </p>
            <ul className="text-sm text-blue-800 space-y-1">
              {Array.from(selectedFiles).map((file, idx) => (
                <li key={idx} className="truncate">
                  • {file.name} ({formatBytes(file.size)})
                </li>
              ))}
            </ul>
          </div>
        )}
      </Card>

      <Card className="p-6">
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-semibold text-gray-900">Uploaded Files</h3>
          <button
            type="button"
            onClick={loadFiles}
            className="text-sm text-blue-700 hover:text-blue-800 font-medium"
          >
            Refresh
          </button>
        </div>

        {isLoading ? (
          <p className="text-sm text-gray-600 mt-4">Loading files...</p>
        ) : files.length === 0 ? (
          <p className="text-sm text-gray-600 mt-4">No files uploaded yet.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="min-w-full text-sm border border-gray-200 rounded-md">
              <thead className="bg-gray-50">
                <tr>
                  <th className="text-left p-3 border-b border-gray-200">File Name</th>
                  <th className="text-left p-3 border-b border-gray-200">Type</th>
                  <th className="text-left p-3 border-b border-gray-200">Size</th>
                  <th className="text-left p-3 border-b border-gray-200">Uploaded At</th>
                  <th className="text-left p-3 border-b border-gray-200">URL</th>
                </tr>
              </thead>
              <tbody>
                {files.map((file) => (
                  <tr key={file.fileId} className="hover:bg-gray-50">
                    <td className="p-3 border-b border-gray-100 text-gray-900">{file.originalName}</td>
                    <td className="p-3 border-b border-gray-100 text-gray-700">{file.mimeType || '-'}</td>
                    <td className="p-3 border-b border-gray-100 text-gray-700">{formatBytes(file.size)}</td>
                    <td className="p-3 border-b border-gray-100 text-gray-700">
                      {new Date(file.uploadedAt).toLocaleString()}
                    </td>
                    <td className="p-3 border-b border-gray-100 text-blue-700 max-w-lg break-all">
                      <a href={file.url} target="_blank" rel="noreferrer" className="hover:underline">
                        {file.url}
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
};
