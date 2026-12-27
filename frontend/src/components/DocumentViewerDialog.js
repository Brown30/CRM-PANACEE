import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { ExternalLink, Download } from 'lucide-react';
import { toast } from 'sonner';
import { fileKind } from '@/lib/documents';
import { downloadDocumentFile } from '@/lib/documentsStorage';

// A single in-app viewer reused by the Documents library, "Partagés avec
// moi" and task attachments — opening a document should mean reading it
// right here, not an automatic download. PDFs and images render inline;
// anything else (Word, Excel...) has no in-browser renderer available, so
// it falls back to opening in a new tab.
export default function DocumentViewerDialog({ doc, url, open, onOpenChange }) {
  if (!doc) return null;
  const kind = fileKind(doc.mime_type);
  const canPreview = kind === 'pdf' || kind === 'image';

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl rounded-2xl h-[85vh] flex flex-col p-0 gap-0 overflow-hidden">
        <DialogHeader className="p-4 pb-3 shrink-0 border-b border-slate-100">
          <DialogTitle className="break-words pr-6 text-base" style={{ fontFamily: "'Outfit', sans-serif" }}>{doc.name}</DialogTitle>
        </DialogHeader>
        <div className="flex-1 min-h-0 bg-slate-100">
          {kind === 'pdf' && url && (
            <iframe src={url} title={doc.name} className="w-full h-full border-0" />
          )}
          {kind === 'image' && url && (
            <div className="w-full h-full flex items-center justify-center overflow-auto p-3">
              <img src={url} alt={doc.name} className="max-w-full max-h-full object-contain rounded-lg" />
            </div>
          )}
          {!canPreview && (
            <div className="w-full h-full flex flex-col items-center justify-center gap-2 p-6 text-center">
              <p className="text-sm text-slate-500">Aperçu non disponible pour ce type de fichier.</p>
              <p className="text-xs text-slate-400">Ouvrez-le dans un nouvel onglet pour le lire.</p>
            </div>
          )}
        </div>
        <div className="p-3 border-t border-slate-100 shrink-0 flex gap-2">
          <Button asChild variant="outline" className="flex-1 h-10 rounded-xl text-xs">
            <a href={url} target="_blank" rel="noopener noreferrer" data-testid="viewer-open-new-tab">
              <ExternalLink className="w-3.5 h-3.5 mr-1.5" /> Nouvel onglet
            </a>
          </Button>
          <Button
            variant="outline"
            className="flex-1 h-10 rounded-xl text-xs"
            onClick={() => downloadDocumentFile(url, doc.name).catch(() => toast.error('Échec du téléchargement'))}
            data-testid="viewer-download"
          >
            <Download className="w-3.5 h-3.5 mr-1.5" /> Télécharger
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
