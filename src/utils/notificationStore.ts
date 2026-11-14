export type NotificationType = 'success' | 'info' | 'warning' | 'error';

export interface NotificationAction {
  label: string;
  onClick: () => void | Promise<void>;
}

export interface NotificationItem {
  id: string;
  type: NotificationType;
  message: string;
  durationMs: number | null;
  action?: NotificationAction;
  createdAt: number;
}

export interface NotifyOptions {
  durationMs?: number | null;
  action?: NotificationAction;
  dedupeKey?: string;
}

export const DEFAULT_NOTIFICATION_DURATIONS: Record<NotificationType, number | null> = {
  success: 3000,
  info: 4000,
  warning: 6000,
  error: null,
};

export const MAX_VISIBLE_NOTIFICATIONS = 3;

type Listener = () => void;

interface InternalEntry {
  item: NotificationItem;
  dedupeKey: string;
  timer: ReturnType<typeof setTimeout> | null;
}

let visibleEntries: InternalEntry[] = [];
let queuedEntries: InternalEntry[] = [];
let snapshot: NotificationItem[] = [];
const listeners = new Set<Listener>();
let seq = 0;

function emit() {
  snapshot = visibleEntries.map((e) => e.item);
  for (const listener of listeners) {
    listener();
  }
}

function startEntryTimer(entry: InternalEntry) {
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
  const { durationMs, id } = entry.item;
  if (durationMs !== null && durationMs > 0) {
    entry.timer = setTimeout(() => {
      dismissNotification(id);
    }, durationMs);
  }
}

function promoteFromQueue() {
  while (visibleEntries.length < MAX_VISIBLE_NOTIFICATIONS && queuedEntries.length > 0) {
    const next = queuedEntries.shift()!;
    startEntryTimer(next);
    visibleEntries = [...visibleEntries, next];
  }
}

export function subscribeNotifications(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getNotificationsSnapshot(): NotificationItem[] {
  return snapshot;
}

export function getQueuedNotificationsCount(): number {
  return queuedEntries.length;
}

export function dismissNotification(id: string): void {
  const visIdx = visibleEntries.findIndex((e) => e.item.id === id);
  if (visIdx !== -1) {
    const [removed] = visibleEntries.splice(visIdx, 1);
    if (removed.timer) {
      clearTimeout(removed.timer);
      removed.timer = null;
    }
    promoteFromQueue();
    emit();
    return;
  }

  const qIdx = queuedEntries.findIndex((e) => e.item.id === id);
  if (qIdx !== -1) {
    const [removed] = queuedEntries.splice(qIdx, 1);
    if (removed.timer) {
      clearTimeout(removed.timer);
      removed.timer = null;
    }
  }
}

export function clearNotifications(): void {
  for (const entry of visibleEntries) {
    if (entry.timer) clearTimeout(entry.timer);
  }
  for (const entry of queuedEntries) {
    if (entry.timer) clearTimeout(entry.timer);
  }
  visibleEntries = [];
  queuedEntries = [];
  emit();
}

export function pushNotification(
  type: NotificationType,
  message: string,
  options?: NotifyOptions
): string {
  const trimmed = message.trim();
  const dedupeKey = options?.dedupeKey ?? `${type}:${trimmed}`;

  // Prevent duplicate notifications while refreshing any updated action callback
  const existingVisible = visibleEntries.find((e) => e.dedupeKey === dedupeKey);
  if (existingVisible) {
    if (options?.action !== undefined && options.action !== existingVisible.item.action) {
      existingVisible.item = {
        ...existingVisible.item,
        action: options.action,
      };
      emit();
    }
    return existingVisible.item.id;
  }

  const existingQueued = queuedEntries.find((e) => e.dedupeKey === dedupeKey);
  if (existingQueued) {
    if (options?.action !== undefined && options.action !== existingQueued.item.action) {
      existingQueued.item = {
        ...existingQueued.item,
        action: options.action,
      };
    }
    return existingQueued.item.id;
  }

  const durationMs =
    options?.durationMs !== undefined
      ? options.durationMs
      : DEFAULT_NOTIFICATION_DURATIONS[type];

  seq += 1;
  const id = `notif-${Date.now()}-${seq}`;
  const entry: InternalEntry = {
    item: {
      id,
      type,
      message: trimmed,
      durationMs,
      action: options?.action,
      createdAt: Date.now(),
    },
    dedupeKey,
    timer: null,
  };

  if (visibleEntries.length < MAX_VISIBLE_NOTIFICATIONS) {
    startEntryTimer(entry);
    visibleEntries = [...visibleEntries, entry];
    emit();
    return id;
  }

  // If an urgent error arrives while a transient non-error is visible, move the
  // oldest non-error into the queue so the error is shown without losing either item.
  if (type === 'error') {
    const nonErrorIdx = visibleEntries.findIndex((e) => e.item.type !== 'error');
    if (nonErrorIdx !== -1) {
      const [demoted] = visibleEntries.splice(nonErrorIdx, 1);
      if (demoted.timer) {
        clearTimeout(demoted.timer);
        demoted.timer = null;
      }
      queuedEntries.unshift(demoted);
      visibleEntries = [...visibleEntries, entry];
      emit();
      return id;
    }
  }

  // Otherwise queue without starting any auto-dismiss timer until promoted
  queuedEntries = [...queuedEntries, entry];
  return id;
}

export const notify = {
  success: (message: string, options?: NotifyOptions) =>
    pushNotification('success', message, options),
  info: (message: string, options?: NotifyOptions) =>
    pushNotification('info', message, options),
  warning: (message: string, options?: NotifyOptions) =>
    pushNotification('warning', message, options),
  error: (message: string, options?: NotifyOptions) =>
    pushNotification('error', message, options),
};
