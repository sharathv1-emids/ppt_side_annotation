import React from 'react';
import { Navbar } from './components/Navbar';
import { DocumentUploader } from './components/DocumentUploader';
import { DocumentViewer } from './components/DocumentViewer';
import { AnnotationList } from './components/AnnotationList';
import { KnowledgeBasePage } from './pages/KnowledgeBasePage';
import { useAppStore } from './store';

function App() {
  const [activeView, setActiveView] = React.useState<'annotations' | 'knowledgebase'>('annotations');
  const sourceDocument = useAppStore((s) => s.sourceDocument);

  return (
    <div className="min-h-screen bg-transparent text-slate-100">
      <Navbar activeView={activeView} onChangeView={setActiveView} />

      <main className="max-w-7xl mx-auto px-4 py-8">
        {activeView === 'knowledgebase' ? (
          <KnowledgeBasePage />
        ) : !sourceDocument ? (
          <div className="max-w-md mx-auto">
            <DocumentUploader />
          </div>
        ) : (
          <div className="space-y-8">
            <DocumentViewer />
            <AnnotationList />
          </div>
        )}
      </main>

      <footer className="bg-slate-950/80 border-t border-slate-800 text-slate-300 py-8 mt-16">
        <div className="max-w-7xl mx-auto px-4 text-center text-sm">
          <p>Document Annotation & Evidence Search Platform - POC</p>
          <p className="mt-2 text-slate-500">
            Backend: http://localhost:3000 | Frontend: http://localhost:5173
          </p>
        </div>
      </footer>
    </div>
  );
}

export default App;
