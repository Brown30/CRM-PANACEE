import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { Button } from '@/components/ui/button';
import { LayoutDashboard, Wallet, GraduationCap, LogOut, ChevronRight, ClipboardList, Gauge, FolderOpen } from 'lucide-react';
import TaskNotificationBadge from '@/components/TaskNotificationBadge';
import DocumentNotificationBadge from '@/components/DocumentNotificationBadge';

export default function ChooseModulePage() {
  const { user, logout, canAccessFinance, canAccessPedagogie, isProfesseur, isDirecteurPedagogique } = useAuth();
  const navigate = useNavigate();

  // Every module is its own separate space, picked here first — nobody lands
  // straight in one anymore, even someone with just a single real choice
  // besides Productivité (everyone has that one, since everyone has their
  // own tasks).
  const cards = [];
  if (isProfesseur) {
    cards.push({
      key: 'programme', to: '/mon-programme', icon: ClipboardList, color: 'teal',
      title: 'Mon programme', subtitle: 'Vos cours, présences et programme pédagogique'
    });
  }
  if (!isProfesseur && !isDirecteurPedagogique) {
    cards.push({
      key: 'crm', to: user?.role === 'vendeur' ? '/vendeur-home' : '/select-marathon', icon: LayoutDashboard, color: 'emerald',
      title: 'CRM Commercial', subtitle: 'Leads, ventes, présence, paiements par vendeur'
    });
  }
  if (canAccessFinance) {
    cards.push({
      key: 'finance', to: '/finance', icon: Wallet, color: 'blue',
      title: 'Module Financier', subtitle: "Vue d'ensemble des finances de l'école"
    });
  }
  if (canAccessPedagogie) {
    cards.push({
      key: 'pedagogie', to: '/pedagogie', icon: GraduationCap, color: 'purple',
      title: 'Pédagogie et Contrôle', subtitle: 'Présence aux cours, programmes des responsables'
    });
  }
  cards.push({
    key: 'productivite', to: '/taches', icon: Gauge, color: 'indigo',
    title: 'Productivité', subtitle: 'Vos tâches et votre note de productivité'
  });
  // Shared file space (contrats, flyers, documents de l'école...) — same as
  // Productivité, everyone gets it regardless of role.
  cards.push({
    key: 'documents', to: '/documents', icon: FolderOpen, color: 'sky',
    title: 'Documents', subtitle: 'Contrats, flyers, documents partagés'
  });

  const COLOR_CLASSES = {
    emerald: 'bg-emerald-50 text-emerald-600',
    blue: 'bg-blue-50 text-blue-600',
    purple: 'bg-purple-50 text-purple-600',
    teal: 'bg-teal-50 text-teal-600',
    indigo: 'bg-indigo-50 text-indigo-600',
    sky: 'bg-sky-50 text-sky-600',
  };

  return (
    <div className="min-h-screen bg-slate-50 p-4 md:p-8" data-testid="choose-module-page">
      <div className="max-w-xl mx-auto">
        <div className="flex items-center justify-between mb-8">
          <div>
            <p className="text-sm text-slate-500">Bonjour,</p>
            <h1 className="text-2xl font-bold text-slate-900" style={{ fontFamily: "'Outfit', sans-serif" }}>
              {user?.name}
            </h1>
          </div>
          <Button variant="ghost" size="icon" onClick={() => { logout(); navigate('/login'); }} data-testid="logout-btn" className="text-slate-400 hover:text-red-500">
            <LogOut className="w-5 h-5" />
          </Button>
        </div>

        <div className="mb-6">
          <h2 className="text-lg font-semibold text-slate-800 mb-1" style={{ fontFamily: "'Outfit', sans-serif" }}>
            Choisir un module
          </h2>
          <p className="text-sm text-slate-500">Où voulez-vous aller ?</p>
        </div>

        <div className="space-y-3">
          {cards.map(c => {
            const Icon = c.icon;
            return (
              <button
                key={c.key}
                onClick={() => navigate(c.to)}
                data-testid={`choose-${c.key}-btn`}
                className="relative w-full bg-white border border-slate-200/60 shadow-sm rounded-2xl p-5 text-left hover:shadow-md hover:-translate-y-0.5 transition-all duration-300 flex items-center gap-4"
              >
                <div className={`relative w-12 h-12 rounded-xl flex items-center justify-center shrink-0 ${COLOR_CLASSES[c.color]}`}>
                  <Icon className="w-6 h-6" />
                  {c.key === 'productivite' && <TaskNotificationBadge />}
                  {c.key === 'documents' && <DocumentNotificationBadge />}
                </div>
                <div className="flex-1">
                  <p className="font-semibold text-slate-800 text-base" style={{ fontFamily: "'Outfit', sans-serif" }}>{c.title}</p>
                  <p className="text-xs text-slate-400 mt-0.5">{c.subtitle}</p>
                </div>
                <ChevronRight className="w-5 h-5 text-slate-300" />
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
