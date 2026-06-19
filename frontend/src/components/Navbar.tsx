import { useAppStore } from '../store';

type NavbarProps = {
  activeView: 'annotations' | 'knowledgebase';
  onChangeView: (view: 'annotations' | 'knowledgebase') => void;
};

export const Navbar = ({ activeView, onChangeView }: NavbarProps) => {
  const sourceDocument = useAppStore((s) => s.sourceDocument);

  return (
    <nav className="bg-blue-600 text-white shadow-lg">
      <div className="max-w-6xl mx-auto px-4 py-4">
        <h1 className="text-2xl font-bold">
          Document Annotation & Evidence Search
        </h1>
        <p className="text-blue-100 text-sm mt-1">
          {sourceDocument
            ? `Source: ${sourceDocument.fileName}`
            : 'Upload a document to get started'}
        </p>
        <div className="mt-4 flex items-center gap-2">
          <button
            type="button"
            onClick={() => onChangeView('annotations')}
            className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
              activeView === 'annotations'
                ? 'bg-white text-blue-700'
                : 'bg-blue-500 text-white hover:bg-blue-400'
            }`}
          >
            Annotation Workspace
          </button>
          <button
            type="button"
            onClick={() => onChangeView('knowledgebase')}
            className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
              activeView === 'knowledgebase'
                ? 'bg-white text-blue-700'
                : 'bg-blue-500 text-white hover:bg-blue-400'
            }`}
          >
            Knowledge Base Files
          </button>
        </div>
      </div>
    </nav>
  );
};
