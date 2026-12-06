import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Checkbox } from '@/components/ui/checkbox';
import { Plus, Search, Phone, Mail, MapPin, Calendar, Filter, X, FileText, Download, ArrowRightLeft } from 'lucide-react';
import { toast } from 'sonner';
import { buildFichaInscricaoPdf } from '@/lib/fichaInscricao';
import { slugifyFileName } from '@/lib/certificate';
import { buildInscritosListPdf, buildInscritosListCsv, downloadCsvFile } from '@/lib/inscritosExport';

// Every real lead status this export dialog lets someone include —
// "inscrits" (Inscrit/Participant) and "non-inscrits" (everything else)
// are just different selections of these, not a separate concept.
const EXPORT_STATUSES = ['Potentiel', 'Très intéressé', 'Inscrit', 'Participant', 'Pa enterese ditou'];

export default function LeadsPage() {
  const { api, user, selectedMarathon, isAdmin } = useAuth();
  const [leads, setLeads] = useState([]);
  const [vendeurs, setVendeurs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [vendeurFilter, setVendeurFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [editLead, setEditLead] = useState(null);
  const [fichaPdf, setFichaPdf] = useState(null);
  const [fichaPreviewUrl, setFichaPreviewUrl] = useState(null);
  const [fichaFileName, setFichaFileName] = useState('');
  const [generatingFicha, setGeneratingFicha] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(new Set());
  const [showTransfer, setShowTransfer] = useState(false);
  const [transferTargetId, setTransferTargetId] = useState('');
  const [otherMarathons, setOtherMarathons] = useState([]);
  const [transferring, setTransferring] = useState(false);
  const [exportingList, setExportingList] = useState(false);
  const [showExportDialog, setShowExportDialog] = useState(false);
  const [exportFormat, setExportFormat] = useState('pdf');
  // Defaults to today's old behaviour (Inscrit + Participant only).
  const [exportStatuses, setExportStatuses] = useState(new Set(['Inscrit', 'Participant']));
  const [formData, setFormData] = useState({
    date: new Date().toISOString().split('T')[0],
    full_name: '', phone: '', email: '', payment_method: '',
    comments: '', status: 'Très intéressé', address: '',
    profession: '', vendeur_id: '', promise_date: ''
  });

  const fetchData = useCallback(async () => {
    if (!selectedMarathon) return;
    try {
      const params = { marathon_id: selectedMarathon.id };
      if (!isAdmin) params.vendeur_id = user.id;
      else if (vendeurFilter !== 'all') params.vendeur_id = vendeurFilter;
      // "Ansyen Enterese" isn't a real status — it's leads.tag, filtered
      // client-side below, folded into this same dropdown for simplicity.
      if (statusFilter !== 'all' && statusFilter !== 'ANSYEN ENTERESE') params.status = statusFilter;
      if (dateFilter) params.date = dateFilter;
      const [leadsRes, vendeursRes] = await Promise.all([
        api.get('/leads', { params }),
        api.get('/users/vendeurs')
      ]);
      setLeads(leadsRes.data.leads);
      setVendeurs(vendeursRes.data.vendeurs);
    } catch { toast.error('Erreur chargement'); }
    setLoading(false);
  }, [api, selectedMarathon, user, isAdmin, statusFilter, vendeurFilter, dateFilter]);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Selected leads don't survive a filter change — otherwise a lead picked
  // under one filter (e.g. "Inscrit") stays silently selected after
  // switching to another (e.g. "Très intéressé"), and "Sélectionner les N
  // affichés" only adds to it, so a transfer can end up moving leads that
  // were never visible under the filter actually being looked at.
  useEffect(() => { setSelectedIds(new Set()); }, [statusFilter, vendeurFilter, dateFilter]);

  const openAdd = () => {
    setEditLead(null);
    setFormData({
      date: new Date().toISOString().split('T')[0],
      full_name: '', phone: '', email: '', payment_method: '',
      comments: '', status: 'Très intéressé', address: '',
      profession: '', vendeur_id: user.role === 'vendeur' ? user.id : '',
      promise_date: ''
    });
    setShowForm(true);
  };

  const openEdit = (lead) => {
    setEditLead(lead);
    setFormData({
      date: lead.date || '', full_name: lead.full_name || '',
      phone: lead.phone || '', email: lead.email || '',
      payment_method: lead.payment_method || '', comments: lead.comments || '',
      status: lead.status || 'Très intéressé', address: lead.address || '',
      profession: lead.profession || '', vendeur_id: lead.vendeur_id || '',
      promise_date: lead.promise_date || ''
    });
    setShowForm(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const isLost = formData.status === 'Pa enterese ditou';
    if (!formData.full_name || !formData.phone || !formData.date || (!isLost && (!formData.payment_method || !formData.address))) {
      toast.error('Veuillez remplir les champs obligatoires');
      return;
    }
    try {
      if (editLead) {
        await api.put(`/leads/${editLead.id}`, formData);
        toast.success('Lead modifié');
      } else {
        await api.post('/leads', { ...formData, marathon_id: selectedMarathon.id });
        toast.success('Lead ajouté');
      }
      setShowForm(false);
      fetchData();
    } catch (err) {
      toast.error(err.response?.data?.detail || 'Erreur');
    }
  };

  const handleDelete = async (leadId) => {
    try {
      const { data } = await api.delete(`/leads/${leadId}`);
      toast.success(data.message);
      fetchData();
    } catch { toast.error('Erreur suppression'); }
  };

  const handleGenerateFicha = async () => {
    if (!editLead || !selectedMarathon) return;
    if (!formData.promise_date) {
      toast.error('Renseignez la date promesse avant de générer la fiche');
      return;
    }
    setGeneratingFicha(true);
    try {
      // new Date('YYYY-MM-DD') parses as UTC midnight, which rolls back to the
      // previous day once converted to a timezone behind UTC (like Haiti) —
      // build the Date from local y/m/d parts instead so it stays on the
      // date the vendor actually picked.
      const [py, pm, pd] = formData.promise_date.split('-').map(Number);
      const dateStr = new Date(py, pm - 1, pd).toLocaleDateString('fr-FR');
      const pdf = await buildFichaInscricaoPdf({
        fullName: editLead.full_name,
        formation: selectedMarathon.formation,
        dateStr
      });
      setFichaPdf(pdf);
      setFichaFileName(`Fiche_Inscription_${slugifyFileName(editLead.full_name)}.pdf`);
      setFichaPreviewUrl(pdf.output('bloburl'));
    } catch (err) {
      toast.error(err.message || 'Erreur génération fiche');
    }
    setGeneratingFicha(false);
  };

  const toggleExportStatus = (status) => {
    setExportStatuses(prev => {
      const next = new Set(prev);
      if (next.has(status)) next.delete(status); else next.add(status);
      return next;
    });
  };

  const handleExport = async () => {
    if (!selectedMarathon) return;
    if (exportStatuses.size === 0) { toast.error('Choisissez au moins un statut'); return; }
    setExportingList(true);
    try {
      const params = { marathon_id: selectedMarathon.id };
      let showVendeur = false;
      if (!isAdmin) {
        params.vendeur_id = user.id;
      } else if (vendeurFilter !== 'all') {
        params.vendeur_id = vendeurFilter;
      } else {
        showVendeur = true;
      }
      const { data } = await api.get('/leads', { params });
      const vMap = Object.fromEntries(vendeurs.map(v => [v.id, v.name]));
      const rows = (data.leads || [])
        .filter(l => exportStatuses.has(l.status))
        .map(l => ({
          full_name: l.full_name,
          address: l.address,
          phone: l.phone,
          payment_method: l.payment_method,
          vendeur_name: vMap[l.vendeur_id] || '',
          status: l.status
        }));
      const vendorLabel = !isAdmin
        ? (user?.name || '')
        : vendeurFilter !== 'all'
          ? (vMap[vendeurFilter] || '')
          : 'Tous les vendeurs';
      // Only call it "Liste des inscrits" when that's literally what was
      // asked for — any other selection is a generic "Liste des leads",
      // with the chosen statuses spelled out in the subtitle.
      const isInscritsOnly = exportStatuses.size === 2 && exportStatuses.has('Inscrit') && exportStatuses.has('Participant');
      const title = isInscritsOnly ? 'Liste des inscrits' : 'Liste des leads';
      const statusLabel = EXPORT_STATUSES.filter(s => exportStatuses.has(s)).join(', ');
      const subtitle = `${selectedMarathon.name} (${selectedMarathon.formation}) — ${vendorLabel} — ${statusLabel}`;
      const namePrefix = isInscritsOnly ? 'Inscrits' : 'Leads';
      const suffix = showVendeur ? '' : `_${slugifyFileName(vendorLabel)}`;
      const filenameBase = `${namePrefix}_${slugifyFileName(selectedMarathon.name)}${suffix}`;
      const columns = [
        { key: 'full_name', label: 'Nom complet', width: 145 },
        { key: 'address', label: 'Adresse', width: 175 },
        { key: 'phone', label: 'Téléphone', width: 100 },
        { key: 'payment_method', label: 'Mode de paiement', width: 115 },
        ...(showVendeur ? [{ key: 'vendeur_name', label: 'Vendeur', width: 95 }] : []),
        { key: 'status', label: 'Tag', width: 80 },
      ];

      if (exportFormat === 'csv') {
        const csv = buildInscritosListCsv({ rows, columns });
        downloadCsvFile(csv, `${filenameBase}.csv`);
      } else {
        const pdf = buildInscritosListPdf({ title, subtitle, rows, columns });
        pdf.save(`${filenameBase}.pdf`);
      }
      setShowExportDialog(false);
    } catch (err) {
      toast.error(err.message || 'Erreur export');
    }
    setExportingList(false);
  };

  const closeFichaPreview = () => {
    if (fichaPreviewUrl) URL.revokeObjectURL(fichaPreviewUrl);
    setFichaPreviewUrl(null);
    setFichaPdf(null);
  };

  const toggleSelectMode = () => {
    setSelectMode(prev => !prev);
    setSelectedIds(new Set());
  };

  const toggleLeadSelect = (id) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const toggleSelectAllFiltered = () => {
    setSelectedIds(prev => {
      const allSelected = filtered.length > 0 && filtered.every(l => prev.has(l.id));
      if (allSelected) {
        const next = new Set(prev);
        for (const l of filtered) next.delete(l.id);
        return next;
      }
      return new Set([...prev, ...filtered.map(l => l.id)]);
    });
  };

  const openTransfer = async () => {
    setTransferTargetId('');
    setShowTransfer(true);
    try {
      const { data } = await api.get('/marathons/all');
      setOtherMarathons((data.marathons || []).filter(m => m.id !== selectedMarathon.id).sort((a, b) => a.name.localeCompare(b.name)));
    } catch { toast.error('Erreur chargement'); }
  };

  const handleTransfer = async () => {
    if (!transferTargetId) { toast.error('Choisissez la marathon de destination'); return; }
    setTransferring(true);
    try {
      const { data } = await api.post('/leads/bulk-move', {
        lead_ids: [...selectedIds],
        target_marathon_id: transferTargetId
      });
      toast.success(`${data.moved} lead(s) transféré(s)`);
      setShowTransfer(false);
      setSelectMode(false);
      setSelectedIds(new Set());
      fetchData();
    } catch (err) {
      toast.error(err.message || 'Erreur transfert');
    }
    setTransferring(false);
  };

  const filtered = leads.filter(l =>
    (statusFilter !== 'ANSYEN ENTERESE' || l.tag === 'ANSYEN ENTERESE') &&
    (
      l.full_name?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      l.phone?.includes(searchTerm) ||
      l.comments?.toLowerCase().includes(searchTerm.toLowerCase())
    )
  );

  const vendeurMap = Object.fromEntries(vendeurs.map(v => [v.id, v.name]));

  // A lead can carry an explicit tag (e.g. "ANSYEN ENTERESE" set when
  // transferred from another marathon) — shown as a badge regardless of
  // whatever else is in comments. Falls back to the old heuristic (import
  // batches used to tag leads via a short one-line comment).
  const getTagBadge = (lead) => {
    if (lead.tag) return lead.tag;
    const trimmed = lead.comments?.trim();
    if (!trimmed || trimmed.includes('\n') || trimmed.length > 80) return null;
    return trimmed;
  };

  if (loading) return (
    <div className="flex justify-center py-20">
      <div className="w-8 h-8 border-3 border-emerald-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  return (
    <div className="p-4 md:p-6 space-y-4" data-testid="leads-page">
      {/* Header */}
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xl font-bold text-slate-900" style={{ fontFamily: "'Outfit', sans-serif" }}>
          Leads
        </h2>
        <div className="flex items-center gap-2">
          <Button
            onClick={() => setShowExportDialog(true)}
            variant="outline"
            className="flex items-center gap-2 h-10 text-sm rounded-xl"
            data-testid="export-leads-btn"
            title={isAdmin ? "Exporte des leads selon le filtre Vendeur ci-dessous" : "Exporte vos leads"}
          >
            <Download className="w-4 h-4" /> Exporter
          </Button>
          {isAdmin && (
            <Button
              onClick={toggleSelectMode}
              variant={selectMode ? 'default' : 'outline'}
              className={`flex items-center gap-2 h-10 text-sm rounded-xl ${selectMode ? 'btn-primary' : ''}`}
              data-testid="toggle-transfer-mode-btn"
            >
              <ArrowRightLeft className="w-4 h-4" /> {selectMode ? 'Annuler' : 'Transférer'}
            </Button>
          )}
          <Button onClick={openAdd} className="btn-primary flex items-center gap-2 h-10 text-sm" data-testid="add-lead-btn">
            <Plus className="w-4 h-4" /> Ajouter
          </Button>
        </div>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
        <Input
          data-testid="search-leads"
          placeholder="Rechercher (nom, téléphone, commentaire)..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          className="pl-10 h-10 rounded-xl"
        />
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-3 items-center">
        {isAdmin && (
          <Select value={vendeurFilter} onValueChange={setVendeurFilter}>
            <SelectTrigger className="w-[160px] h-10 rounded-xl" data-testid="filter-vendeur">
              <SelectValue placeholder="Vendeur" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Tous les vendeurs</SelectItem>
              {vendeurs.map(v => (
                <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[160px] h-10 rounded-xl" data-testid="filter-status">
            <Filter className="w-4 h-4 mr-1 text-slate-400" />
            <SelectValue placeholder="Statut" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous</SelectItem>
            <SelectItem value="Potentiel">Potentiel</SelectItem>
            <SelectItem value="Très intéressé">Très intéressé</SelectItem>
            <SelectItem value="Inscrit">Inscrit</SelectItem>
            <SelectItem value="Participant">Participant</SelectItem>
            <SelectItem value="Pa enterese ditou">Pa enterese ditou</SelectItem>
            <SelectItem value="ANSYEN ENTERESE">Ansyen Enterese</SelectItem>
          </SelectContent>
        </Select>
        <Input
          type="date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="w-[160px] h-10 rounded-xl"
          data-testid="filter-date"
        />
        {(vendeurFilter !== 'all' || statusFilter !== 'all' || dateFilter) && (
          <Button
            variant="ghost"
            size="sm"
            className="h-10 text-xs text-slate-500 flex items-center gap-1"
            onClick={() => { setVendeurFilter('all'); setStatusFilter('all'); setDateFilter(''); }}
            data-testid="clear-filters"
          >
            <X className="w-3.5 h-3.5" /> Effacer les filtres
          </Button>
        )}
      </div>

      {/* Leads count */}
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-slate-500">{filtered.length} lead(s)</p>
        {selectMode && filtered.length > 0 && (
          <button onClick={toggleSelectAllFiltered} className="text-xs font-medium text-emerald-600 hover:text-emerald-700" data-testid="select-all-filtered-btn">
            {filtered.every(l => selectedIds.has(l.id)) ? 'Tout désélectionner' : `Sélectionner les ${filtered.length} affichés`}
          </button>
        )}
      </div>

      {/* Leads List - Card style for mobile */}
      <div className="space-y-3 pb-16">
        {filtered.map((lead) => (
          <div
            key={lead.id}
            className={`bg-white rounded-2xl border shadow-sm p-4 hover:shadow-md transition-all cursor-pointer flex items-start gap-3 ${
              selectMode && selectedIds.has(lead.id) ? 'border-emerald-400 ring-1 ring-emerald-300' : 'border-slate-200/60'
            }`}
            onClick={() => selectMode ? toggleLeadSelect(lead.id) : openEdit(lead)}
            data-testid={`lead-card-${lead.id}`}
          >
            {selectMode && (
              <Checkbox checked={selectedIds.has(lead.id)} onCheckedChange={() => toggleLeadSelect(lead.id)} className="mt-1 shrink-0" data-testid={`lead-select-${lead.id}`} />
            )}
            <div className="flex-1 min-w-0">
            <div className="flex items-start justify-between">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 mb-1">
                  <h3 className="font-semibold text-slate-800 text-sm truncate">{lead.full_name}</h3>
                  <span className={
                    lead.status === 'Inscrit' ? 'badge-inscrit' :
                    lead.status === 'Potentiel' ? 'badge-potentiel' :
                    lead.status === 'Participant' ? 'badge-participant' :
                    lead.status === 'Pa enterese ditou' ? 'badge-pa-enterese' : 'badge-tres-interesse'
                  }>
                    {lead.status}
                  </span>
                </div>
                {getTagBadge(lead) && (
                  <span className="inline-block bg-purple-50 text-purple-700 border border-purple-200 text-[11px] font-medium px-2 py-0.5 rounded-full mb-1">
                    {getTagBadge(lead)}
                  </span>
                )}
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 mt-2">
                  <span className="flex items-center gap-1"><Phone className="w-3 h-3" />{lead.phone}</span>
                  {lead.email && <span className="flex items-center gap-1"><Mail className="w-3 h-3" />{lead.email}</span>}
                  <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{lead.address}</span>
                  <span className="flex items-center gap-1"><Calendar className="w-3 h-3" />{lead.date}</span>
                </div>
                {isAdmin && (
                  <p className="text-xs text-emerald-600 mt-1 font-medium">
                    Vendeur: {vendeurMap[lead.vendeur_id] || 'N/A'}
                  </p>
                )}
              </div>
            </div>
            {lead.promise_date && lead.status === 'Très intéressé' && (
              <div className="mt-2 text-xs text-amber-600 bg-amber-50 rounded-lg px-2 py-1 inline-block">
                Promesse: {lead.promise_date}
              </div>
            )}
            </div>
          </div>
        ))}
        {filtered.length === 0 && (
          <div className="text-center py-16 text-slate-400">
            <p className="font-medium">Aucun lead trouvé</p>
          </div>
        )}
      </div>

      {selectMode && selectedIds.size > 0 && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 bg-slate-900 text-white rounded-2xl shadow-lg px-5 py-3 flex items-center gap-4" data-testid="transfer-bar">
          <span className="text-sm font-medium">{selectedIds.size} sélectionné(s)</span>
          <Button size="sm" className="btn-primary h-9 text-xs flex items-center gap-1.5" onClick={openTransfer} data-testid="open-transfer-btn">
            <ArrowRightLeft className="w-3.5 h-3.5" /> Transférer
          </Button>
        </div>
      )}

      {/* Add/Edit Dialog */}
      <Dialog open={showForm} onOpenChange={setShowForm}>
        <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>
              {editLead ? 'Modifier le lead' : 'Nouveau lead'}
            </DialogTitle>
            <DialogDescription>
              {editLead ? 'Modifiez les informations du lead' : 'Remplissez les informations du lead'}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-500">Date *</Label>
                <Input type="date" value={formData.date} onChange={e => setFormData({...formData, date: e.target.value})} className="input-field mt-1" data-testid="lead-date" required />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-500">Statut *</Label>
                <Select value={formData.status} onValueChange={v => setFormData({...formData, status: v})}>
                  <SelectTrigger className="input-field mt-1" data-testid="lead-status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Potentiel">Potentiel</SelectItem>
                    <SelectItem value="Très intéressé">Très intéressé</SelectItem>
                    <SelectItem value="Inscrit">Inscrit</SelectItem>
                    <SelectItem value="Participant">Participant</SelectItem>
                    <SelectItem value="Pa enterese ditou">Pa enterese ditou</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div>
              <Label className="text-xs font-semibold text-slate-500">Nom complet *</Label>
              <Input value={formData.full_name} onChange={e => setFormData({...formData, full_name: e.target.value})} className="input-field mt-1" placeholder="Nom complet" data-testid="lead-fullname" required />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-500">Téléphone *</Label>
                <Input value={formData.phone} onChange={e => setFormData({...formData, phone: e.target.value})} className="input-field mt-1" placeholder="Téléphone" data-testid="lead-phone" required />
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-500">Email</Label>
                <Input type="email" value={formData.email} onChange={e => setFormData({...formData, email: e.target.value})} className="input-field mt-1" placeholder="Email" data-testid="lead-email" />
              </div>
            </div>
            <div>
              <Label className="text-xs font-semibold text-slate-500">Adresse{formData.status !== 'Pa enterese ditou' && ' *'}</Label>
              <Input value={formData.address} onChange={e => setFormData({...formData, address: e.target.value})} className="input-field mt-1" placeholder="Adresse" data-testid="lead-address" required={formData.status !== 'Pa enterese ditou'} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <Label className="text-xs font-semibold text-slate-500">Mode de paiement{formData.status !== 'Pa enterese ditou' && ' *'}</Label>
                <Select value={formData.payment_method} onValueChange={v => setFormData({...formData, payment_method: v})}>
                  <SelectTrigger className="input-field mt-1" data-testid="lead-payment">
                    <SelectValue placeholder="Choisir..." />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="MONCASH">MONCASH</SelectItem>
                    <SelectItem value="NATCASH">NATCASH</SelectItem>
                    <SelectItem value="LOCAL">LOCAL</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label className="text-xs font-semibold text-slate-500">Profession</Label>
                <Input value={formData.profession} onChange={e => setFormData({...formData, profession: e.target.value})} className="input-field mt-1" placeholder="Profession" data-testid="lead-profession" />
              </div>
            </div>
            {isAdmin && (
              <div>
                <Label className="text-xs font-semibold text-slate-500">Vendeur *</Label>
                <Select value={formData.vendeur_id} onValueChange={v => setFormData({...formData, vendeur_id: v})}>
                  <SelectTrigger className="input-field mt-1" data-testid="lead-vendeur">
                    <SelectValue placeholder="Choisir vendeur..." />
                  </SelectTrigger>
                  <SelectContent>
                    {vendeurs
                      // A vendeur excluded from this marathon, or deactivated (no longer
                      // with the company), can't be picked for a new assignment — but
                      // stays visible if a lead is already theirs so editing that lead
                      // doesn't show a blank/broken selection.
                      .filter(v => v.id === formData.vendeur_id || (v.active !== false && !(selectedMarathon?.excluded_vendeurs || []).includes(v.id)))
                      .map(v => (
                        <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>
                      ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {formData.status === 'Très intéressé' && (
              <div>
                <Label className="text-xs font-semibold text-slate-500">Date promesse</Label>
                <Input type="date" value={formData.promise_date} onChange={e => setFormData({...formData, promise_date: e.target.value})} className="input-field mt-1" data-testid="lead-promise-date" />
              </div>
            )}
            {editLead && formData.status === 'Très intéressé' && (
              <Button
                type="button"
                variant="outline"
                className="w-full h-11 rounded-xl text-sm flex items-center justify-center gap-2 border-emerald-200 text-emerald-700 hover:bg-emerald-50"
                onClick={handleGenerateFicha}
                disabled={generatingFicha}
                data-testid="lead-generate-ficha-btn"
              >
                <FileText className="w-4 h-4" />
                {generatingFicha ? 'Génération...' : "Générer la fiche d'inscription"}
              </Button>
            )}
            <div>
              <Label className="text-xs font-semibold text-slate-500">Commentaires</Label>
              <Textarea value={formData.comments} onChange={e => setFormData({...formData, comments: e.target.value})} className="rounded-xl mt-1" placeholder="Commentaires..." data-testid="lead-comments" />
            </div>
            <div className="flex gap-3 pt-2">
              <Button type="button" variant="outline" className="flex-1 h-12 rounded-xl" onClick={() => setShowForm(false)}>
                Annuler
              </Button>
              <Button type="submit" className="btn-primary flex-1" data-testid="lead-submit-btn">
                {editLead ? 'Modifier' : 'Ajouter'}
              </Button>
            </div>
            {editLead && (
              <Button
                type="button"
                variant="ghost"
                className="w-full text-red-500 hover:text-red-600 hover:bg-red-50 h-10 rounded-xl text-sm"
                onClick={() => { handleDelete(editLead.id); setShowForm(false); }}
                data-testid="lead-delete-btn"
              >
                Supprimer ce lead
              </Button>
            )}
          </form>
        </DialogContent>
      </Dialog>

      {/* Ficha d'inscription preview */}
      <Dialog open={!!fichaPreviewUrl} onOpenChange={(open) => !open && closeFichaPreview()}>
        <DialogContent className="max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Fiche d'inscription</DialogTitle>
            <DialogDescription>Vérifiez avant de télécharger ou d'envoyer au lead</DialogDescription>
          </DialogHeader>
          {fichaPreviewUrl && (
            <iframe src={fichaPreviewUrl} title="Fiche d'inscription" className="w-full h-96 rounded-xl border border-slate-200" />
          )}
          <div className="flex gap-3 pt-2">
            <Button type="button" variant="outline" className="flex-1 h-11 rounded-xl" onClick={closeFichaPreview}>
              Fermer
            </Button>
            <Button
              type="button"
              className="btn-primary flex-1 flex items-center justify-center gap-2"
              onClick={() => fichaPdf?.save(fichaFileName)}
              data-testid="ficha-download-btn"
            >
              <Download className="w-4 h-4" /> Télécharger
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Transfer selected leads to another marathon */}
      <Dialog open={showTransfer} onOpenChange={setShowTransfer}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Transférer {selectedIds.size} lead(s)</DialogTitle>
            <DialogDescription>Le vendeur et le statut de chaque lead restent inchangés</DialogDescription>
          </DialogHeader>
          <div>
            <Label className="text-xs font-semibold text-slate-500">Marathon de destination</Label>
            <Select value={transferTargetId} onValueChange={setTransferTargetId}>
              <SelectTrigger className="input-field mt-1" data-testid="transfer-target-select">
                <SelectValue placeholder="Choisir..." />
              </SelectTrigger>
              <SelectContent>
                {otherMarathons.map(m => (
                  <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex gap-3 pt-2">
            <Button type="button" variant="outline" className="flex-1 h-12 rounded-xl" onClick={() => setShowTransfer(false)}>Annuler</Button>
            <Button type="button" className="btn-primary flex-1" onClick={handleTransfer} disabled={transferring} data-testid="transfer-confirm-btn">
              {transferring ? 'Transfert...' : 'Transférer'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Export des leads — format et statuts à inclure */}
      <Dialog open={showExportDialog} onOpenChange={setShowExportDialog}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Exporter les leads</DialogTitle>
            <DialogDescription>Choisissez le format et les statuts à inclure</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div>
              <Label className="text-xs font-semibold text-slate-500 mb-1.5 block">Format</Label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant={exportFormat === 'pdf' ? 'default' : 'outline'}
                  className={`flex-1 h-9 rounded-lg ${exportFormat === 'pdf' ? 'btn-primary' : ''}`}
                  onClick={() => setExportFormat('pdf')}
                  data-testid="export-format-pdf"
                >
                  PDF
                </Button>
                <Button
                  type="button"
                  variant={exportFormat === 'csv' ? 'default' : 'outline'}
                  className={`flex-1 h-9 rounded-lg ${exportFormat === 'csv' ? 'btn-primary' : ''}`}
                  onClick={() => setExportFormat('csv')}
                  data-testid="export-format-csv"
                >
                  CSV
                </Button>
              </div>
            </div>
            <div>
              <Label className="text-xs font-semibold text-slate-500 mb-1.5 block">Statuts à inclure</Label>
              <div className="space-y-1.5">
                {EXPORT_STATUSES.map(status => {
                  const checked = exportStatuses.has(status);
                  return (
                    <button
                      key={status}
                      type="button"
                      onClick={() => toggleExportStatus(status)}
                      data-testid={`export-status-${status}`}
                      className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-left transition-colors ${checked ? 'bg-emerald-50/70' : 'hover:bg-slate-50'}`}
                    >
                      <Checkbox checked={checked} onCheckedChange={() => toggleExportStatus(status)} />
                      <span className={`flex-1 text-sm ${checked ? 'text-slate-800 font-medium' : 'text-slate-500'}`}>{status}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
          <div className="flex gap-3 pt-2">
            <Button type="button" variant="outline" className="flex-1 h-12 rounded-xl" onClick={() => setShowExportDialog(false)}>Annuler</Button>
            <Button type="button" className="btn-primary flex-1" onClick={handleExport} disabled={exportingList} data-testid="export-confirm-btn">
              {exportingList ? 'Export...' : 'Exporter'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
