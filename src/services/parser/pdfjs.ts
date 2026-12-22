// Shared PDF.js configuration (legacy build supports both Node 22/24 tests and older browsers)
// Worker is bundled locally by Vite so PDF parsing works fully offline with zero CDN requests.
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString();
}

export { pdfjsLib };
