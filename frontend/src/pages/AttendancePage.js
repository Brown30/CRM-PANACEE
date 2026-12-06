import { useState, useEffect, useCallback, useMemo } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import {
  Search, CalendarCheck, Phone, Check, X, Download, Users, CheckCircle2, CircleDotDashed, CircleDashed
} from 'lucide-react';
import { toast } from 'sonner';
import NoMarathonFallback from '@/components/NoMarathonFallback';
import { buildInscritosListPdf, buildInscritosListCsv, downloadCsvFile } from '@/lib/inscritosExport';
import { slugifyFileName } from '@/lib/certificate';

const todayStr = () => new Date().toISOString().split('T')[0];
const dateStorageKey = (marathonId) => `panacee_attendance_date_${marathonId}`;

export default function AttendancePage() {
  const { api, selectedMarathon, canManageAttendance } = useAuth();
  // Remember the last date picked per marathon — otherwise leaving and coming back
  // to this page silently resets to today, which looks like the day's attendance
  // (and its X/Y count) vanished when it was really just showing a different date.
  const [date, setDate] = useState(() => {
    if (!selectedMarathon) return todayStr();
    return localStorage.getItem(dateStorageKey(selectedMarathon.id)) || todayStr();
  });
  const [roster, setRoster] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [savingId, setSavingId] = useState(null);

  // Course-wide report (présence + paiement) — independent of the date
  // picker above, which is only for marking a specific day's attendance.
  const [overviewRows, setOverviewRows] = useState([]);
  const [overviewVendeurs, setOverviewVendeurs] = useState([]);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [participationFee, setParticipationFee] = useState(0);
  const [overviewAttendanceFilter, setOverviewAttendanceFilter] = useState('all');
  const [overviewPaymentFilter, setOverviewPaymentFilter] = useState('all');
  const [overviewVendeurFilter, setOverviewVendeurFilter] = useState('all');
  const [showOverviewExport, setShowOverviewExport] = useState(false);
  const [overviewExportFormat, setOverviewExportFormat] = useState('pdf');

  useEffect(() => {
    if (selectedMarathon) {
      const saved = localStorage.getItem(dateStorageKey(selectedMarathon.id));
      setDate(saved || todayStr());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMarathon?.id]);

  const changeDate = (newDate) => {
    setDate(newDate);
    if (selectedMarathon) localStorage.setItem(dateStorageKey(selectedMarathon.id), newDate);
  };

  const loadRoster = useCallback(async () => {
    if (!selectedMarathon) return;
    const { data } = await api.get('/attendance', { params: { marathon_id: selectedMarathon.id, date } });
    setRoster(data.roster || []);
  }, [api, selectedMarathon, date]);

  const fetchRoster = useCallback(async () => {
    if (!selectedMarathon) { setLoading(false); return; }
    setLoading(true);
    try {
      await loadRoster();
    } catch { toast.error('Erreur chargement'); }
    setLoading(false);
  }, [selectedMarathon, loadRoster]);

  useEffect(() => { fetchRoster(); }, [fetchRoster]);

  const fetchOverview = useCallback(async () => {
    if (!selectedMarathon) { setOverviewLoading(false); return; }
    setOverviewLoading(true);
    try {
      const [ovRes, marRes, vRes] = await Promise.all([
        api.get('/attendance/overview', { params: { marathon_id: selectedMarathon.id } }),
        api.get(`/marathons/${selectedMarathon.id}`),
        api.get('/users/vendeurs', { params: { marathon_id: selectedMarathon.id } })
      ]);
      setOverviewRows(ovRes.data.rows || []);
      setParticipationFee(Number(marRes.data.marathon?.participation_fee || 0));
      setOverviewVendeurs(vRes.data.vendeurs || []);
    } catch { toast.error("Erreur chargement de la vue d'ensemble"); }
    setOverviewLoading(false);
  }, [api, selectedMarathon]);

  useEffect(() => { fetchOverview(); }, [fetchOverview]);

  // Same rule already used on the Paiements page: "complete" only means
  // anything once a participation fee is configured for the course.
  const getPaymentStatus = (row) => {
    if (row.participation_paid <= 0) return 'none';
    if (participationFee > 0 && row.participation_paid >= participationFee) return 'complete';
    return 'partial';
  };

  const filteredOverview = useMemo(() => overviewRows
    .filter(r => overviewVendeurFilter === 'all' || r.vendeur_id === overviewVendeurFilter)
    .filter(r => overviewAttendanceFilter === 'all' || (overviewAttendanceFilter === 'participated' ? r.attended : !r.attended))
    .filter(r => overviewPaymentFilter === 'all' || getPaymentStatus(r) === overviewPaymentFilter),
  // eslint-disable-next-line react-hooks/exhaustive-deps
  [overviewRows, overviewVendeurFilter, overviewAttendanceFilter, overviewPaymentFilter, participationFee]);

  const totalParticipated = overviewRows.filter(r => r.attended).length;
  const paymentCounts = overviewRows.reduce((acc, r) => {
    acc[getPaymentStatus(r)]++;
    return acc;
  }, { complete: 0, partial: 0, none: 0 });

  const PAYMENT_LABEL = { complete: 'Payé intégralement', partial: 'Payé partiellement', none: 'Rien payé' };

  const handleOverviewExport = () => {
    const rows = filteredOverview.map(r => ({
      full_name: r.full_name,
      phone: r.phone,
      vendeur_name: r.vendeur_name,
      attendance_label: r.attended ? 'A participé' : "N'a pas participé",
      payment_label: PAYMENT_LABEL[getPaymentStatus(r)]
    }));
    const columns = [
      { key: 'full_name', label: 'Nom complet', width: 160 },
      { key: 'phone', label: 'Téléphone', width: 110 },
      { key: 'vendeur_name', label: 'Vendeur', width: 100 },
      { key: 'attendance_label', label: 'Présence', width: 120 },
      { key: 'payment_label', label: 'Paiement', width: 120 },
    ];
    const filenameBase = `Presence_Paiement_${slugifyFileName(selectedMarathon.name)}`;
    if (overviewExportFormat === 'csv') {
      downloadCsvFile(buildInscritosListCsv({ rows, columns }), `${filenameBase}.csv`);
    } else {
      const pdf = buildInscritosListPdf({
        title: 'Présence et paiement',
        subtitle: `${selectedMarathon.name} (${selectedMarathon.formation})`,
        rows, columns
      });
      pdf.save(`${filenameBase}.pdf`);
    }
    setShowOverviewExport(false);
  };

  const toggle = async (row) => {
    const previous = row.present;
    const newPresent = row.present !== true;
    setSavingId(row.lead_id);
    setRoster(prev => prev.map(r => r.lead_id === row.lead_id
      ? { ...r, present: newPresent, status: newPresent && r.status === 'Inscrit' ? 'Participant' : r.status }
      : r
    ));
    try {
      await api.post('/attendance/mark', {
        marathon_id: selectedMarathon.id,
        lead_id: row.lead_id,
        date,
        present: newPresent
      });
      // Whether unmarking reverts the lead's status back to Inscrit depends on whether
      // they're still present on any other day — that's only known server-side, so
      // re-sync from the server instead of guessing it in the optimistic update above.
      // (loadRoster, not fetchRoster — this shouldn't flip the full-page loading spinner.)
      await loadRoster();
    } catch (err) {
      toast.error(err.message || 'Erreur enregistrement');
      setRoster(prev => prev.map(r => r.lead_id === row.lead_id ? { ...r, present: previous, status: row.status } : r));
    }
    setSavingId(null);
  };

  const filtered = roster
    .filter(r => r.full_name?.toLowerCase().includes(searchTerm.toLowerCase()))
    .filter(r => statusFilter === 'all' || r.status === statusFilter);
  const presentCount = roster.filter(r => r.present === true).length;

  if (loading) return (
    <div className="flex justify-center py-20">
      <div className="w-8 h-8 border-3 border-emerald-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );

  if (!selectedMarathon) return <NoMarathonFallback />;

  if (!canManageAttendance) return (
    <div className="p-4 md:p-6 text-center py-20 text-slate-400">
      <p className="font-medium">Accès non autorisé</p>
    </div>
  );

  return (
    <div className="p-4 md:p-6 space-y-4" data-testid="attendance-page">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <h2 className="text-xl font-bold text-slate-900 flex items-center gap-2" style={{ fontFamily: "'Outfit', sans-serif" }}>
          <CalendarCheck className="w-5 h-5 text-emerald-500" /> Présence
        </h2>
        <Input
          type="date"
          value={date}
          onChange={e => changeDate(e.target.value)}
          className="w-[160px] h-10 rounded-xl"
          data-testid="attendance-date"
        />
      </div>

      {/* Vue d'ensemble — présence + paiement sur tout le cours, pas juste le
          jour sélectionné ci-dessous. Lecture seule : rien ici ne modifie une
          présence, c'est uniquement pour voir et exporter. */}
      <div className="bg-white rounded-2xl border border-slate-200/60 shadow-sm p-4 space-y-4" data-testid="attendance-overview">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className="font-semibold text-slate-800 text-sm" style={{ fontFamily: "'Outfit', sans-serif" }}>
            Vue d'ensemble — {selectedMarathon.name}
          </h3>
          <Button variant="outline" size="sm" className="h-8 text-xs rounded-lg flex items-center gap-1.5" onClick={() => setShowOverviewExport(true)} data-testid="overview-export-btn">
            <Download className="w-3.5 h-3.5" /> Exporter
          </Button>
        </div>

        {overviewLoading ? (
          <div className="flex justify-center py-6">
            <div className="w-5 h-5 border-3 border-emerald-500 border-t-transparent rounded-full animate-spin" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 md:grid-cols-5 gap-2">
              <div className="bg-slate-50 rounded-xl p-3">
                <div className="flex items-center gap-1.5 text-slate-400"><Users className="w-3.5 h-3.5" /><p className="text-xs">Disponibles</p></div>
                <p className="text-xl font-bold text-slate-900 mt-1">{overviewRows.length}</p>
              </div>
              <div className="bg-slate-50 rounded-xl p-3">
                <div className="flex items-center gap-1.5 text-emerald-500"><Users className="w-3.5 h-3.5" /><p className="text-xs">Ont participé</p></div>
                <p className="text-xl font-bold text-emerald-600 mt-1">{totalParticipated}</p>
              </div>
              <div className="bg-slate-50 rounded-xl p-3">
                <div className="flex items-center gap-1.5 text-emerald-500"><CheckCircle2 className="w-3.5 h-3.5" /><p className="text-xs">Payé intégral.</p></div>
                <p className="text-xl font-bold text-emerald-600 mt-1">{paymentCounts.complete}</p>
              </div>
              <div className="bg-slate-50 rounded-xl p-3">
                <div className="flex items-center gap-1.5 text-amber-500"><CircleDotDashed className="w-3.5 h-3.5" /><p className="text-xs">Payé partiel.</p></div>
                <p className="text-xl font-bold text-amber-600 mt-1">{paymentCounts.partial}</p>
              </div>
              <div className="bg-slate-50 rounded-xl p-3">
                <div className="flex items-center gap-1.5 text-red-400"><CircleDashed className="w-3.5 h-3.5" /><p className="text-xs">Rien payé</p></div>
                <p className="text-xl font-bold text-red-500 mt-1">{paymentCounts.none}</p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Select value={overviewAttendanceFilter} onValueChange={setOverviewAttendanceFilter}>
                <SelectTrigger className="w-[180px] h-9 text-xs rounded-lg" data-testid="overview-attendance-filter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Présence : tous</SelectItem>
                  <SelectItem value="participated">A participé</SelectItem>
                  <SelectItem value="not_participated">N'a pas participé</SelectItem>
                </SelectContent>
              </Select>
              <Select value={overviewPaymentFilter} onValueChange={setOverviewPaymentFilter}>
                <SelectTrigger className="w-[180px] h-9 text-xs rounded-lg" data-testid="overview-payment-filter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Paiement : tous</SelectItem>
                  <SelectItem value="complete">Payé intégralement</SelectItem>
                  <SelectItem value="partial">Payé partiellement</SelectItem>
                  <SelectItem value="none">Rien payé</SelectItem>
                </SelectContent>
              </Select>
              {overviewVendeurs.length > 0 && (
                <Select value={overviewVendeurFilter} onValueChange={setOverviewVendeurFilter}>
                  <SelectTrigger className="w-[160px] h-9 text-xs rounded-lg" data-testid="overview-vendeur-filter">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Tous les vendeurs</SelectItem>
                    {overviewVendeurs.map(v => <SelectItem key={v.id} value={v.id}>{v.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div className="space-y-1.5" data-testid="overview-list">
              <p className="text-xs text-slate-400">{filteredOverview.length} résultat(s)</p>
              {filteredOverview.map(row => {
                const pStatus = getPaymentStatus(row);
                return (
                  <div key={row.lead_id} className="flex items-center gap-3 px-3 py-2 rounded-xl bg-slate-50 flex-wrap" data-testid={`overview-row-${row.lead_id}`}>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-slate-800 truncate">{row.full_name}</p>
                      <span className="flex items-center gap-1 text-xs text-slate-400">
                        <Phone className="w-3 h-3" />{row.phone}{row.vendeur_name ? ` · ${row.vendeur_name}` : ''}
                      </span>
                    </div>
                    <span className={row.attended ? 'badge-participant' : 'badge-inscrit'}>
                      {row.attended ? 'A participé' : "N'a pas participé"}
                    </span>
                    <span className={`text-xs font-semibold px-2 py-1 rounded-full ${
                      pStatus === 'complete' ? 'bg-emerald-100 text-emerald-700' : pStatus === 'partial' ? 'bg-amber-100 text-amber-700' : 'bg-red-100 text-red-600'
                    }`}>
                      {PAYMENT_LABEL[pStatus]}
                    </span>
                  </div>
                );
              })}
              {filteredOverview.length === 0 && (
                <p className="text-center text-sm text-slate-400 py-6">Aucun résultat pour ce filtre</p>
              )}
            </div>
          </>
        )}
      </div>

      {/* Marquer la présence d'une date précise — ce qui suit ne change rien
          à la vue d'ensemble ci-dessus, qui couvre tout le cours. */}
      <p className="text-sm text-slate-500">{selectedMarathon.name} — {presentCount}/{roster.length} présent(s) le {date}</p>

      <div className="flex flex-wrap gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400" />
          <Input
            placeholder="Rechercher un nom..."
            value={searchTerm}
            onChange={e => setSearchTerm(e.target.value)}
            className="pl-10 h-10 rounded-xl"
            data-testid="attendance-search"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[160px] h-10 rounded-xl" data-testid="attendance-status-filter">
            <SelectValue placeholder="Statut" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Tous</SelectItem>
            <SelectItem value="Inscrit">Inscrit</SelectItem>
            <SelectItem value="Participant">Participant</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-2">
        {filtered.map(row => (
          <button
            key={row.lead_id}
            type="button"
            onClick={() => toggle(row)}
            disabled={savingId === row.lead_id}
            className={`w-full flex items-center gap-3 p-4 rounded-2xl border shadow-sm text-left transition-all disabled:opacity-60 ${
              row.present === true
                ? 'bg-emerald-50 border-emerald-200'
                : 'bg-white border-slate-200/60 hover:shadow-md'
            }`}
            data-testid={`attendance-row-${row.lead_id}`}
          >
            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${row.present === true ? 'bg-emerald-500' : 'bg-slate-100'}`}>
              {row.present === true ? <Check className="w-4 h-4 text-white" /> : <X className="w-4 h-4 text-slate-400" />}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-slate-800 truncate">{row.full_name}</p>
              <span className="flex items-center gap-1 text-xs text-slate-400">
                <Phone className="w-3 h-3" />{row.phone}
              </span>
            </div>
            <span className={row.status === 'Participant' ? 'badge-participant' : 'badge-inscrit'}>
              {row.status}
            </span>
          </button>
        ))}
        {filtered.length === 0 && (
          <div className="text-center py-16 text-slate-400">
            <CalendarCheck className="w-10 h-10 mx-auto mb-2 text-slate-300" />
            <p className="font-medium">Aucun inscrit pour cette maratona</p>
          </div>
        )}
      </div>

      <Dialog open={showOverviewExport} onOpenChange={setShowOverviewExport}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle style={{ fontFamily: "'Outfit', sans-serif" }}>Exporter la vue d'ensemble</DialogTitle>
            <DialogDescription>Exporte exactement la liste filtrée ci-dessus ({filteredOverview.length} résultat(s))</DialogDescription>
          </DialogHeader>
          <div>
            <Label className="text-xs font-semibold text-slate-500 mb-1.5 block">Format</Label>
            <div className="flex gap-2">
              <Button
                type="button"
                variant={overviewExportFormat === 'pdf' ? 'default' : 'outline'}
                className={`flex-1 h-9 rounded-lg ${overviewExportFormat === 'pdf' ? 'btn-primary' : ''}`}
                onClick={() => setOverviewExportFormat('pdf')}
                data-testid="overview-export-format-pdf"
              >
                PDF
              </Button>
              <Button
                type="button"
                variant={overviewExportFormat === 'csv' ? 'default' : 'outline'}
                className={`flex-1 h-9 rounded-lg ${overviewExportFormat === 'csv' ? 'btn-primary' : ''}`}
                onClick={() => setOverviewExportFormat('csv')}
                data-testid="overview-export-format-csv"
              >
                CSV
              </Button>
            </div>
          </div>
          <div className="flex gap-3 pt-2">
            <Button type="button" variant="outline" className="flex-1 h-12 rounded-xl" onClick={() => setShowOverviewExport(false)}>Annuler</Button>
            <Button type="button" className="btn-primary flex-1" onClick={handleOverviewExport} data-testid="overview-export-confirm">Exporter</Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
