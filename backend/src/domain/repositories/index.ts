import { Annotation, Document } from '../entities';

/**
 * In-Memory Repository Implementations (POC)
 */

export interface IAnnotationRepository {
  save(annotation: Annotation): Promise<void>;
  findById(id: string): Promise<Annotation | null>;
  findBySourceDocument(docId: string): Promise<Annotation[]>;
  findAll(): Promise<Annotation[]>;
  update(annotation: Annotation): Promise<void>;
  delete(id: string): Promise<void>;
}

export interface IDocumentRepository {
  save(document: Document): Promise<void>;
  findById(id: string): Promise<Document | null>;
  findAll(): Promise<Document[]>;
  update(document: Document): Promise<void>;
  delete(id: string): Promise<void>;
}

/**
 * In-Memory Annotation Repository
 */
export class InMemoryAnnotationRepository implements IAnnotationRepository {
  private storage: Map<string, Annotation> = new Map();

  async save(annotation: Annotation): Promise<void> {
    this.storage.set(annotation.annotationId, annotation);
  }

  async findById(id: string): Promise<Annotation | null> {
    return this.storage.get(id) || null;
  }

  async findBySourceDocument(docId: string): Promise<Annotation[]> {
    return Array.from(this.storage.values()).filter(a => a.sourceDocumentId === docId);
  }

  async findAll(): Promise<Annotation[]> {
    return Array.from(this.storage.values());
  }

  async update(annotation: Annotation): Promise<void> {
    this.storage.set(annotation.annotationId, annotation);
  }

  async delete(id: string): Promise<void> {
    this.storage.delete(id);
  }

  // POC method: clear all
  clear(): void {
    this.storage.clear();
  }
}

/**
 * In-Memory Document Repository
 */
export class InMemoryDocumentRepository implements IDocumentRepository {
  private storage: Map<string, Document> = new Map();

  async save(document: Document): Promise<void> {
    this.storage.set(document.documentId, document);
  }

  async findById(id: string): Promise<Document | null> {
    return this.storage.get(id) || null;
  }

  async findAll(): Promise<Document[]> {
    return Array.from(this.storage.values());
  }

  async update(document: Document): Promise<void> {
    this.storage.set(document.documentId, document);
  }

  async delete(id: string): Promise<void> {
    this.storage.delete(id);
  }

  // POC method: clear all
  clear(): void {
    this.storage.clear();
  }
}
