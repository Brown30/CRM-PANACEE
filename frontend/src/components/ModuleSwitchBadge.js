import { useAuth } from '@/contexts/AuthContext';

// Used on the generic "Changer de module" buttons scattered across every
// layout, which don't know which module they're heading back to — so it
// sums every kind of unseen-thing count (new tasks, new shared documents)
// into one dot. The module-chooser's own cards show each source separately
// instead (TaskNotificationBadge / DocumentNotificationBadge).
export default function ModuleSwitchBadge() {
  const { newTasksCount, newDocumentSharesCount } = useAuth();
  const count = (newTasksCount || 0) + (newDocumentSharesCount || 0);
  if (!count) return null;
  return (
    <span
      className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white animate-pulse"
      data-testid="module-switch-badge"
    >
      {count > 9 ? '9+' : count}
    </span>
  );
}
