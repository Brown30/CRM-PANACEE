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
