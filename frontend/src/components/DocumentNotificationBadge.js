import { useAuth } from '@/contexts/AuthContext';

export default function DocumentNotificationBadge() {
  const { newDocumentSharesCount } = useAuth();
  if (!newDocumentSharesCount) return null;
  return (
    <span
      className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center ring-2 ring-white animate-pulse"
      data-testid="document-notification-badge"
    >
      {newDocumentSharesCount > 9 ? '9+' : newDocumentSharesCount}
    </span>
  );
}
