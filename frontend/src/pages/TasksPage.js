import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import {
  ArrowLeft, LogOut, Plus, CheckCircle2, Clock, AlertTriangle, Users, Gauge,
  CalendarClock, MessageCircleQuestion, ShieldCheck, ImageDown, ListTodo, CheckCheck, BarChart3,
  ChevronDown, ChevronLeft, ChevronRight, Pencil, Trash2, Paperclip, X, Upload, FolderOpen, Eye, EyeOff, Link2
} from 'lucide-react';
import { toast } from 'sonner';
import { formatDateFr } from '@/lib/finance';
import {
  computeProductivityScore, getProductivityTier, isTaskOverdue, wasCompletedOnTime, TASK_STATUS_LABEL,
  relativeTimeFr, getWeekRange
} from '@/lib/tasks';
import { buildTaskListReminderImage } from '@/lib/taskReminderImage';
import { shareOrDownloadDataUrl } from '@/lib/paymentsTableExport';
import { MAX_FILE_SIZE_BYTES, formatFileSize } from '@/lib/documents';
import DocumentNotificationBadge from '@/components/DocumentNotificationBadge';
import DocumentViewerDialog from '@/components/DocumentViewerDialog';
import { uploadDocumentFile, getDocumentUrl } from '@/lib/documentsStorage';

const EMPTY_FORM = { title: '', description: '', assigned_to: '', due_date: '', due_time: '' };
// Not real people to assign work to — the institution's own placeholder
// account, and someone no longer on the team.
const HIDDEN_FROM_ASSIGNEE_LIST = ['panacée éducation', 'peterson'];

// One fixed, distinct color per person's name tag — assigned by position in
// the (stable, alphabetical) people list, so two different people on screen
// together never share a color, and a given person's tag looks the same
// every time.
const TAG_PALETTE = [
  { bg: '#DBEAFE', text: '#1D4ED8' },
  { bg: '#FCE7F3', text: '#BE185D' },
  { bg: '#D1FAE5', text: '#047857' },
  { bg: '#FEF3C7', text: '#B45309' },
  { bg: '#EDE9FE', text: '#6D28D9' },
  { bg: '#FFE4E6', text: '#BE123C' },
  { bg: '#CFFAFE', text: '#0E7490' },
  { bg: '#FFEDD5', text: '#C2410C' },
  { bg: '#E0E7FF', text: '#4338CA' },
  { bg: '#ECFCCB', text: '#4D7C0F' },
  { bg: '#FAE8FF', text: '#A21CAF' },
  { bg: '#E2E8F0', text: '#334155' },
];

export default function TasksPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { api, user, logout, canManageTasks, markTasksSeen } = useAuth();
  const [tasks, setTasks] = useState([]);
  const [users, setUsers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  // null while creating a new task; the task's id while editing an existing
  // one (same dialog, reused).
  const [editingTaskId, setEditingTaskId] = useState(null);
  // A delete needs its own explicit confirmation, same reasoning as marking
  // a task done — not something a stray tap should be able to do.
  const [deletingTask, setDeletingTask] = useState(null);
  // Same reasoning as deleting a task — a stray tap on an attachment's ✕
  // shouldn't remove it (or, for a task-scoped one, delete it outright)
  // without an explicit "yes, really".
  const [deletingAttachment, setDeletingAttachment] = useState(null);
  // When approving, lets the manager correct the completion time instead of
  // trusting whatever the assignee self-reported.
  const [approving, setApproving] = useState(null);
  const [approvalTime, setApprovalTime] = useState('');
  // Finishing a task needs an intentional second tap, not a single slip —
  // this holds which task that confirmation dialog is currently open for.
  const [confirmingDone, setConfirmingDone] = useState(null);
  // Managers see everyone in one list by default and narrow it down by
  // deselecting people — null means "not initialized yet" (before the
  // people list has loaded), distinct from an empty Set (nobody selected).
  const [selectedIds, setSelectedIds] = useState(null);
  // A link copied to a task (?task=<id>) scrolls to and briefly highlights
  // that card once the list has loaded — tried only once per page load, so
  // later refetches (editing, approving...) never re-trigger the scroll.
  const [highlightedTaskId, setHighlightedTaskId] = useState(null);
  const triedLinkScrollRef = useRef(false);
  // Lets a manager jump straight to one person instead of scrolling past
  // everyone else's tasks to find theirs.
  const [personSearch, setPersonSearch] = useState('');
  // Which status section(s) to show — 'all' keeps today's behavior
  // (everything stacked), picking one hides the rest so a manager doesn't
  // have to scroll past sections they're not interested in right now.
  const [statusFilter, setStatusFilter] = useState('all');
  // Which week the "Rapport" above refers to — 0 is the current week,
  // navigated with the ‹ › arrows. Purely a display/report concern until
  // weekFilterOn is turned on.
  const [weekOffset, setWeekOffset] = useState(0);
  // Whether the task lists below are actually restricted to that week (by
  // due date) — off by default so browsing the full list still works
  // exactly as before; tapping a report number turns it on.
  const [weekFilterOn, setWeekFilterOn] = useState(false);
  // Attaching a document to a task — pulls from the shared Documents module
  // instead of duplicating storage, and lets the person upload a brand new
  // file straight from here too.
  const [documents, setDocuments] = useState([]);
  const [attachments, setAttachments] = useState([]);
  const [attachingTask, setAttachingTask] = useState(null);
  const [attachDocId, setAttachDocId] = useState('');
  const [attachUploading, setAttachUploading] = useState(false);
  // { dataUrl, filename } of a generated reminder image awaiting the
  // manager's go-ahead — building it never saves anything by itself.
  const [imagePreview, setImagePreview] = useState(null);
  // A person's own task shows as a closed box (no title, no content) until
  // they tap it open — this holds which one is currently open in full.
  const [openedTask, setOpenedTask] = useState(null);
  // The attachment currently open in the in-app viewer (read without a
  // forced download), { doc, url } shaped like DocumentViewerDialog wants.
  const [viewingAttachment, setViewingAttachment] = useState(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const { data } = await api.get('/tasks', canManageTasks ? {} : { params: { assigned_to: user.id } });
      setTasks(data.tasks || []);
    } catch (err) { toast.error(err.message || 'Erreur chargement des tâches'); }
    if (canManageTasks) {
      try {
        const { data } = await api.get('/users');
        const list = (data.users || [])
          .filter(u => u.active !== false)
          .filter(u => !HIDDEN_FROM_ASSIGNEE_LIST.includes((u.name || '').trim().toLowerCase()));
        setUsers(list);
        setSelectedIds(prev => prev || new Set(list.map(u => u.id)));
      } catch (err) { toast.error(err.message || 'Erreur chargement des utilisateurs'); }
    }
    try {
      // The admin document library is only ever fetched for managers — a
      // regular employee has no business receiving that whole list just to
      // render the "attach" dialog on their own task. Attachments themselves
      // are scoped the same way /tasks already is: a manager sees everyone's,
      // anyone else only ever their own.
      const [docsRes, attRes] = await Promise.all([
        canManageTasks ? api.get('/documents') : Promise.resolve({ data: { documents: [] } }),
        api.get('/task-attachments', canManageTasks ? {} : { params: { assigned_to: user.id } })
      ]);
      setDocuments(docsRes.data.documents || []);
      setAttachments(attRes.data.attachments || []);
    } catch { /* attachments are a bonus, never worth blocking the task list for */ }
    setLoading(false);
  }, [api, user, canManageTasks]);

  useEffect(() => { fetchData(); }, [fetchData]);
  // Actually opening this page is what "seeing" new tasks means — clears
  // the badge shown everywhere else in the app.
  useEffect(() => { markTasksSeen(); }, [markTasksSeen]);

  useEffect(() => {
    if (triedLinkScrollRef.current || loading) return;
    const targetId = searchParams.get('task');
    if (!targetId) return;
    triedLinkScrollRef.current = true;
    const target = tasks.find(t => t.id === targetId);
    if (target) {
      // A link to your own task opens it straight away (a closed box has
      // nothing to scroll to) — a manager's link to someone else's task is
      // already readable on the card, so it just scrolls/highlights.
      if (target.assigned_to === user.id) {
        openTaskDetail(target);
      } else {
        setHighlightedTaskId(targetId);
        setTimeout(() => document.getElementById(`task-${targetId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 100);
        setTimeout(() => setHighlightedTaskId(null), 4000);
      }
    } else {
      toast.error("Tâche introuvable ou vous n'y avez pas accès");
    }
    setSearchParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasks, loading, searchParams, setSearchParams]);

  const togglePerson = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const myTasks = useMemo(
    () => tasks.filter(t => t.assigned_to === user.id).sort((a, b) => (a.due_date || '9999') < (b.due_date || '9999') ? -1 : 1),
    [tasks, user.id]
  );
  const myScore = useMemo(() => computeProductivityScore(myTasks), [myTasks]);
  const myTier = getProductivityTier(myScore);

  const pendingApproval = useMemo(
    () => tasks.filter(t => t.status === 'completed_pending_approval').sort((a, b) => new Date(a.self_completed_at) - new Date(b.self_completed_at)),
    [tasks]
  );

  const userName = (id) => users.find(u => u.id === id)?.name || (id === user.id ? user.name : 'N/A');

  const tagColorByUserId = useMemo(() => {
    const sorted = [...users].sort((a, b) => a.name.localeCompare(b.name));
    return Object.fromEntries(sorted.map((u, i) => [u.id, TAG_PALETTE[i % TAG_PALETTE.length]]));
  }, [users]);

  // Less frequently assigned, but important enough to always be reachable
  // right away instead of scrolling past everyone else first.
  const PINNED_TO_TOP = ['jeannet dacius', 'maëva'];
  const filteredPopoverUsers = useMemo(() => {
    const q = personSearch.trim().toLowerCase();
    const list = !q ? users : users.filter(u => u.name.toLowerCase().includes(q));
    return [...list].sort((a, b) => {
      const aPin = PINNED_TO_TOP.indexOf((a.name || '').trim().toLowerCase());
      const bPin = PINNED_TO_TOP.indexOf((b.name || '').trim().toLowerCase());
      if (aPin === -1 && bPin === -1) return 0;
      if (aPin === -1) return 1;
      if (bPin === -1) return -1;
      return aPin - bPin;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [users, personSearch]);

  const attachmentsByTask = useMemo(() => {
    const map = {};
    attachments.forEach(a => {
      if (!map[a.task_id]) map[a.task_id] = [];
      map[a.task_id].push(a);
    });
    return map;
  }, [attachments]);

  const openAttachDialog = (task) => { setAttachingTask(task); setAttachDocId(''); };

  const viewAttachment = (a) => {
    if (!a.documents) return;
    setViewingAttachment({ doc: a.documents, url: getDocumentUrl(a.documents.storage_path) });
  };

  const handleAttachExisting = async () => {
    if (!attachDocId) { toast.error('Choisissez un document'); return; }
    try {
      await api.post('/task-attachments', { task_id: attachingTask.id, document_id: attachDocId });
      toast.success('Document joint');
      setAttachDocId('');
      fetchData();
    } catch (err) { toast.error(err.message || 'Erreur'); }
  };

  const handleAttachUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const tooBig = files.find(f => f.size > MAX_FILE_SIZE_BYTES);
    if (tooBig) { toast.error(`"${tooBig.name}" est trop volumineux (max ${formatFileSize(MAX_FILE_SIZE_BYTES)})`); e.target.value = ''; return; }
    setAttachUploading(true);
    try {
      for (const file of files) {
        const storagePath = await uploadDocumentFile(file);
        // scope: 'task' keeps this out of the admin document library and out
        // of every other task's "choisir un document existant" picker — it's
        // this task's own submission, private to it.
        const { data } = await api.post('/documents', {
          name: file.name, storage_path: storagePath, mime_type: file.type || null, size_bytes: file.size,
          category: 'Autre', uploaded_by: user.id, uploaded_by_name: user.name,
          scope: 'task', task_id: attachingTask.id,
        });
        await api.post('/task-attachments', { task_id: attachingTask.id, document_id: data.document.id });
      }
      toast.success(files.length > 1 ? `${files.length} documents téléversés et joints` : 'Document téléversé et joint');
      fetchData();
    } catch (err) { toast.error(err.message || 'Erreur lors du téléversement'); }
    setAttachUploading(false);
    e.target.value = '';
  };

  // A 'task'-scoped document is this task's own private upload — removing
  // it deletes the document itself (which cascades and removes the join
  // row too), not just the link. A 'library' document was only ever linked
  // here from the admin library, so removing it just unlinks it, the
  // library copy stays untouched.
  const handleRemoveAttachment = async (attachment) => {
    try {
      if (attachment.documents?.scope === 'task') {
        await api.delete(`/documents/${attachment.document_id}`);
      } else {
        await api.delete(`/task-attachments/${attachment.id}`);
      }
      fetchData();
    } catch (err) { toast.error(err.message || 'Erreur'); }
  };

  // Lets a manager detach a task's own private document without losing it —
  // moves it into the shared library instead of deleting it (so deleting
  // the task afterward, which cascades onto a task-scoped document, no
  // longer takes the file down with it), rather than duplicating it.
  const handleKeepInLibrary = async (attachment) => {
    try {
      await api.put(`/documents/${attachment.document_id}`, { scope: 'library', task_id: null });
      await api.delete(`/task-attachments/${attachment.id}`);
      toast.success('Document déplacé vers la bibliothèque');
      fetchData();
    } catch (err) { toast.error(err.message || 'Erreur'); }
  };

  const scoreByUser = useMemo(() => {
    if (!canManageTasks) return [];
    return users.map(u => {
      const uTasks = tasks.filter(t => t.assigned_to === u.id);
      return { id: u.id, name: u.name, score: computeProductivityScore(uTasks) };
    }).filter(r => r.score !== null).sort((a, b) => a.score - b.score);
  }, [users, tasks, canManageTasks]);

  const closeCreateDialog = () => {
    setShowCreate(false);
    setEditingTaskId(null);
    setForm(EMPTY_FORM);
  };

  const openEdit = (task) => {
    setEditingTaskId(task.id);
    setForm({
      title: task.title || '',
      description: task.description || '',
      assigned_to: task.assigned_to || '',
      due_date: task.due_date || '',
      due_time: task.due_time || '',
    });
    setShowCreate(true);
  };

  const handleCreate = async () => {
    if (!form.title.trim() || !form.assigned_to) { toast.error('Tâche et responsable requis'); return; }
    setSaving(true);
    try {
      const assignee = users.find(u => u.id === form.assigned_to);
      const payload = {
        title: form.title.trim(),
        description: form.description.trim() || null,
        assigned_to: form.assigned_to,
        assigned_to_name: assignee?.name || null,
        due_date: form.due_date || null,
        due_time: form.due_date ? (form.due_time || null) : null,
      };
      if (editingTaskId) {
        await api.put(`/tasks/${editingTaskId}`, payload);
        toast.success('Tâche modifiée');
      } else {
        await api.post('/tasks', { ...payload, created_by: user.id, created_by_name: user.name });
        toast.success('Tâche créée');
      }
      closeCreateDialog();
      fetchData();
    } catch (err) { toast.error(err.message || 'Erreur'); }
    setSaving(false);
  };

  const handleDelete = async () => {
    const task = deletingTask;
    setDeletingTask(null);
    try {
      await api.delete(`/tasks/${task.id}`);
      toast.success('Tâche supprimée');
      fetchData();
    } catch (err) { toast.error(err.message || 'Erreur'); }
  };

  const handleConfirmDone = async () => {
    const task = confirmingDone;
    setConfirmingDone(null);
    try {
      await api.put(`/tasks/${task.id}`, { status: 'completed_pending_approval', self_completed_at: new Date().toISOString() });
      toast.success('Marquée comme terminée, en attente de validation');
      fetchData();
    } catch (err) { toast.error(err.message || 'Erreur'); }
  };

  // Opening the instruction is the "read" event itself — recorded once,
  // optimistically, with no full reload (just this one card flips open).
  const handleRevealInstruction = async (task) => {
    if (task.read_at) return;
    const now = new Date().toISOString();
    setTasks(prev => prev.map(t => (t.id === task.id ? { ...t, read_at: now } : t)));
    try {
      await api.put(`/tasks/${task.id}`, { read_at: now });
    } catch (err) { toast.error(err.message || 'Erreur'); }
  };

  // Tapping a closed box open is the read event now, whether or not there's
  // a description — the box itself hid the title too, so there's no lighter
  // "just the description" reveal left to gate this on.
  const openTaskDetail = (task) => {
    setOpenedTask(task);
    handleRevealInstruction(task);
  };

  const handleCopyTaskLink = async (task) => {
    const url = `${window.location.origin}/taches?task=${task.id}`;
    try {
      await navigator.clipboard.writeText(url);
      toast.success('Lien copié');
    } catch {
      toast.error('Impossible de copier le lien');
    }
  };

  const openApproval = (task) => {
    setApproving(task);
    const d = task.self_completed_at ? new Date(task.self_completed_at) : new Date();
    const pad = (n) => String(n).padStart(2, '0');
    setApprovalTime(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`);
  };

  const handleApprove = async () => {
    try {
      await api.put(`/tasks/${approving.id}`, {
        status: 'approved',
        approved_completed_at: new Date(approvalTime).toISOString(),
        approved_by: user.id,
        approved_by_name: user.name,
        approved_at: new Date().toISOString(),
      });
      toast.success('Tâche approuvée');
      setApproving(null);
      fetchData();
    } catch (err) { toast.error(err.message || 'Erreur'); }
  };

  const handleReject = async (task) => {
    try {
      await api.put(`/tasks/${task.id}`, { status: 'pending', self_completed_at: null });
      toast.success("Renvoyée — pas encore vraiment terminée");
      fetchData();
    } catch (err) { toast.error(err.message || 'Erreur'); }
  };

  // Shared card renderer — used for "my" pending tasks, "my" finished tasks,
  // and (for managers) the team-wide pending list, with small per-context
  // tweaks (whose name to show, whether the "Terminé" button makes sense).
  const renderTaskCard = (t, { showAssignee = false, boxIndex } = {}) => {
    const overdue = isTaskOverdue(t);
    const waitingApproval = t.status === 'completed_pending_approval';
    const done = t.status === 'approved';
    const isMine = t.assigned_to === user.id;
    const colorClass = done ? 'bg-emerald-50/60 border-emerald-100' : overdue ? 'bg-red-50 border-red-200' : waitingApproval ? 'bg-amber-50 border-amber-200' : 'bg-white border-slate-200/60';
    const highlightClass = t.id === highlightedTaskId ? 'ring-2 ring-offset-2 ring-indigo-400' : '';

    // Your own task is a closed box — nothing readable (not even the title)
    // until you deliberately tap it open, which is the "read" event a
    // manager can then see. Someone else's task (a manager's view) stays
    // fully readable right on the card — they wrote it, nothing to hide.
    if (isMine) {
      return (
        <button
          key={t.id}
          id={`task-${t.id}`}
          type="button"
          onClick={() => openTaskDetail(t)}
          className={`w-full flex items-center justify-between gap-3 p-4 rounded-2xl border shadow-sm text-left transition-all hover:shadow-md ${colorClass} ${highlightClass}`}
          data-testid={`task-row-${t.id}`}
        >
          <span className="flex items-center gap-2 font-semibold text-slate-600" style={{ fontFamily: "'Outfit', sans-serif" }}>
            <ListTodo className="w-4 h-4 text-indigo-400 shrink-0" /> Tâche {boxIndex ?? ''}
          </span>
          <ChevronDown className="w-4 h-4 text-slate-300 shrink-0 -rotate-90" />
        </button>
      );
    }

    return (
      <div
        key={t.id}
        id={`task-${t.id}`}
        className={`rounded-2xl p-4 shadow-sm border transition-all ${colorClass} ${highlightClass}`}
        data-testid={`task-row-${t.id}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <p className={`font-semibold ${done ? 'text-emerald-800' : 'text-slate-800'}`} style={{ fontFamily: "'Outfit', sans-serif" }}>{t.title}</p>
              {done && <CheckCheck className="w-4 h-4 text-emerald-600 shrink-0" />}
            </div>
            {showAssignee && (
              <span
                className="inline-block text-xs font-semibold px-2 py-0.5 rounded-full mt-1"
                style={{
                  backgroundColor: (tagColorByUserId[t.assigned_to] || TAG_PALETTE[TAG_PALETTE.length - 1]).bg,
                  color: (tagColorByUserId[t.assigned_to] || TAG_PALETTE[TAG_PALETTE.length - 1]).text,
                }}
              >
                {t.assigned_to_name || userName(t.assigned_to)}
              </span>
            )}
            {t.description ? (
              <p className="text-sm text-slate-500 mt-1">{t.description}</p>
            ) : !done ? (
              <p className="text-xs text-slate-400 mt-1 flex items-center gap-1 italic">
                <MessageCircleQuestion className="w-3 h-3" /> Pas de description — contactez le responsable en cas de doute
              </p>
            ) : null}
            {t.due_date && (
              <p className={`text-xs mt-2 flex items-center gap-1 font-medium ${overdue ? 'text-red-600' : 'text-slate-500'}`}>
                {overdue ? <AlertTriangle className="w-3.5 h-3.5" /> : <CalendarClock className="w-3.5 h-3.5" />}
                Échéance : {formatDateFr(t.due_date)}{t.due_time && ` à ${t.due_time}`}
              </p>
            )}
            {(attachmentsByTask[t.id] || []).length > 0 && (
              <div className="flex items-center gap-1 mt-2 flex-wrap">
                {attachmentsByTask[t.id].map(a => (
                  <div key={a.id} className="inline-flex items-center gap-0.5">
                    <button
                      onClick={() => viewAttachment(a)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 bg-sky-50 px-2 py-1 rounded-full hover:bg-sky-100 max-w-[180px]"
                      data-testid={`task-attachment-${a.id}`}
                    >
                      <Paperclip className="w-3 h-3 shrink-0" /> <span className="truncate">{a.documents?.name || 'Document'}</span>
                    </button>
                    <button
                      onClick={() => setDeletingAttachment(a)}
                      className="text-slate-300 hover:text-red-500 p-1 shrink-0"
                      title="Supprimer ce document"
                      data-testid={`remove-attachment-inline-${a.id}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center gap-2 mt-2 text-xs text-slate-400 flex-wrap">
              <span className="px-2 py-0.5 rounded-full bg-slate-100">{TASK_STATUS_LABEL[t.status]}</span>
              <span>Ajoutée {relativeTimeFr(t.created_at)}{t.created_by_name ? ` par ${t.created_by_name}` : ''}</span>
              {done && t.approved_completed_at && <span>· Terminée {relativeTimeFr(t.approved_completed_at)}</span>}
              {t.read_at ? (
                <span className="flex items-center gap-1 text-emerald-600 font-medium"><Eye className="w-3 h-3" /> Lu {relativeTimeFr(t.read_at)}</span>
              ) : (
                <span className="flex items-center gap-1 text-amber-600 font-medium"><EyeOff className="w-3 h-3" /> Pas encore lu</span>
              )}
            </div>
          </div>
          <div className="flex flex-col items-end gap-2 shrink-0">
            <div className="flex gap-1">
              <button onClick={() => handleCopyTaskLink(t)} className="text-slate-400 hover:text-indigo-600 p-1.5 rounded-lg hover:bg-slate-100" title="Copier le lien" data-testid={`copy-link-btn-${t.id}`}>
                <Link2 className="w-3.5 h-3.5" />
              </button>
              <button onClick={() => openAttachDialog(t)} className="text-slate-400 hover:text-sky-600 p-1.5 rounded-lg hover:bg-slate-100" title="Joindre un document" data-testid={`attach-task-btn-${t.id}`}>
                <Paperclip className="w-3.5 h-3.5" />
              </button>
              {canManageTasks && t.created_by === user.id && (
                <>
                  <button onClick={() => openEdit(t)} className="text-slate-400 hover:text-indigo-600 p-1.5 rounded-lg hover:bg-slate-100" title="Modifier" data-testid={`edit-task-btn-${t.id}`}>
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => setDeletingTask(t)} className="text-slate-400 hover:text-red-600 p-1.5 rounded-lg hover:bg-slate-100" title="Supprimer" data-testid={`delete-task-btn-${t.id}`}>
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="w-8 h-8 border-3 border-indigo-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  // Managers browse one unified list (everyone's tasks, narrowed by the
  // people filter below); everyone else only ever has their own anyway —
  // tasks is already scoped to assigned_to=user.id for them server-side.
  const visibleTasks = canManageTasks
    ? tasks.filter(t => selectedIds?.has(t.assigned_to))
    : myTasks;

  const weekRange = getWeekRange(new Date(), weekOffset);
  const weekLabel = `${weekRange.start.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })} – ${weekRange.end.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}`;

  // Only actually restricts the lists once the manager opts in via the
  // toggle below — otherwise behaves exactly as before.
  const weekScopedTasks = weekFilterOn
    ? visibleTasks.filter(t => t.due_date && new Date(t.due_date) >= weekRange.start && new Date(t.due_date) <= weekRange.end)
    : visibleTasks;

  // Separate, clearly-labeled places for pending vs. finished — a task
  // approved (or rejected) moves itself out of "En attente" automatically,
  // nothing to reconcile by hand.
  const visiblePending = weekScopedTasks.filter(t => t.status === 'pending' || t.status === 'completed_pending_approval')
    .sort((a, b) => (a.due_date || '9999') < (b.due_date || '9999') ? -1 : 1);
  const visibleDone = weekScopedTasks.filter(t => t.status === 'approved');
  const visibleRejected = weekScopedTasks.filter(t => t.status === 'rejected');
  // "En retard" mixes two different statuses (still pending past due, or
  // approved but completed after the deadline) — shown as one combined
  // list rather than split across the pending/done sections above.
  const lateTasks = [
    ...weekScopedTasks.filter(t => isTaskOverdue(t)),
    ...weekScopedTasks.filter(t => t.status === 'approved' && !wasCompletedOnTime(t)),
  ].sort((a, b) => (a.due_date || '9999') < (b.due_date || '9999') ? -1 : 1);

  // The report's numbers always equal exactly what the sections below show
  // — not a separately-computed "this week" snapshot that could disagree
  // with them. They only narrow down to a single week when weekFilterOn
  // itself is on, same as the lists.
  const weeklyReport = {
    total: weekScopedTasks.length,
    completed: visibleDone.length,
    late: lateTasks.length,
    pending: visiblePending.length,
  };

  // A tap on one of the report numbers just jumps to that filter — it
  // doesn't touch the week restriction, since the number shown already
  // reflects whatever that restriction currently is (on or off).
  const goToReportFilter = (filter) => setStatusFilter(filter);

  // One group per person, each with its own "download the whole list as one
  // image" button — not one image per task, which would just spam whoever
  // receives it.
  const pendingGroups = canManageTasks
    ? Object.values(visiblePending.reduce((acc, t) => {
        const key = t.assigned_to;
        if (!acc[key]) acc[key] = { id: key, name: t.assigned_to_name || userName(key), tasks: [] };
        acc[key].tasks.push(t);
        return acc;
      }, {})).sort((a, b) => a.name.localeCompare(b.name))
    : null;

  return (
    <div className="min-h-screen bg-slate-50" data-testid="tasks-page">
      <header className="sticky top-0 z-30 bg-gradient-to-r from-indigo-600 to-violet-600 shadow-sm">
        <div className="max-w-2xl mx-auto px-4 md:px-6 py-4 flex items-center justify-between">
          <button onClick={() => navigate('/choose-module')} className="flex items-center gap-1 text-sm text-indigo-100 hover:text-white transition-colors">
            <ArrowLeft className="w-4 h-4" /> Modules
          </button>
          <h1 className="font-bold text-white flex items-center gap-1.5 text-base" style={{ fontFamily: "'Outfit', sans-serif" }}>
            <Gauge className="w-4 h-4" /> Productivité
          </h1>
          <Button variant="ghost" size="icon" onClick={() => { logout(); navigate('/login'); }} className="text-indigo-100 hover:text-white hover:bg-white/10 h-9 w-9">
            <LogOut className="w-4 h-4" />
          </Button>
        </div>
      </header>

      <div className="max-w-2xl mx-auto p-4 md:p-6 space-y-5">
        {/* Nota de produtividade — c'est le vrai but du module, les tâches ne
            sont que la source de données. */}
        <div className="relative overflow-hidden rounded-3xl shadow-lg p-6 text-white bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950" data-testid="my-productivity-score">
          <div className="absolute -top-10 -right-10 w-40 h-40 rounded-full bg-indigo-500/20 blur-2xl" />
          <p className="text-xs text-indigo-200 font-semibold uppercase tracking-widest flex items-center gap-1.5 relative">
            <Gauge className="w-3.5 h-3.5" /> Ma note de productivité
          </p>
          {myScore === null ? (
            <p className="text-sm text-slate-300 mt-3 relative">Pas encore assez de tâches pour calculer une note.</p>
          ) : (
            <div className="flex items-baseline gap-2 mt-2 relative">
              <p className="text-4xl font-bold" style={{ fontFamily: "'Outfit', sans-serif", color: myTier.color }}>
                {myScore}%
              </p>
              <span
                className="text-xs font-semibold px-2.5 py-1 rounded-full"
                style={{ backgroundColor: `${myTier.color}26`, color: myTier.color }}
              >
                {myTier.label}
              </span>
            </div>
          )}
        </div>

        {canManageTasks && (
          <Button onClick={() => { setEditingTaskId(null); setForm(EMPTY_FORM); setShowCreate(true); }} className="w-full h-11 rounded-2xl flex items-center justify-center gap-2 bg-gradient-to-r from-indigo-600 to-violet-600 hover:from-indigo-700 hover:to-violet-700 text-white font-semibold shadow-md" data-testid="task-create-btn">
            <Plus className="w-4 h-4" /> Nouvelle tâche
          </Button>
        )}

        {/* Documents — bibliothèque admin pour les gestionnaires, mais tout
            le monde peut y accéder pour voir ce qui a été partagé avec soi */}
        <Button onClick={() => navigate('/documents')} variant="outline" className="relative w-full h-11 rounded-2xl flex items-center justify-center gap-2 border-sky-200 text-sky-700 hover:bg-sky-50 font-semibold" data-testid="tasks-goto-documents">
          <FolderOpen className="w-4 h-4" /> Documents
          <DocumentNotificationBadge />
        </Button>

        {canManageTasks && pendingApproval.length > 0 && (
          <div className="bg-white rounded-2xl border border-amber-200 shadow-sm p-4 space-y-2" data-testid="tasks-pending-approval">
            <h3 className="font-semibold text-amber-700 text-sm flex items-center gap-1.5" style={{ fontFamily: "'Outfit', sans-serif" }}>
              <Clock className="w-4 h-4" /> À approuver ({pendingApproval.length})
            </h3>
            {pendingApproval.map(t => (
              <div key={t.id} className="bg-amber-50 rounded-xl p-3 text-sm" data-testid={`approval-row-${t.id}`}>
                <p className="font-medium text-slate-800">{t.title}</p>
                <p className="text-xs text-slate-500">{userName(t.assigned_to)} · déclarée terminée {relativeTimeFr(t.self_completed_at)}</p>
                {(attachmentsByTask[t.id] || []).length > 0 && (
                  <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                    {attachmentsByTask[t.id].map(a => (
                      <button
                        key={a.id}
                        onClick={() => viewAttachment(a)}
                        className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 bg-sky-100 px-2 py-1 rounded-full hover:bg-sky-200 max-w-[180px]"
                        data-testid={`approval-attachment-${a.id}`}
                      >
                        <Paperclip className="w-3 h-3 shrink-0" /> <span className="truncate">{a.documents?.name || 'Document'}</span>
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex gap-2 mt-2">
                  <Button size="sm" className="h-8 text-xs bg-emerald-600 hover:bg-emerald-700" onClick={() => openApproval(t)} data-testid={`approve-btn-${t.id}`}>
                    Approuver
                  </Button>
                  <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => handleReject(t)} data-testid={`reject-btn-${t.id}`}>
                    Pas vraiment fait
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {canManageTasks && users.length > 1 && (
          <Popover>
            <PopoverTrigger asChild>
              <button
                className="w-full bg-white border border-slate-200/60 shadow-sm rounded-2xl p-3.5 flex items-center justify-between hover:border-indigo-200 transition-colors"
                data-testid="tasks-people-filter-trigger"
              >
                <span className="flex items-center gap-2 text-sm font-medium text-slate-700">
                  <Users className="w-4 h-4 text-indigo-500" /> Filtrer par personne
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full max-w-[140px] truncate">
                    {selectedIds?.size === users.length ? 'Tous' : selectedIds?.size === 1 ? userName([...selectedIds][0]) : `${selectedIds?.size || 0}/${users.length}`}
                  </span>
                  <ChevronDown className="w-4 h-4 text-slate-400" />
                </span>
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-80 p-0 rounded-2xl overflow-hidden" align="start" data-testid="tasks-people-filter-popover">
              <div className="p-2.5 border-b border-slate-100">
                <Input
                  value={personSearch}
                  onChange={e => setPersonSearch(e.target.value)}
                  placeholder="Rechercher une personne..."
                  className="input-field h-9 text-sm"
                  data-testid="tasks-people-filter-search"
                />
              </div>
              <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100">
                <p className="text-xs font-semibold text-slate-500">{selectedIds?.size || 0} sur {users.length} sélectionné(s)</p>
                <button
                  onClick={() => setSelectedIds(selectedIds?.size === users.length ? new Set() : new Set(users.map(u => u.id)))}
                  className="text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                >
                  {selectedIds?.size === users.length ? 'Tout désélectionner' : 'Tout sélectionner'}
                </button>
              </div>
              {/* A plain scrolling div instead of the Radix ScrollArea — its
                  custom scrollbar doesn't reliably respond to touch-drag in
                  every mobile browser, a native overflow-y does. */}
              <div className="max-h-72 overflow-y-auto overscroll-contain">
                <div className="p-1.5">
                  {filteredPopoverUsers.map(u => {
                    const checked = !!selectedIds?.has(u.id);
                    const color = tagColorByUserId[u.id] || TAG_PALETTE[TAG_PALETTE.length - 1];
                    return (
                      <div
                        key={u.id}
                        className={`w-full flex items-center gap-2 pl-3 pr-1.5 py-1.5 rounded-xl transition-colors ${checked ? 'bg-indigo-50/70' : 'hover:bg-slate-50'}`}
                      >
                        <button onClick={() => togglePerson(u.id)} className="flex-1 flex items-center gap-3 py-1 text-left" data-testid={`tasks-filter-${u.id}`}>
                          <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: color.text }} />
                          <span className={`flex-1 text-sm ${checked ? 'text-slate-800 font-medium' : 'text-slate-500'}`}>{u.name}</span>
                        </button>
                        <button
                          onClick={() => setSelectedIds(new Set([u.id]))}
                          className="text-[11px] font-semibold text-indigo-500 hover:text-indigo-700 px-1.5 py-1 shrink-0"
                          title="Voir seulement cette personne"
                          data-testid={`tasks-filter-only-${u.id}`}
                        >
                          Seul
                        </button>
                        <Checkbox checked={checked} onCheckedChange={() => togglePerson(u.id)} />
                      </div>
                    );
                  })}
                  {filteredPopoverUsers.length === 0 && (
                    <p className="text-xs text-slate-400 text-center py-4">Aucune personne trouvée</p>
                  )}
                </div>
              </div>
            </PopoverContent>
          </Popover>
        )}

        {canManageTasks && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5" data-testid="tasks-status-filter">
            {[
              { key: 'all', label: 'Tout' },
              { key: 'pending', label: 'En attente', count: visiblePending.length },
              { key: 'done', label: 'Terminées', count: visibleDone.length },
              { key: 'late', label: 'En retard', count: lateTasks.length },
              { key: 'rejected', label: 'Annulées', count: visibleRejected.length },
            ].map(opt => (
              <button
                key={opt.key}
                onClick={() => setStatusFilter(opt.key)}
                data-testid={`tasks-status-filter-${opt.key}`}
                className={`text-xs font-semibold px-3 py-1.5 rounded-full shrink-0 transition-colors ${
                  statusFilter === opt.key ? 'bg-indigo-600 text-white' : 'bg-white border border-slate-200/60 text-slate-500 hover:border-indigo-200'
                }`}
              >
                {opt.label}{opt.count !== undefined ? ` (${opt.count})` : ''}
              </button>
            ))}
          </div>
        )}

        <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm p-4" data-testid="weekly-report">
          <div className="flex items-center justify-between mb-3">
            <h3 className="font-semibold text-slate-800 text-sm flex items-center gap-1.5" style={{ fontFamily: "'Outfit', sans-serif" }}>
              <BarChart3 className="w-4 h-4 text-indigo-500" /> Rapport
            </h3>
            <div className="flex items-center gap-0.5">
              <button onClick={() => setWeekOffset(o => o - 1)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400" data-testid="week-prev-btn">
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="text-xs font-medium text-slate-500 min-w-[90px] text-center">{weekLabel}</span>
              <button onClick={() => setWeekOffset(o => o + 1)} className="p-1 rounded-lg hover:bg-slate-100 text-slate-400" data-testid="week-next-btn">
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-2 text-center">
            <button onClick={() => goToReportFilter('all')} className="rounded-xl py-1 hover:bg-slate-50 transition-colors" data-testid="report-tile-total">
              <p className="text-xl font-bold text-slate-800" style={{ fontFamily: "'Outfit', sans-serif" }}>{weeklyReport.total}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">Total</p>
            </button>
            <button onClick={() => goToReportFilter('done')} className="rounded-xl py-1 hover:bg-slate-50 transition-colors" data-testid="report-tile-done">
              <p className="text-xl font-bold text-emerald-600" style={{ fontFamily: "'Outfit', sans-serif" }}>{weeklyReport.completed}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">Terminées</p>
            </button>
            <button onClick={() => goToReportFilter('late')} className="rounded-xl py-1 hover:bg-slate-50 transition-colors" data-testid="report-tile-late">
              <p className="text-xl font-bold text-red-500" style={{ fontFamily: "'Outfit', sans-serif" }}>{weeklyReport.late}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">En retard</p>
            </button>
            <button onClick={() => goToReportFilter('pending')} className="rounded-xl py-1 hover:bg-slate-50 transition-colors" data-testid="report-tile-pending">
              <p className="text-xl font-bold text-amber-500" style={{ fontFamily: "'Outfit', sans-serif" }}>{weeklyReport.pending}</p>
              <p className="text-[11px] text-slate-400 mt-0.5">En attente</p>
            </button>
          </div>
          <div className="flex items-center gap-2 mt-3 pt-3 border-t border-slate-100">
            <button
              onClick={() => setWeekFilterOn(v => !v)}
              className={`text-[11px] font-semibold px-2.5 py-1 rounded-full transition-colors ${weekFilterOn ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
              data-testid="week-filter-toggle"
            >
              {weekFilterOn ? `Liste filtrée · ${weekLabel}` : 'Filtrer la liste sur cette semaine'}
            </button>
            {weekOffset !== 0 && (
              <button onClick={() => setWeekOffset(0)} className="text-[11px] font-medium text-indigo-600 hover:text-indigo-800" data-testid="week-reset-btn">
                Revenir à cette semaine
              </button>
            )}
          </div>
        </div>

        {statusFilter === 'late' && (
          <div className="space-y-2.5" data-testid="tasks-late-list">
            <h3 className="font-semibold text-slate-800 text-sm px-1 flex items-center gap-1.5" style={{ fontFamily: "'Outfit', sans-serif" }}>
              <AlertTriangle className="w-4 h-4 text-red-500" /> Tâches en retard
              <span className="text-xs font-semibold text-red-600 bg-red-50 px-2 py-0.5 rounded-full">{lateTasks.length}</span>
            </h3>
            {lateTasks.map((t, idx) => renderTaskCard(t, { showAssignee: canManageTasks, boxIndex: idx + 1 }))}
            {lateTasks.length === 0 && (
              <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm p-8 text-center">
                <p className="text-sm text-slate-400">Aucune tâche en retard</p>
              </div>
            )}
          </div>
        )}

        {(statusFilter === 'all' || statusFilter === 'pending') && (
        <div className="space-y-2.5" data-testid="tasks-pending-list">
          <h3 className="font-semibold text-slate-800 text-sm px-1 flex items-center gap-1.5" style={{ fontFamily: "'Outfit', sans-serif" }}>
            <ListTodo className="w-4 h-4 text-indigo-500" /> {canManageTasks ? 'Tâches en attente' : 'Mes tâches en attente'}
            <span className="text-xs font-semibold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded-full">{visiblePending.length}</span>
          </h3>
          {canManageTasks ? (
            pendingGroups.map(g => (
              <div key={g.id} className="space-y-2" data-testid={`pending-group-${g.id}`}>
                <div className="flex items-center justify-between px-1">
                  <span
                    className="inline-block text-xs font-semibold px-2.5 py-1 rounded-full"
                    style={{
                      backgroundColor: (tagColorByUserId[g.id] || TAG_PALETTE[TAG_PALETTE.length - 1]).bg,
                      color: (tagColorByUserId[g.id] || TAG_PALETTE[TAG_PALETTE.length - 1]).text,
                    }}
                  >
                    {g.name} · {g.tasks.length}
                  </span>
                  <Button
                    size="sm" variant="outline" className="h-8 text-xs rounded-lg"
                    onClick={() => setImagePreview(buildTaskListReminderImage(g.name, g.tasks))}
                    data-testid={`group-image-btn-${g.id}`}
                  >
                    <ImageDown className="w-3.5 h-3.5 mr-1" /> Image
                  </Button>
                </div>
                {g.tasks.map((t, idx) => renderTaskCard(t, { showAssignee: true, boxIndex: idx + 1 }))}
              </div>
            ))
          ) : (
            visiblePending.map((t, idx) => renderTaskCard(t, { boxIndex: idx + 1 }))
          )}
          {visiblePending.length === 0 && (
            <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm p-8 text-center">
              <p className="text-sm text-slate-400">Aucune tâche en attente</p>
            </div>
          )}
        </div>
        )}

        {(statusFilter === 'all' || statusFilter === 'done') && (visibleDone.length > 0 || statusFilter === 'done') && (
          <div className="space-y-2.5" data-testid="tasks-done-list">
            <h3 className="font-semibold text-slate-800 text-sm px-1 flex items-center gap-1.5" style={{ fontFamily: "'Outfit', sans-serif" }}>
              <CheckCheck className="w-4 h-4 text-emerald-500" /> Tâches terminées
              <span className="text-xs font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full">{visibleDone.length}</span>
            </h3>
            {visibleDone.map((t, idx) => renderTaskCard(t, { showAssignee: canManageTasks, boxIndex: idx + 1 }))}
            {visibleDone.length === 0 && (
              <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm p-8 text-center">
                <p className="text-sm text-slate-400">Aucune tâche terminée</p>
              </div>
            )}
          </div>
        )}

        {(statusFilter === 'all' || statusFilter === 'rejected') && (visibleRejected.length > 0 || statusFilter === 'rejected') && (
          <div className="space-y-2.5" data-testid="tasks-rejected-list">
            <h3 className="font-semibold text-slate-400 text-sm px-1">Tâches annulées</h3>
            {visibleRejected.map((t, idx) => renderTaskCard(t, { showAssignee: canManageTasks, boxIndex: idx + 1 }))}
            {visibleRejected.length === 0 && (
              <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm p-8 text-center">
                <p className="text-sm text-slate-400">Aucune tâche annulée</p>
              </div>
            )}
          </div>
        )}

        {canManageTasks && scoreByUser.length > 0 && (
          <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm p-4 space-y-1.5" data-testid="tasks-score-overview">
            <h3 className="font-semibold text-slate-800 text-sm flex items-center gap-1.5 mb-1" style={{ fontFamily: "'Outfit', sans-serif" }}>
              <Users className="w-4 h-4" /> Notes de l'équipe
            </h3>
            {scoreByUser.map(r => {
              const tier = getProductivityTier(r.score);
              return (
                <div key={r.id} className="flex items-center justify-between text-xs px-2 py-1.5 rounded-lg" style={{ background: tier.key === 'pessima' ? '#FEF2F2' : 'transparent' }}>
                  <span className="text-slate-700">{r.name}</span>
                  <span className="flex items-center gap-2">
                    {tier.key === 'pessima' && <AlertTriangle className="w-3.5 h-3.5 text-red-500" />}
                    <span className="font-semibold" style={{ color: tier.color }}>{r.score}% · {tier.label}</span>
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Nouvelle tâche / modification */}
      <Dialog open={showCreate} onOpenChange={(open) => { if (!open) closeCreateDialog(); }}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>{editingTaskId ? 'Modifier la tâche' : 'Nouvelle tâche'}</DialogTitle>
            <DialogDescription>{editingTaskId ? 'Les changements sont visibles immédiatement chez le responsable.' : 'Elle apparaîtra directement chez le responsable choisi'}</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div>
              <Label className="text-xs font-semibold text-slate-500">Tâche</Label>
              <Input value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} className="input-field mt-1" placeholder="Ex: Préparer la liste des participants" />
            </div>
            <div>
              <Label className="text-xs font-semibold text-slate-500">Description (optionnel)</Label>
              <Textarea value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} className="input-field mt-1" rows={2} />
            </div>
            <div>
              <Label className="text-xs font-semibold text-slate-500">Responsable</Label>
              <Select value={form.assigned_to} onValueChange={v => setForm({ ...form, assigned_to: v })}>
                <SelectTrigger className="input-field mt-1"><SelectValue placeholder="Choisir une personne" /></SelectTrigger>
                <SelectContent>
                  {users.map(u => <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="flex gap-2">
              <div className="flex-1">
                <Label className="text-xs font-semibold text-slate-500">Échéance (optionnel)</Label>
                <Input type="date" value={form.due_date} onChange={e => setForm({ ...form, due_date: e.target.value })} className="input-field mt-1" />
              </div>
              <div className="flex-1">
                <Label className="text-xs font-semibold text-slate-500">Heure limite</Label>
                <Input type="time" value={form.due_time} onChange={e => setForm({ ...form, due_time: e.target.value })} className="input-field mt-1" disabled={!form.due_date} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button onClick={handleCreate} disabled={saving} className="btn-primary w-full" data-testid="task-create-submit">
              {saving ? 'Enregistrement...' : editingTaskId ? 'Enregistrer les modifications' : 'Créer la tâche'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Suppression — confirmation explicite, comme pour marquer terminé */}
      <Dialog open={!!deletingTask} onOpenChange={(open) => !open && setDeletingTask(null)}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <div className="w-11 h-11 rounded-full bg-red-50 flex items-center justify-center mb-2">
              <Trash2 className="w-5 h-5 text-red-600" />
            </div>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Supprimer cette tâche ?</DialogTitle>
            <DialogDescription>"{deletingTask?.title}" sera définitivement supprimée.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex gap-2 sm:gap-2">
            <Button variant="outline" className="flex-1 rounded-xl" onClick={() => setDeletingTask(null)}>Annuler</Button>
            <Button className="flex-1 rounded-xl bg-red-600 hover:bg-red-700" onClick={handleDelete} data-testid="confirm-delete-btn">
              Oui, supprimer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Suppression d'une pièce jointe — même principe, une confirmation
          explicite avant de supprimer pour de bon */}
      <Dialog open={!!deletingAttachment} onOpenChange={(open) => !open && setDeletingAttachment(null)}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <div className="w-11 h-11 rounded-full bg-red-50 flex items-center justify-center mb-2">
              <Trash2 className="w-5 h-5 text-red-600" />
            </div>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Supprimer ce document ?</DialogTitle>
            <DialogDescription>
              "{deletingAttachment?.documents?.name || 'Document'}"{' '}
              {deletingAttachment?.documents?.scope === 'task'
                ? 'sera définitivement supprimé.'
                : 'sera seulement retiré de cette tâche — il reste dans la bibliothèque de documents.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex gap-2 sm:gap-2">
            <Button variant="outline" className="flex-1 rounded-xl" onClick={() => setDeletingAttachment(null)}>Annuler</Button>
            <Button
              className="flex-1 rounded-xl bg-red-600 hover:bg-red-700"
              onClick={() => { const a = deletingAttachment; setDeletingAttachment(null); handleRemoveAttachment(a); }}
              data-testid="confirm-delete-attachment-btn"
            >
              Oui, supprimer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirmation avant de marquer terminé — volontaire, pas accidentel */}
      <Dialog open={!!confirmingDone} onOpenChange={(open) => !open && setConfirmingDone(null)}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <div className="w-11 h-11 rounded-full bg-emerald-50 flex items-center justify-center mb-2">
              <ShieldCheck className="w-5 h-5 text-emerald-600" />
            </div>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Confirmer la fin de la tâche ?</DialogTitle>
            <DialogDescription>"{confirmingDone?.title}" sera marquée terminée et envoyée pour validation.</DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex gap-2 sm:gap-2">
            <Button variant="outline" className="flex-1 rounded-xl" onClick={() => setConfirmingDone(null)}>Annuler</Button>
            <Button className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700" onClick={handleConfirmDone} data-testid="confirm-done-btn">
              Oui, c'est terminé
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Prévisualisation de l'image avant de la partager/télécharger */}
      <Dialog open={!!imagePreview} onOpenChange={(open) => !open && setImagePreview(null)}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Aperçu de l'image</DialogTitle>
            <DialogDescription>Vérifiez avant de partager — rien n'est encore enregistré.</DialogDescription>
          </DialogHeader>
          {imagePreview && (
            <img src={imagePreview.dataUrl} alt="Aperçu du rappel de tâches" className="w-full rounded-xl border border-slate-200/60" />
          )}
          <DialogFooter className="flex gap-2 sm:gap-2">
            <Button variant="outline" className="flex-1 rounded-xl" onClick={() => setImagePreview(null)}>Annuler</Button>
            <Button
              className="flex-1 rounded-xl bg-indigo-600 hover:bg-indigo-700"
              onClick={async () => { await shareOrDownloadDataUrl(imagePreview.dataUrl, imagePreview.filename); setImagePreview(null); }}
              data-testid="confirm-image-download-btn"
            >
              <ImageDown className="w-4 h-4 mr-1.5" /> Partager / Télécharger
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Pièces jointes — un fichier téléversé ici est privé à cette tâche
          (seuls son auteur et les gestionnaires le voient) ; seuls les
          gestionnaires peuvent en plus piocher dans la bibliothèque de
          documents partagée. */}
      <Dialog open={!!attachingTask} onOpenChange={(open) => !open && setAttachingTask(null)}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Pièces jointes</DialogTitle>
            <DialogDescription>"{attachingTask?.title}"</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {(attachmentsByTask[attachingTask?.id] || []).length > 0 && (
              <div className="space-y-1.5">
                {attachmentsByTask[attachingTask?.id].map(a => (
                  <div key={a.id} className="flex items-center gap-2 bg-slate-50 rounded-xl px-3 py-2">
                    <Paperclip className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                    <span className="text-sm text-slate-700 truncate flex-1">{a.documents?.name || 'Document'}</span>
                    {canManageTasks && a.documents?.scope === 'task' && (
                      <button
                        onClick={() => handleKeepInLibrary(a)}
                        className="text-slate-400 hover:text-sky-600 shrink-0"
                        title="Retirer de la tâche et garder dans la bibliothèque"
                        data-testid={`keep-in-library-btn-${a.id}`}
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button onClick={() => setDeletingAttachment(a)} className="text-slate-400 hover:text-red-600 shrink-0" title="Supprimer définitivement" data-testid={`remove-attachment-btn-${a.id}`}>
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {canManageTasks && (
              <div>
                <Label className="text-xs font-semibold text-slate-500">Joindre un document existant de la bibliothèque</Label>
                <div className="flex gap-2 mt-1">
                  <Select value={attachDocId} onValueChange={setAttachDocId}>
                    <SelectTrigger className="input-field"><SelectValue placeholder="Choisir..." /></SelectTrigger>
                    <SelectContent>
                      {documents.map(d => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <Button onClick={handleAttachExisting} className="shrink-0 rounded-lg" data-testid="attach-existing-submit">Joindre</Button>
                </div>
              </div>
            )}
            <div>
              <Label className="text-xs font-semibold text-slate-500">{canManageTasks ? 'Ou téléverser de nouveaux fichiers' : 'Téléverser des fichiers (optionnel)'}</Label>
              <label className="mt-1 flex items-center justify-center gap-2 border border-dashed border-slate-300 rounded-xl py-3 text-sm text-slate-500 hover:border-sky-400 hover:text-sky-600 cursor-pointer transition-colors">
                <Upload className="w-4 h-4" /> {attachUploading ? 'Téléversement...' : 'Choisir un ou plusieurs fichiers'}
                <input type="file" multiple className="hidden" onChange={handleAttachUpload} disabled={attachUploading} data-testid="attach-upload-input" />
              </label>
              <p className="text-[11px] text-slate-400 mt-1">Ces fichiers restent privés — visibles seulement par vous et les gestionnaires.</p>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Contenu complet d'une tâche — ouvrir cette boîte est l'événement de
          lecture lui-même, qu'il y ait une description ou non */}
      <Dialog open={!!openedTask} onOpenChange={(open) => !open && setOpenedTask(null)}>
        <DialogContent className="max-w-sm rounded-2xl">
          {openedTask && (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2" style={{ fontFamily: "'Outfit', sans-serif" }}>
                  {openedTask.title}
                  {openedTask.status === 'approved' && <CheckCheck className="w-4 h-4 text-emerald-600 shrink-0" />}
                </DialogTitle>
                <DialogDescription>
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-xs font-medium">{TASK_STATUS_LABEL[openedTask.status]}</span>
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-3">
                {openedTask.description ? (
                  <p className="text-sm text-slate-600">{openedTask.description}</p>
                ) : (
                  <p className="text-xs text-slate-400 italic flex items-center gap-1">
                    <MessageCircleQuestion className="w-3 h-3" /> Pas de description — contactez le responsable en cas de doute
                  </p>
                )}
                {openedTask.due_date && (
                  <p className={`text-xs flex items-center gap-1 font-medium ${isTaskOverdue(openedTask) ? 'text-red-600' : 'text-slate-500'}`}>
                    {isTaskOverdue(openedTask) ? <AlertTriangle className="w-3.5 h-3.5" /> : <CalendarClock className="w-3.5 h-3.5" />}
                    Échéance : {formatDateFr(openedTask.due_date)}{openedTask.due_time && ` à ${openedTask.due_time}`}
                  </p>
                )}
                {(attachmentsByTask[openedTask.id] || []).length > 0 && (
                  <div className="flex items-center gap-1 flex-wrap">
                    {attachmentsByTask[openedTask.id].map(a => (
                      <div key={a.id} className="inline-flex items-center gap-0.5">
                        <button
                          onClick={() => viewAttachment(a)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-700 bg-sky-50 px-2 py-1 rounded-full hover:bg-sky-100 max-w-[200px]"
                          data-testid={`task-detail-attachment-${a.id}`}
                        >
                          <Paperclip className="w-3 h-3 shrink-0" /> <span className="truncate">{a.documents?.name || 'Document'}</span>
                        </button>
                        <button
                          onClick={() => setDeletingAttachment(a)}
                          className="text-slate-300 hover:text-red-500 p-1 shrink-0"
                          title="Supprimer ce document"
                          data-testid={`remove-attachment-inline-${a.id}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                <p className="text-xs text-slate-400">Ajoutée {relativeTimeFr(openedTask.created_at)}{openedTask.created_by_name ? ` par ${openedTask.created_by_name}` : ''}</p>
                <div className="flex gap-2">
                  <button onClick={() => handleCopyTaskLink(openedTask)} className="flex-1 h-9 text-xs rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 flex items-center justify-center gap-1.5" data-testid={`copy-link-btn-${openedTask.id}`}>
                    <Link2 className="w-3.5 h-3.5" /> Copier le lien
                  </button>
                  <button onClick={() => { setOpenedTask(null); openAttachDialog(openedTask); }} className="flex-1 h-9 text-xs rounded-lg border border-slate-200 text-slate-500 hover:bg-slate-50 flex items-center justify-center gap-1.5" data-testid={`attach-task-btn-${openedTask.id}`}>
                    <Paperclip className="w-3.5 h-3.5" /> Joindre
                  </button>
                </div>
                {openedTask.status === 'pending' && (
                  <Button
                    className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700"
                    onClick={() => { setOpenedTask(null); setConfirmingDone(openedTask); }}
                    data-testid={`mark-done-btn-${openedTask.id}`}
                  >
                    <CheckCircle2 className="w-4 h-4 mr-1.5" /> Marquer terminé
                  </Button>
                )}
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Approbation avec correction d'heure */}
      <Dialog open={!!approving} onOpenChange={(open) => !open && setApproving(null)}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Approuver "{approving?.title}"</DialogTitle>
            <DialogDescription>Corrigez l'heure si la personne ne l'a réellement terminée que plus tard</DialogDescription>
          </DialogHeader>
          <div>
            <Label className="text-xs font-semibold text-slate-500">Heure réelle de fin</Label>
            <Input type="datetime-local" value={approvalTime} onChange={e => setApprovalTime(e.target.value)} className="input-field mt-1" />
          </div>
          <DialogFooter>
            <Button onClick={handleApprove} className="btn-primary w-full" data-testid="approve-confirm-btn">Confirmer l'approbation</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <DocumentViewerDialog
        doc={viewingAttachment?.doc}
        url={viewingAttachment?.url}
        open={!!viewingAttachment}
        onOpenChange={(open) => !open && setViewingAttachment(null)}
      />
    </div>
  );
}
