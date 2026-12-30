// Pure extraction & sanitization helpers for F.R.I.D.A.Y MV3 Job Clipper.
// Shared between popup/content injection and automated unit tests.

export function isHiddenStyle(style) {
  if (!style) return false;
  if (style.display === 'none') return true;
  if (style.visibility === 'hidden' || style.visibility === 'collapse') return true;
  if (Number.parseFloat(style.opacity ?? '1') === 0) return true;
  if (Number.parseFloat(style.fontSize ?? '12') <= 0.5) return true;

  const color = (style.color || '').replace(/\s+/g, '').toLowerCase();
  const bg = (style.backgroundColor || '').replace(/\s+/g, '').toLowerCase();
  const isWhite = (v) =>
    v === 'rgb(255,255,255)' || v === '#fff' || v === '#ffffff' || v === 'white';
  if (isWhite(color) && (bg === '' || isWhite(bg) || bg === 'rgba(0,0,0,0)' || bg === 'transparent')) {
    return true;
  }
  return false;
}

export function stripZeroWidthChars(text) {
  return String(text || '').replace(/[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, '');
}

export function encodeClipFragment(payload) {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeClipFragment(fragment) {
  const clean = String(fragment || '').replace(/^#?clip=/, '');
  const padded = clean.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(clean.length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
