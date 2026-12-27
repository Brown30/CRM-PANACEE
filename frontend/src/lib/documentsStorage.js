import { supabase } from './supabase';
import { v4 as uuidv4 } from 'uuid';

const BUCKET = 'documents';

// A random, URL-safe key — two people can both upload "Contrat.pdf" the
// same day, and the original filename is kept separately in the `documents`
// table for display/download, not used as the storage key itself.
export async function uploadDocumentFile(file) {
  const ext = file.name.includes('.') ? file.name.split('.').pop() : '';
  const path = `${uuidv4()}${ext ? `.${ext}` : ''}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, {
    contentType: file.type || 'application/octet-stream',
  });
  if (error) throw new Error(error.message || 'Échec du téléversement');
  return path;
}

export function getDocumentUrl(storagePath) {
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(storagePath);
  return data?.publicUrl;
}

export async function deleteDocumentFile(storagePath) {
  if (!storagePath) return;
  await supabase.storage.from(BUCKET).remove([storagePath]);
}

// A plain `<a href=url download=name>` doesn't actually rename the saved
// file for a cross-origin URL like Supabase storage's — browsers ignore
// `download`'s filename there unless the resource is fetched same-origin
// first. Fetching it as a blob (now same-origin via a blob: URL) makes the
// original name stick instead of the random storage key.
export async function downloadDocumentFile(url, filename) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error('Échec du téléchargement');
  const blob = await resp.blob();
  const blobUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = blobUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(blobUrl);
}
