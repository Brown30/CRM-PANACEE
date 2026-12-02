// Shared constants/helpers for the Documents module (storage space for
// contracts, flyers, formalization papers...), kept separate from the
// Supabase storage plumbing (documentsStorage.js) and from api.js.

export const DOCUMENT_CATEGORIES = ['Contrat', 'RH', 'Marketing', 'Administratif', 'Autre'];

// Generous enough for scanned contracts/flyers, small enough to keep uploads
// fast on a weak connection.
export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;

export function formatFileSize(bytes) {
  if (!bytes) return '—';
  const units = ['o', 'Ko', 'Mo', 'Go'];
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i++; }
  return `${value.toFixed(i === 0 || value >= 10 ? 0 : 1)} ${units[i]}`;
}

// This only needs to pick an icon/color, not identify an exact format —
// anything outside these buckets just falls back to a generic file icon.
export function fileKind(mimeType = '') {
  if (mimeType.startsWith('image/')) return 'image';
  if (mimeType === 'application/pdf') return 'pdf';
  if (mimeType.includes('word') || mimeType.includes('document')) return 'doc';
  if (mimeType.includes('sheet') || mimeType.includes('excel')) return 'sheet';
  return 'other';
}
