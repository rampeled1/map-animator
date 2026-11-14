import React, { useState, useSyncExternalStore } from 'react';
import { CheckCircle2, Info, AlertTriangle, XCircle, X, RotateCcw } from 'lucide-react';
import {
  subscribeNotifications,
  getNotificationsSnapshot,
  dismissNotification,
  NotificationItem,
  NotificationType,
} from '../utils/notificationStore';

const TYPE_CONFIG: Record<
  NotificationType,
  {
    label: string;
    borderClass: string;
    badgeClass: string;
    iconClass: string;
    Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  }
> = {
  success: {
    label: 'Success',
    borderClass: 'border-emerald-500/60',
    badgeClass: 'bg-emerald-500/15 text-emerald-300',
    iconClass: 'text-emerald-400',
    Icon: CheckCircle2,
  },
  info: {
    label: 'Information',
    borderClass: 'border-sky-500/60',
    badgeClass: 'bg-sky-500/15 text-sky-300',
    iconClass: 'text-sky-400',
    Icon: Info,
  },
  warning: {
    label: 'Warning',
    borderClass: 'border-amber-500/60',
    badgeClass: 'bg-amber-500/15 text-amber-300',
    iconClass: 'text-amber-400',
    Icon: AlertTriangle,
  },
  error: {
    label: 'Error',
    borderClass: 'border-rose-500/70',
    badgeClass: 'bg-rose-500/20 text-rose-200',
    iconClass: 'text-rose-400',
    Icon: XCircle,
  },
};

const ToastCard: React.FC<{ item: NotificationItem }> = ({ item }) => {
  const cfg = TYPE_CONFIG[item.type];
  const Icon = cfg.Icon;
  const [isRetrying, setIsRetrying] = useState(false);

  const handleActionClick = async () => {
    if (!item.action || isRetrying) return;
    setIsRetrying(true);
    try {
      await item.action.onClick();
    } finally {
      setIsRetrying(false);
    }
  };

  return (
    <div
      role="status"
      aria-atomic="true"
      data-testid={`toast-${item.type}`}
      className={`pointer-events-auto flex items-start gap-2.5 rounded-xl bg-[#0f172a]/95 backdrop-blur-md border ${cfg.borderClass} px-3.5 py-3 shadow-2xl shadow-black/50 text-slate-100`}
    >
      <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${cfg.iconClass}`} aria-hidden={true} />

      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center gap-2">
          <span
            className={`inline-block text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${cfg.badgeClass}`}
          >
            {cfg.label}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-slate-100 break-words">{item.message}</p>

        {item.action && (
          <div className="pt-0.5">
            <button
              type="button"
              disabled={isRetrying}
              onClick={() => { void handleActionClick(); }}
              className="inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-teal-300 border border-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 transition-colors cursor-pointer disabled:cursor-not-allowed"
            >
              <RotateCcw className={`w-3 h-3 ${isRetrying ? 'animate-spin' : ''}`} aria-hidden={true} />
              <span>{isRetrying ? 'Retrying...' : item.action.label}</span>
            </button>
          </div>
        )}
      </div>

      <button
        type="button"
        onClick={() => dismissNotification(item.id)}
        aria-label={`Dismiss ${cfg.label.toLowerCase()} notification`}
        className="shrink-0 p-1 rounded-lg text-slate-300 hover:text-white hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 transition-colors cursor-pointer"
      >
        <X className="w-4 h-4" aria-hidden={true} />
      </button>
    </div>
  );
};

export const ToastBanner: React.FC = () => {
  const notifications = useSyncExternalStore(
    subscribeNotifications,
    getNotificationsSnapshot,
    getNotificationsSnapshot
  );

  return (
    <div
      role="region"
      aria-label="Notifications"
      aria-live="polite"
      aria-relevant="additions text"
      className="fixed z-[9999] pointer-events-none flex flex-col gap-2 left-3 right-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:left-auto md:bottom-auto md:top-4 md:right-4 md:w-[360px]"
    >
      {notifications.map((item) => (
        <ToastCard key={item.id} item={item} />
      ))}
    </div>
  );
};
