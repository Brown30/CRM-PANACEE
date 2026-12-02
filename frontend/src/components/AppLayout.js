import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { LayoutDashboard, Users, CalendarClock, Trophy, BarChart3, UserCog, LogOut, ChevronDown, Flag, User, MoreVertical, ClipboardList, Award, PhoneCall, CalendarCheck, Wallet, Percent, Banknote } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import InstallPrompt from '@/components/InstallPrompt';
import NotificationBell from '@/components/NotificationBell';
import TaskNotificationBadge from '@/components/TaskNotificationBadge';

export default function AppLayout() {
  const { user, logout, selectedMarathon, selectMarathon, isAdmin, isPedagogia, isDirecteurPedagogique, canManageAttendance, canManagePayments, canAccessFinance, canAccessPedagogie } = useAuth();
  const navigate = useNavigate();
  const isVendeur = user?.role === 'vendeur';
  // The Directeur Pédagogique gets the same restricted CRM-commercial nav as
  // a plain pedagogia grant — this module scopes them to Présence/Programme,
  // not the sales-facing CRM.
  const isPedagogieOnly = isPedagogia || isDirecteurPedagogique;

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const handleChangeMarathon = () => {
    if (!selectMarathon(null)) return;
    navigate('/select-marathon');
  };

  const navItems = [
    { to: '/', icon: LayoutDashboard, label: 'Dashboard', end: true },
    { to: '/leads', icon: Users, label: 'Leads' },
    { to: '/promesses', icon: CalendarClock, label: 'Promesses' },
    { to: '/ranking', icon: Trophy, label: 'Ranking' },
    { to: '/objectifs', icon: ClipboardList, label: 'Objectifs' },
    { to: '/methodologie', icon: PhoneCall, label: 'Méthodologie' },
  ];

  const adminItems = [
    { to: '/marathons', icon: Flag, label: 'Marathons' },
    { to: '/rapports', icon: BarChart3, label: 'Rapports' },
    { to: '/utilisateurs', icon: UserCog, label: 'Utilisateurs' },
    { to: '/payroll', icon: Banknote, label: 'Payroll' },
  ];

  const certificatesItem = { to: '/certificats', icon: Award, label: 'Certificats' };
  const presenceItem = { to: '/presence', icon: CalendarCheck, label: 'Présence' };
  const paymentsItem = { to: '/paiements', icon: Wallet, label: 'Paiements' };
  // "Paiement & Commission" replaced the old vendeur-facing Paiements view with a
  // self-contained report (own marathon picker, works on closed marathons too) —
  // the Paiements page itself is now only useful to whoever can actually log a
  // payment, so it drops out of the nav for a plain vendeur without that access.
  const commissionsItem = { to: '/commissions', icon: Percent, label: 'Paiement & Commission' };

  // A plain vendeur now reaches Paiement & Commission as its own module,
  // straight from the post-login screen, so it no longer needs a spot in the
  // CRM's own nav (the admin oversight view at /commissions is unaffected).
  const allItems = isPedagogieOnly
    ? [certificatesItem, ...(canManageAttendance ? [presenceItem] : [])]
    : isAdmin
      ? [...navItems, presenceItem, paymentsItem, commissionsItem, ...adminItems, certificatesItem]
      : [...navItems, ...(canManageAttendance ? [presenceItem] : []), ...(canManagePayments ? [paymentsItem] : [])];

  const bottomNavItems = isPedagogieOnly
    ? [certificatesItem, { to: '/profile', icon: User, label: 'Profile' }]
    : [
        { to: '/', icon: LayoutDashboard, label: 'Dashboard', end: true },
        { to: '/leads', icon: Users, label: 'Leads' },
        { to: '/profile', icon: User, label: 'Profile' },
      ];

  const bottomPaths = bottomNavItems.map(item => item.to);
  const moreItems = allItems.filter(item => !bottomPaths.includes(item.to));

  return (
    <div className="min-h-screen bg-slate-50" data-testid="app-layout">
      {/* Install Prompt */}
      <InstallPrompt />

      {/* Desktop Sidebar */}
      <aside className="hidden md:flex fixed left-0 top-0 bottom-0 w-64 bg-white border-r border-slate-200/60 flex-col z-30">
        {/* Logo */}
        <div className="p-5 border-b border-slate-100 flex items-center justify-between">
          <h1 className="text-xl font-bold text-slate-900" style={{ fontFamily: "'Outfit', sans-serif" }}>
            Panacée <span className="text-emerald-500">CRM</span>
          </h1>
          {isVendeur && <NotificationBell mode="vendeur" />}
          {isAdmin && <NotificationBell mode="admin" />}
        </div>

        {/* Marathon selector */}
        {!isPedagogieOnly && (
          <button onClick={handleChangeMarathon} className="mx-4 mt-4 p-3 bg-emerald-50 rounded-xl text-left hover:bg-emerald-100 transition-colors" data-testid="change-marathon-desktop">
            <p className="text-xs text-emerald-600 font-semibold uppercase tracking-wide">Marathon active</p>
            <div className="flex items-center justify-between mt-1">
              <p className="text-sm font-medium text-slate-800 truncate">{selectedMarathon?.name}</p>
              <ChevronDown className="w-4 h-4 text-emerald-500 shrink-0" />
            </div>
          </button>
        )}

        {(canAccessFinance || canAccessPedagogie || isVendeur) && (
          <button onClick={() => navigate((canAccessFinance || canAccessPedagogie) ? '/choose-module' : '/vendeur-home')} className="relative mx-4 mt-2 p-3 bg-blue-50 rounded-xl text-left hover:bg-blue-100 transition-colors flex items-center gap-2" data-testid="goto-finance-desktop">
            <Wallet className="w-4 h-4 text-blue-600 shrink-0" />
            <p className="text-sm font-medium text-blue-700">Changer de module</p>
            <TaskNotificationBadge />
          </button>
        )}

        {/* Nav */}
        <nav className="flex-1 p-4 space-y-1 overflow-y-auto">
          {allItems.map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200 ${
                  isActive ? 'bg-emerald-50 text-emerald-700' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50'
                }`
              }
              data-testid={`nav-${item.label.toLowerCase()}`}
            >
              <item.icon className="w-5 h-5" />
              {item.label}
            </NavLink>
          ))}
        </nav>

        {/* User info */}
        <div className="p-4 border-t border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-100 flex items-center justify-center shrink-0">
              <span className="text-sm font-bold text-emerald-700">{user?.name?.[0]}</span>
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-slate-800 truncate">{user?.name}</p>
              <p className="text-xs text-slate-400 capitalize">{user?.role?.replace('_', ' ')}</p>
            </div>
            <Button variant="ghost" size="icon" onClick={handleLogout} className="text-slate-400 hover:text-red-500 shrink-0" data-testid="logout-desktop">
              <LogOut className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </aside>

      {/* Mobile Header */}
      <header className="md:hidden sticky top-0 z-30 bg-white/80 backdrop-blur-xl border-b border-slate-200/50">
        <div className="flex items-center justify-between p-3">
          <div className="flex items-center gap-3">
            <h1 className="text-lg font-bold text-slate-900" style={{ fontFamily: "'Outfit', sans-serif" }}>
              Panacée <span className="text-emerald-500">CRM</span>
            </h1>
          </div>
          <div className="flex items-center gap-2">
            {!isPedagogieOnly && (
              <button onClick={handleChangeMarathon} className="text-xs bg-emerald-50 text-emerald-700 font-medium px-3 py-1.5 rounded-full max-w-[140px] truncate" data-testid="change-marathon-mobile">
                {selectedMarathon?.name}
              </button>
            )}
            {(canAccessFinance || canAccessPedagogie || isVendeur) && (
              <button onClick={() => navigate((canAccessFinance || canAccessPedagogie) ? '/choose-module' : '/vendeur-home')} className="relative text-xs bg-blue-50 text-blue-700 font-medium px-2.5 py-1.5 rounded-full shrink-0" data-testid="goto-finance-mobile">
                <Wallet className="w-3.5 h-3.5" />
                <TaskNotificationBadge />
              </button>
            )}
            {isVendeur && <NotificationBell mode="vendeur" />}
            {isAdmin && <NotificationBell mode="admin" />}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="text-slate-400 hover:text-slate-700 h-8 w-8 transition-colors">
                  <MoreVertical className="w-5 h-5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {moreItems.map(item => (
                  <DropdownMenuItem key={item.to} onClick={() => navigate(item.to)} className="flex items-center gap-3 py-3 cursor-pointer">
                    <item.icon className="w-4 h-4 text-emerald-600" />
                    <span className="font-medium text-slate-700">{item.label}</span>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="md:ml-64 pb-20 md:pb-6">
        <Outlet />
      </main>

      {/* Mobile Bottom Nav */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-xl border-t border-slate-200/50 shadow-[0_-4px_20px_rgba(0,0,0,0.05)] z-30 pb-safe">
        <div className="flex items-center justify-around px-2 py-1">
          {bottomNavItems.map(item => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex flex-col items-center justify-center w-full py-2 gap-1 rounded-xl transition-all duration-200 ${
                  isActive ? 'text-emerald-600 bg-emerald-50' : 'text-slate-500 hover:text-slate-700 hover:bg-slate-50'
                }`
              }
              data-testid={`mobile-nav-${item.label.toLowerCase()}`}
            >
              <item.icon className={`w-5 h-5 transition-transform duration-200`} />
              <span className="text-[10px] font-medium">{item.label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}
