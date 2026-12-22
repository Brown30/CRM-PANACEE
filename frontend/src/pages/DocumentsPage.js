import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter
} from '@/components/ui/dialog';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue
} from '@/components/ui/select';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs';
import { ScrollArea } from '@/components/ui/scroll-area';
import {
  ArrowLeft, LogOut, Upload, Download, Share2, Trash2, FolderOpen, Image as ImageIcon,
  FileText, FileSpreadsheet, File as FileIcon, Search, Inbox, X, Users, ListTodo
} from 'lucide-react';
import { toast } from 'sonner';
import { relativeTimeFr } from '@/lib/tasks';
import { DOCUMENT_CATEGORIES, MAX_FILE_SIZE_BYTES, formatFileSize, fileKind } from '@/lib/documents';
import { uploadDocumentFile, getDocumentUrl } from '@/lib/documentsStorage';
import DocumentViewerDialog from '@/components/DocumentViewerDialog';

const EMPTY_UPLOAD = { files: [], name: '', category: DOCUMENT_CATEGORIES[0], note: '' };

const FILE_ICON = { image: ImageIcon, pdf: FileText, doc: FileText, sheet: FileSpreadsheet, other: FileIcon };
const FILE_ICON_COLOR = {
  image: 'text-fuchsia-500 bg-fuchsia-50', pdf: 'text-red-500 bg-red-50', doc: 'text-blue-500 bg-blue-50',
  sheet: 'text-emerald-500 bg-emerald-50', other: 'text-slate-500 bg-slate-100',
};

export default function DocumentsPage() {
  const navigate = useNavigate();
  const { api, user, logout, isAdmin, canManageTasks, markDocumentSharesSeen } = useAuth();
  const [documents, setDocuments] = useState([]);
  const [shares, setShares] = useState([]);
  const [taskDocs, setTaskDocs] = useState([]);
  const [users, setUsers] = useState([]);
  const [viewingDoc, setViewingDoc] = useState(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [sharedSearch, setSharedSearch] = useState('');

  const [showUpload, setShowUpload] = useState(false);
  const [uploadForm, setUploadForm] = useState(EMPTY_UPLOAD);
  const [uploading, setUploading] = useState(false);

  const [sharingDoc, setSharingDoc] = useState(null);
  const [shareSelectedIds, setShareSelectedIds] = useState(new Set());
  const [shareNote, setShareNote] = useState('');
  const [sharing, setSharing] = useState(false);

  const [deletingDoc, setDeletingDoc] = useState(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      // The admin library (upload + "Tous les documents") is manager-only —
      // a regular employee or the Directeur Pédagogique only ever sees
      // what's been shared with them, never the whole pool.
      const [docsRes, sharesRes, usersRes, taskAttRes] = await Promise.all([
        canManageTasks ? api.get('/documents') : Promise.resolve({ data: { documents: [] } }),
        api.get('/document-shares', { params: { shared_with: user.id } }),
        canManageTasks ? api.get('/users') : Promise.resolve({ data: { users: [] } }),
        // Every task's own private upload, across every task — an ADM
        // shouldn't have to open each task individually to find what's
        // been submitted; it all lands here too, next to what's shared.
        canManageTasks ? api.get('/task-attachments') : Promise.resolve({ data: { attachments: [] } }),
      ]);
      setDocuments(docsRes.data.documents || []);
      setShares(sharesRes.data.shares || []);
      setTaskDocs((taskAttRes.data.attachments || []).filter(a => a.documents?.scope === 'task'));
      // Anyone can be a share recipient now — the whole point is that a
      // document can be handed to a specific person (e.g. the Directeur
      // Pédagogique) without putting it in the manager-only library.
      setUsers((usersRes.data.users || []).filter(u => u.active !== false && u.id !== user.id));
    } catch (err) { toast.error(err.message || 'Erreur de chargement'); }
    setLoading(false);
  }, [api, user, canManageTasks]);

  useEffect(() => { fetchData(); }, [fetchData]);
  // Opening Documents at all is what "seeing" a new share means — clears the
  // badge shown everywhere else in the app, same as Productivité.
  useEffect(() => { markDocumentSharesSeen(); }, [markDocumentSharesSeen]);

  const filteredDocuments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter(d =>
      (categoryFilter === 'all' || d.category === categoryFilter) &&
      (!q || d.name.toLowerCase().includes(q))
    );
  }, [documents, search, categoryFilter]);

  // "Partagés avec moi" combines two different origins — a document someone
  // deliberately shared, and a document someone uploaded to one of their own
  // tasks (scope 'task') — into one inbox sorted by recency, each row tagged
  // so it still reads clearly which one it is.
  const inboxEntries = useMemo(() => {
    const entries = [
      ...shares.map(s => ({ kind: 'share', id: s.id, doc: s.documents, created_at: s.created_at, share: s })),
      ...taskDocs.map(a => ({ kind: 'task', id: a.id, doc: a.documents, created_at: a.created_at, attachment: a })),
    ].filter(e => e.doc);
    entries.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    const q = sharedSearch.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(e =>
      e.doc.name.toLowerCase().includes(q) ||
      (e.kind === 'share' && e.share.shared_by_name?.toLowerCase().includes(q)) ||
      (e.kind === 'task' && (e.attachment.task?.title?.toLowerCase().includes(q) || e.attachment.task?.assigned_to_name?.toLowerCase().includes(q)))
    );
  }, [shares, taskDocs, sharedSearch]);

  const closeUploadDialog = () => { setShowUpload(false); setUploadForm(EMPTY_UPLOAD); };

  const handleFileChange = (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const tooBig = files.find(f => f.size > MAX_FILE_SIZE_BYTES);
    if (tooBig) {
      toast.error(`"${tooBig.name}" est trop volumineux (max ${formatFileSize(MAX_FILE_SIZE_BYTES)})`);
      e.target.value = '';
      return;
    }
    // The "Nom" field only makes sense for a single file — picking several
    // at once just uses each file's own name instead.
    setUploadForm(prev => ({ ...prev, files, name: files.length === 1 ? (prev.name || files[0].name) : '' }));
  };

  const handleUpload = async () => {
    if (!uploadForm.files.length) { toast.error('Choisissez au moins un fichier'); return; }
    if (uploadForm.files.length === 1 && !uploadForm.name.trim()) { toast.error('Nom requis'); return; }
    setUploading(true);
    try {
      for (const file of uploadForm.files) {
        const storagePath = await uploadDocumentFile(file);
        await api.post('/documents', {
          name: uploadForm.files.length === 1 ? uploadForm.name.trim() : file.name,
          storage_path: storagePath,
          mime_type: file.type || null,
          size_bytes: file.size,
          category: uploadForm.category || null,
          note: uploadForm.note.trim() || null,
          uploaded_by: user.id,
          uploaded_by_name: user.name,
          scope: 'library',
        });
      }
      toast.success(uploadForm.files.length > 1 ? `${uploadForm.files.length} documents ajoutés` : 'Document ajouté');
      closeUploadDialog();
      fetchData();
    } catch (err) { toast.error(err.message || 'Erreur lors du téléversement'); }
    setUploading(false);
  };

  const handleView = (doc) => setViewingDoc(doc);
  const viewingUrl = viewingDoc ? getDocumentUrl(viewingDoc.storage_path) : null;

  const openShareDialog = (doc) => { setSharingDoc(doc); setShareSelectedIds(new Set()); setShareNote(''); };

  const toggleShareRecipient = (id) => {
    setShareSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleShare = async () => {
    if (!shareSelectedIds.size) { toast.error('Choisissez au moins une personne'); return; }
    setSharing(true);
    try {
      const recipients = users.filter(u => shareSelectedIds.has(u.id)).map(u => ({ id: u.id, name: u.name }));
      await api.post('/document-shares', {
        document_id: sharingDoc.id, recipients, note: shareNote.trim() || null,
        shared_by: user.id, shared_by_name: user.name,
      });
      toast.success(recipients.length > 1 ? 'Document partagé' : `Partagé avec ${recipients[0].name}`);
      setSharingDoc(null);
    } catch (err) { toast.error(err.message || 'Erreur'); }
    setSharing(false);
  };

  const handleDeleteDoc = async () => {
    const doc = deletingDoc;
    setDeletingDoc(null);
    try {
      await api.delete(`/documents/${doc.id}`);
      toast.success('Document supprimé');
      fetchData();
    } catch (err) { toast.error(err.message || 'Erreur'); }
  };

  const handleRemoveShare = async (share) => {
    try {
      await api.delete(`/document-shares/${share.id}`);
      setShares(prev => prev.filter(s => s.id !== share.id));
    } catch (err) { toast.error(err.message || 'Erreur'); }
  };

  const canDelete = (doc) => isAdmin || doc.uploaded_by === user.id;

  const renderDocumentCard = (doc) => {
    const kind = fileKind(doc.mime_type);
    const Icon = FILE_ICON[kind];
    return (
      <div key={doc.id} className="bg-white rounded-2xl border border-slate-200/60 shadow-sm p-4" data-testid={`document-row-${doc.id}`}>
        <div className="flex items-start gap-3">
          <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${FILE_ICON_COLOR[kind]}`}>
            <Icon className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-slate-800 break-words" style={{ fontFamily: "'Outfit', sans-serif" }}>{doc.name}</p>
            <div className="flex items-center gap-2 mt-1 flex-wrap">
              {doc.category && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-sky-50 text-sky-700">{doc.category}</span>}
              <span className="text-xs text-slate-400">{formatFileSize(doc.size_bytes)}</span>
            </div>
            {doc.note && <p className="text-sm text-slate-500 mt-1.5 italic">"{doc.note}"</p>}
            <p className="text-xs text-slate-400 mt-2">
              Ajouté {relativeTimeFr(doc.created_at)}{doc.uploaded_by_name ? ` par ${doc.uploaded_by_name}` : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 mt-3">
          <Button size="sm" variant="outline" className="h-8 text-xs rounded-lg flex-1" onClick={() => handleView(doc)} data-testid={`download-btn-${doc.id}`}>
            <Download className="w-3.5 h-3.5 mr-1" /> Ouvrir
          </Button>
          <Button size="sm" variant="outline" className="h-8 text-xs rounded-lg flex-1" onClick={() => openShareDialog(doc)} data-testid={`share-btn-${doc.id}`}>
            <Share2 className="w-3.5 h-3.5 mr-1" /> Partager
          </Button>
          {canDelete(doc) && (
            <button onClick={() => setDeletingDoc(doc)} className="text-slate-400 hover:text-red-600 p-2 rounded-lg hover:bg-slate-100 shrink-0" title="Supprimer" data-testid={`delete-doc-btn-${doc.id}`}>
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="w-8 h-8 border-3 border-sky-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50" data-testid="documents-page">
      <header className="sticky top-0 z-30 bg-gradient-to-r from-sky-600 to-cyan-600 shadow-sm">
        <div className="max-w-2xl mx-auto px-4 md:px-6 py-4 flex items-center justify-between">
          <button onClick={() => navigate('/taches')} className="flex items-center gap-1 text-sm text-sky-100 hover:text-white transition-colors">
            <ArrowLeft className="w-4 h-4" /> Productivité
          </button>
          <h1 className="font-bold text-white flex items-center gap-1.5 text-base" style={{ fontFamily: "'Outfit', sans-serif" }}>
            <FolderOpen className="w-4 h-4" /> Documents
          </h1>
          <Button variant="ghost" size="icon" onClick={() => { logout(); navigate('/login'); }} className="text-sky-100 hover:text-white hover:bg-white/10 h-9 w-9">
            <LogOut className="w-4 h-4" />
          </Button>
        </div>
      </header>

      <div className="max-w-2xl mx-auto p-4 md:p-6 space-y-4">
        {canManageTasks && (
          <Button onClick={() => setShowUpload(true)} className="w-full h-11 rounded-2xl flex items-center justify-center gap-2 bg-gradient-to-r from-sky-600 to-cyan-600 hover:from-sky-700 hover:to-cyan-700 text-white font-semibold shadow-md" data-testid="document-upload-btn">
            <Upload className="w-4 h-4" /> Téléverser un document
          </Button>
        )}

        <Tabs defaultValue={canManageTasks ? 'all' : 'shared'}>
          <TabsList className={`grid w-full ${canManageTasks ? 'grid-cols-2' : 'grid-cols-1'}`}>
            {canManageTasks && <TabsTrigger value="all" data-testid="documents-tab-all">Tous les documents</TabsTrigger>}
            <TabsTrigger value="shared" data-testid="documents-tab-shared">
              Partagés avec moi {inboxEntries.length > 0 && <span className="ml-1.5 text-xs font-semibold text-sky-600 bg-sky-50 px-1.5 py-0.5 rounded-full">{inboxEntries.length}</span>}
            </TabsTrigger>
          </TabsList>

          {canManageTasks && (
          <TabsContent value="all" className="space-y-3 mt-4">
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Rechercher un document..." className="input-field pl-9" data-testid="documents-search" />
              </div>
              <Select value={categoryFilter} onValueChange={setCategoryFilter}>
                <SelectTrigger className="input-field w-40 shrink-0"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Toutes catégories</SelectItem>
                  {DOCUMENT_CATEGORIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>

            {filteredDocuments.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm p-8 text-center">
                <p className="text-sm text-slate-400">Aucun document</p>
              </div>
            ) : (
              <div className="space-y-2.5">{filteredDocuments.map(renderDocumentCard)}</div>
            )}
          </TabsContent>
          )}

          <TabsContent value="shared" className="space-y-2.5 mt-4">
            {(shares.length > 0 || taskDocs.length > 0) && (
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <Input
                  value={sharedSearch}
                  onChange={e => setSharedSearch(e.target.value)}
                  placeholder="Rechercher par document, tâche ou personne..."
                  className="input-field pl-9"
                  data-testid="documents-shared-search"
                />
              </div>
            )}

            {inboxEntries.length === 0 ? (
              <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm p-8 text-center">
                <Inbox className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                <p className="text-sm text-slate-400">
                  {shares.length === 0 && taskDocs.length === 0 ? "Rien n'a encore été partagé avec vous" : 'Aucun résultat'}
                </p>
              </div>
            ) : (
              inboxEntries.map(entry => {
                const doc = entry.doc;
                const kind = fileKind(doc.mime_type);
                const Icon = FILE_ICON[kind];
                return (
                  <div key={`${entry.kind}-${entry.id}`} className="bg-white rounded-2xl border border-slate-200/60 shadow-sm p-4" data-testid={`inbox-row-${entry.id}`}>
                    <div className="flex items-start gap-3">
                      <div className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${FILE_ICON_COLOR[kind]}`}>
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold text-slate-800 break-words" style={{ fontFamily: "'Outfit', sans-serif" }}>{doc.name}</p>
                        {entry.kind === 'share' ? (
                          <p className="text-xs text-slate-400 mt-1">
                            Partagé {relativeTimeFr(entry.created_at)} par {entry.share.shared_by_name || 'quelqu\'un'}
                          </p>
                        ) : (
                          <p className="text-xs text-slate-400 mt-1 flex items-center gap-1 flex-wrap">
                            <ListTodo className="w-3 h-3 shrink-0" />
                            Ajouté {relativeTimeFr(entry.created_at)} dans la tâche "{entry.attachment.task?.title || '—'}"
                            {entry.attachment.task?.assigned_to_name ? ` (${entry.attachment.task.assigned_to_name})` : ''}
                          </p>
                        )}
                        {entry.kind === 'share' && entry.share.note && <p className="text-sm text-slate-500 mt-1.5 italic">"{entry.share.note}"</p>}
                      </div>
                      {entry.kind === 'share' && (
                        <button onClick={() => handleRemoveShare(entry.share)} className="text-slate-300 hover:text-red-500 p-1 shrink-0" title="Retirer de ma liste" data-testid={`remove-share-btn-${entry.id}`}>
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-2 mt-3">
                      <Button size="sm" variant="outline" className="h-8 text-xs rounded-lg flex-1" onClick={() => handleView(doc)} data-testid={`download-shared-btn-${entry.id}`}>
                        <Download className="w-3.5 h-3.5 mr-1" /> Ouvrir
                      </Button>
                      {entry.kind === 'task' && entry.attachment.task_id && (
                        <Button size="sm" variant="outline" className="h-8 text-xs rounded-lg flex-1" onClick={() => navigate(`/taches?task=${entry.attachment.task_id}`)} data-testid={`goto-task-btn-${entry.id}`}>
                          <ListTodo className="w-3.5 h-3.5 mr-1" /> Voir la tâche
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </TabsContent>
        </Tabs>
      </div>

      {/* Téléversement */}
      <Dialog open={showUpload} onOpenChange={(open) => { if (!open) closeUploadDialog(); }}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Téléverser un document</DialogTitle>
            <DialogDescription>Visible par toute l'équipe dans "Tous les documents"</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs font-semibold text-slate-500">Fichier(s)</Label>
              <Input type="file" multiple onChange={handleFileChange} className="input-field mt-1" data-testid="document-file-input" />
              {uploadForm.files.length > 1 && (
                <ul className="text-xs text-slate-500 mt-1.5 space-y-0.5 list-disc list-inside">
                  {uploadForm.files.map((f, i) => <li key={i} className="truncate">{f.name}</li>)}
                </ul>
              )}
            </div>
            {uploadForm.files.length <= 1 && (
              <div>
                <Label className="text-xs font-semibold text-slate-500">Nom</Label>
                <Input value={uploadForm.name} onChange={e => setUploadForm({ ...uploadForm, name: e.target.value })} className="input-field mt-1" placeholder="Ex: Contrat Jean Renaud" />
              </div>
            )}
            <div>
              <Label className="text-xs font-semibold text-slate-500">Catégorie</Label>
              <Select value={uploadForm.category} onValueChange={v => setUploadForm({ ...uploadForm, category: v })}>
                <SelectTrigger className="input-field mt-1"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {DOCUMENT_CATEGORIES.map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div>
              <Label className="text-xs font-semibold text-slate-500">Note (optionnel)</Label>
              <Textarea value={uploadForm.note} onChange={e => setUploadForm({ ...uploadForm, note: e.target.value })} className="input-field mt-1" rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={handleUpload} disabled={uploading} className="btn-primary w-full" data-testid="document-upload-submit">
              {uploading ? 'Téléversement...' : uploadForm.files.length > 1 ? `Ajouter ${uploadForm.files.length} documents` : 'Ajouter le document'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Partage */}
      <Dialog open={!!sharingDoc} onOpenChange={(open) => !open && setSharingDoc(null)}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Partager "{sharingDoc?.name}"</DialogTitle>
            <DialogDescription>La personne verra ce document dans "Partagés avec moi", avec une notification</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs font-semibold text-slate-500 flex items-center gap-1.5 mb-1.5"><Users className="w-3.5 h-3.5" /> Partager avec</Label>
              <ScrollArea className="max-h-56 border border-slate-200 rounded-xl">
                <div className="p-1.5">
                  {users.map(u => {
                    const checked = shareSelectedIds.has(u.id);
                    return (
                      <button
                        key={u.id}
                        onClick={() => toggleShareRecipient(u.id)}
                        data-testid={`share-recipient-${u.id}`}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-left transition-colors ${checked ? 'bg-sky-50/70' : 'hover:bg-slate-50'}`}
                      >
                        <span className={`flex-1 text-sm ${checked ? 'text-slate-800 font-medium' : 'text-slate-500'}`}>{u.name}</span>
                        <Checkbox checked={checked} onCheckedChange={() => toggleShareRecipient(u.id)} />
                      </button>
                    );
                  })}
                </div>
              </ScrollArea>
            </div>
            <div>
              <Label className="text-xs font-semibold text-slate-500">Note (optionnel)</Label>
              <Textarea value={shareNote} onChange={e => setShareNote(e.target.value)} className="input-field mt-1" rows={2} placeholder="Ex: Voici le contrat signé" />
            </div>
          </div>
          <DialogFooter>
            <Button onClick={handleShare} disabled={sharing} className="btn-primary w-full" data-testid="document-share-submit">
              {sharing ? 'Partage...' : 'Partager'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Suppression */}
      <Dialog open={!!deletingDoc} onOpenChange={(open) => !open && setDeletingDoc(null)}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <div className="w-11 h-11 rounded-full bg-red-50 flex items-center justify-center mb-2">
              <Trash2 className="w-5 h-5 text-red-600" />
            </div>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Supprimer ce document ?</DialogTitle>
            <DialogDescription>"{deletingDoc?.name}" sera définitivement supprimé, y compris pour les personnes à qui il a été partagé.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex gap-2 sm:gap-2">
            <Button variant="outline" className="flex-1 rounded-xl" onClick={() => setDeletingDoc(null)}>Annuler</Button>
            <Button className="flex-1 rounded-xl bg-red-600 hover:bg-red-700" onClick={handleDeleteDoc} data-testid="confirm-delete-document-btn">
              Oui, supprimer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DocumentViewerDialog doc={viewingDoc} url={viewingUrl} open={!!viewingDoc} onOpenChange={(open) => !open && setViewingDoc(null)} />
    </div>
  );
}
