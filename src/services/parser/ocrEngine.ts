// F.R.I.D.A.Y - Lazy-Loaded Client-Side OCR Engine
// Dynamically imports tesseract.js only when a scanned PDF or image file is uploaded
// (zero initial bundle bloat; optional BYOK vision extraction requires explicit consent).

export interface OcrExtractionResult {
  text: string;
  confidence?: number;
  engine: 'tesseract_local' | 'custom_loader';
}

export interface TesseractWorkerLike {
  recognize: (image: File | Blob | string) => Promise<{ data?: { text?: string; confidence?: number } }>;
  terminate: () => Promise<void>;
}

export interface TesseractModuleLike {
  createWorker: (lang?: string) => Promise<TesseractWorkerLike>;
}

const SUPPORTED_IMAGE_EXTENSIONS = /\.(png|jpe?g|webp)$/i;
const SUPPORTED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export function isSupportedImageFile(file: { name: string; type?: string }): boolean {
  if (file.type && SUPPORTED_IMAGE_MIMES.has(file.type.toLowerCase())) {
    return true;
  }
  return SUPPORTED_IMAGE_EXTENSIONS.test(file.name);
}

export function getVisionOcrConsentNotice(providerName = 'Google Gemini'): string {
  return `This image/scan appears hard to read with offline OCR. Sending it to ${providerName} (using your BYOK API key) will transmit the image outside your device strictly to extract resume/credential text. Continue?`;
}

/**
 * Dynamically loads tesseract.js on demand so offline users who upload standard
 * text PDFs/DOCX files never pay OCR download or bundle size costs.
 */
export async function extractTextWithLazyOcr(
  file: File | Blob,
  options?: {
    language?: string;
    loadTesseract?: () => Promise<TesseractModuleLike>;
  }
): Promise<OcrExtractionResult> {
  const language = options?.language ?? 'eng';
  let tesseractMod: TesseractModuleLike;

  if (options?.loadTesseract) {
    tesseractMod = await options.loadTesseract();
  } else {
    // Dynamic import specifier kept indirect so Vite builds cleanly even when optional
    // tesseract.js isn't pre-installed in lightweight environments.
    const moduleName = 'tesseract.js';
    tesseractMod = (await import(/* @vite-ignore */ moduleName)) as unknown as TesseractModuleLike;
  }

  const worker = await tesseractMod.createWorker(language);
  try {
    const result = await worker.recognize(file);
    return {
      text: (result.data?.text ?? '').trim(),
      confidence: result.data?.confidence,
      engine: options?.loadTesseract ? 'custom_loader' : 'tesseract_local',
    };
  } finally {
    await worker.terminate();
  }
}
