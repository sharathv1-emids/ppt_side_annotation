import { useAppStore } from '../store';

type NavbarProps = {
  activeView: 'annotations' | 'knowledgebase';
  onChangeView: (view: 'annotations' | 'knowledgebase') => void;
};

export const Navbar = ({ activeView, onChangeView }: NavbarProps) => {
  const sourceDocument = useAppStore((s) => s.sourceDocument);

  return (
    <nav className="bg-slate-950/90 text-slate-100 border-b border-slate-800 shadow-lg backdrop-blur">
      <div className="max-w-6xl mx-auto px-4 py-4">
        <h1 className="text-2xl font-bold">
          Document Annotation & Evidence Search
        </h1>
        <p className="text-slate-400 text-sm mt-1">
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
                ? 'bg-cyan-500 text-slate-950'
                : 'bg-slate-800 text-slate-100 hover:bg-slate-700'
            }`}
          >
            Annotation Workspace
          </button>
          <button
            type="button"
            onClick={() => onChangeView('knowledgebase')}
            className={`px-3 py-1.5 rounded-md text-sm font-medium transition-colors ${
              activeView === 'knowledgebase'
                ? 'bg-cyan-500 text-slate-950'
                : 'bg-slate-800 text-slate-100 hover:bg-slate-700'
            }`}
          >
            Knowledge Base Files
          </button>
        </div>
      </div>
    </nav>
  );
};
