import fs from 'fs';
import path from 'path';
import { promisify } from 'util';
import { execFile } from 'child_process';
import { createCanvas } from '@napi-rs/canvas';

const execFileAsync = promisify(execFile);

export type RenderedSlide = {
  slideNumber: number;
  imageUrl: string;
  fileName: string;
};

export type RenderedDeckResponse = {
  documentId: string;
  fileName: string;
  slides: RenderedSlide[];
  engine: 'libreoffice-local';
};

export class PptxConversionEngine {
  private readonly uploadsRoot: string;

  constructor(uploadsRoot: string) {
    this.uploadsRoot = uploadsRoot;
  }

  async renderSlidesFromBuffer(
    documentId: string,
    fileName: string,
    pptxBuffer: Buffer,
    hostBaseUrl: string
  ): Promise<RenderedDeckResponse> {
    const sofficePath = this.resolveSofficePath();
    if (!sofficePath) {
      throw new Error(
        'LibreOffice executable not found. Place a local copy under tools/libreoffice or set LIBREOFFICE_BIN.'
      );
    }

    const renderDir = path.join(this.uploadsRoot, 'rendered', documentId);
    const inputDir = path.join(renderDir, 'input');
    const pdfDir = path.join(renderDir, 'pdf');
    const outputDir = path.join(renderDir, 'slides');
    const profileDir = path.join(renderDir, 'profile');

    fs.mkdirSync(inputDir, { recursive: true });
    fs.mkdirSync(pdfDir, { recursive: true });
    fs.mkdirSync(outputDir, { recursive: true });
    fs.mkdirSync(profileDir, { recursive: true });

    const inputFilePath = path.join(inputDir, this.ensurePptxExtension(fileName));
    fs.writeFileSync(inputFilePath, pptxBuffer);

    this.clearDirectory(pdfDir);
    this.clearDirectory(outputDir);

    const profileUri = this.toFileUri(profileDir);
    const args = [
      '--headless',
      '--invisible',
      '--nologo',
      '--nodefault',
      '--nolockcheck',
      '--norestore',
      `-env:UserInstallation=${profileUri}`,
      '--convert-to',
      'pdf:impress_pdf_Export',
      '--outdir',
      pdfDir,
      inputFilePath
    ];

    let conversionWarning: string | null = null;

    try {
      await execFileAsync(sofficePath, args, { windowsHide: true, maxBuffer: 10 * 1024 * 1024 });
    } catch (error) {
      conversionWarning = (error as Error).message || 'unknown error';
    }

    const pdfFiles = fs
      .readdirSync(pdfDir)
      .filter((name) => name.toLowerCase().endsWith('.pdf'))
      .sort(this.naturalSort);

    if (pdfFiles.length === 0) {
      const details = conversionWarning ? `: ${conversionWarning}` : '';
      throw new Error(`LibreOffice conversion produced no PDF output${details}`);
    }

    if (conversionWarning) {
      console.warn('LibreOffice reported warnings, continuing with generated PDF output:', conversionWarning);
    }

    await this.renderPdfPagesToPng(path.join(pdfDir, pdfFiles[0]), outputDir);

    const imageFiles = fs
      .readdirSync(outputDir)
      .filter((name) => /\.(png|jpg|jpeg)$/i.test(name))
      .sort(this.naturalSort);

    if (imageFiles.length === 0) {
      throw new Error('LibreOffice conversion produced no slide images');
    }

    const slides: RenderedSlide[] = imageFiles.map((imageFile, index) => {
      return {
        slideNumber: index + 1,
        fileName: imageFile,
        imageUrl: `${hostBaseUrl}/uploads/rendered/${documentId}/slides/${imageFile}`
      };
    });

    return {
      documentId,
      fileName,
      slides,
      engine: 'libreoffice-local'
    };
  }

  private async renderPdfPagesToPng(pdfPath: string, outputDir: string): Promise<void> {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const pdfData = new Uint8Array(fs.readFileSync(pdfPath));
    const loadingTask = pdfjs.getDocument({ data: pdfData, disableWorker: true } as any);
    const document = await loadingTask.promise;

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const viewport = page.getViewport({ scale: 2 });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const context = canvas.getContext('2d');

      await page.render({
        canvasContext: context as any,
        viewport
      } as any).promise;

      fs.writeFileSync(path.join(outputDir, `slide-${pageNumber}.png`), canvas.toBuffer('image/png'));
    }
  }

  private ensurePptxExtension(fileName: string): string {
    if (fileName.toLowerCase().endsWith('.pptx')) {
      return fileName;
    }

    return `${fileName}.pptx`;
  }

  private clearDirectory(directoryPath: string): void {
    if (!fs.existsSync(directoryPath)) {
      return;
    }

    fs.readdirSync(directoryPath).forEach((entry) => {
      const fullPath = path.join(directoryPath, entry);
      const stat = fs.statSync(fullPath);
      if (stat.isDirectory()) {
        fs.rmSync(fullPath, { recursive: true, force: true });
      } else {
        fs.unlinkSync(fullPath);
      }
    });
  }

  private resolveSofficePath(): string | null {
    const configured = process.env.LIBREOFFICE_BIN;
    if (configured && fs.existsSync(configured)) {
      return configured;
    }

    const candidates = [
      path.resolve(process.cwd(), '../tools/libreoffice/program/soffice.exe'),
      path.resolve(process.cwd(), '../tools/libreoffice/LibreOffice/program/soffice.exe'),
      path.resolve(process.cwd(), 'tools/libreoffice/program/soffice.exe'),
      path.resolve(process.cwd(), 'tools/libreoffice/LibreOffice/program/soffice.exe')
    ];

    const directHit = candidates.find((candidate) => fs.existsSync(candidate));
    if (directHit) {
      return directHit;
    }

    const rootCandidates = [
      path.resolve(process.cwd(), '../tools/libreoffice'),
      path.resolve(process.cwd(), 'tools/libreoffice')
    ];

    for (const rootPath of rootCandidates) {
      const discovered = this.findFileRecursive(rootPath, 'soffice.exe', 6);
      if (discovered) {
        return discovered;
      }
    }

    return null;
  }

  private findFileRecursive(rootPath: string, fileName: string, maxDepth: number): string | null {
    if (!fs.existsSync(rootPath) || maxDepth < 0) {
      return null;
    }

    const entries = fs.readdirSync(rootPath, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(rootPath, entry.name);
      if (entry.isFile() && entry.name.toLowerCase() === fileName.toLowerCase()) {
        return fullPath;
      }

      if (entry.isDirectory()) {
        const nested = this.findFileRecursive(fullPath, fileName, maxDepth - 1);
        if (nested) {
          return nested;
        }
      }
    }

    return null;
  }

  private toFileUri(folderPath: string): string {
    const normalized = path.resolve(folderPath).replace(/\\/g, '/');
    return `file:///${normalized}`;
  }

  private naturalSort(left: string, right: string): number {
    return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
  }
}
