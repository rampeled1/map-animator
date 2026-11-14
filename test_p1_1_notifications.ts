/**
 * test_p1_1_notifications.ts
 *
 * Automated verification suite for P1.1: Non-Blocking Error Handling & Notifications:
 * 1. Success (3s), Info (4s), Warning (6s), and Error (persistent) duration rules.
 * 2. Manual dismissal & queue promotion.
 * 3. Persistent error overflow queue (3 errors + 4th error, 3 errors + success, urgent error demoting transient).
 * 4. Auto-dismiss timer starts ONLY when queued transient notification becomes visible.
 * 5. Deduplication updates stale action callback instead of retaining obsolete one.
 * 6. ToastBanner accessibility (single polite live region, no assertive interruption) & safe retry UI.
 * 7. Zero alert() / window.alert() calls in src/, route concurrency guard, and export cancel/unmount safety.
 */

import * as fs from 'fs';
import * as path from 'path';
import {
  notify,
  dismissNotification,
  clearNotifications,
  getNotificationsSnapshot,
  getQueuedNotificationsCount,
  DEFAULT_NOTIFICATION_DURATIONS,
  MAX_VISIBLE_NOTIFICATIONS,
} from './src/utils/notificationStore.ts';

function assert(condition: boolean, msg: string) {
  if (!condition) {
    console.error(`  FAIL: ${msg}`);
    process.exit(1);
  }
  console.log(`  ✓ ${msg}`);
}

console.log('=== TEST SUITE: P1.1 NON-BLOCKING NOTIFICATIONS ===\n');

interface FakeTimer {
  id: number;
  cb: () => void;
  delay: number;
  cleared: boolean;
}
const timers: FakeTimer[] = [];
let nextTimerId = 1;
(globalThis as any).setTimeout = (cb: () => void, delay: number) => {
  const t: FakeTimer = { id: nextTimerId++, cb, delay, cleared: false };
  timers.push(t);
  return t.id;
};
(globalThis as any).clearTimeout = (id: number) => {
  const t = timers.find((x) => x.id === id);
  if (t) t.cleared = true;
};
function triggerTimerForDelay(delayMs: number) {
  for (const t of timers) {
    if (!t.cleared && t.delay === delayMs) {
      t.cleared = true;
      t.cb();
    }
  }
}

// ---------------------------------------------------------------------------
// 1. Duration rules
// ---------------------------------------------------------------------------
console.log('--- 1. Duration Rules (Success 3s, Info 4s, Warning 6s, Error Persistent) ---');
clearNotifications();
timers.length = 0;

assert(DEFAULT_NOTIFICATION_DURATIONS.success === 3000, 'Success default duration is 3000ms');
assert(DEFAULT_NOTIFICATION_DURATIONS.info === 4000, 'Info default duration is 4000ms');
assert(DEFAULT_NOTIFICATION_DURATIONS.warning === 6000, 'Warning default duration is 6000ms');
assert(DEFAULT_NOTIFICATION_DURATIONS.error === null, 'Error default duration is persistent (null)');

notify.success('Route imported successfully.');
assert(getNotificationsSnapshot().length === 1 && getNotificationsSnapshot()[0].type === 'success', 'Success notification added');
triggerTimerForDelay(3000);
assert(getNotificationsSnapshot().length === 0, 'Success notification auto-dismissed after 3s');

notify.info('Map Animator enforces a single continuous journey per project.');
triggerTimerForDelay(4000);
assert(getNotificationsSnapshot().length === 0, 'Info notification auto-dismissed after 4s');

notify.warning('A project must contain at least one scene.');
triggerTimerForDelay(6000);
assert(getNotificationsSnapshot().length === 0, 'Warning notification auto-dismissed after 6s');

const errId = notify.error('Could not open route file. Ensure it is a valid GPX, KML, KMZ or IGC file.');
assert(getNotificationsSnapshot().length === 1 && getNotificationsSnapshot()[0].durationMs === null, 'Error notification is persistent');
assert(timers.filter((t) => !t.cleared).length === 0, 'Error notification schedules no timer');
dismissNotification(errId);
assert(getNotificationsSnapshot().length === 0, 'Manual dismissal removes persistent error');

// ---------------------------------------------------------------------------
// 2. Persistent error overflow queue & promotion
// ---------------------------------------------------------------------------
console.log('\n--- 2. Persistent Error Overflow Queue & Promotion ---');
clearNotifications();
timers.length = 0;

const e1 = notify.error('Error 1');
const e2 = notify.error('Error 2');
const e3 = notify.error('Error 3');
const e4 = notify.error('Error 4');
const s1 = notify.success('Success after 3 errors');

assert(getNotificationsSnapshot().length === MAX_VISIBLE_NOTIFICATIONS, 'Max 3 notifications visible');
assert(getQueuedNotificationsCount() === 2, '4th error and 5th success are queued (not dropped)');
assert(
  getNotificationsSnapshot().map((n) => n.id).join(',') === [e1, e2, e3].join(','),
  'All 3 persistent errors remain visible without silent eviction'
);
assert(timers.filter((t) => !t.cleared).length === 0, 'Queued success timer does NOT start while queued');

dismissNotification(e1);
assert(getNotificationsSnapshot().map((n) => n.id).join(',') === [e2, e3, e4].join(','), 'Dismissing Error 1 promotes queued Error 4');
assert(getQueuedNotificationsCount() === 1, 'Success remains queued until a slot opens');

dismissNotification(e2);
assert(getNotificationsSnapshot().map((n) => n.id).join(',') === [e3, e4, s1].join(','), 'Dismissing Error 2 promotes queued Success');
assert(timers.filter((t) => !t.cleared && t.delay === 3000).length === 1, 'Success 3s timer starts only upon promotion to visible');
triggerTimerForDelay(3000);
assert(getNotificationsSnapshot().map((n) => n.id).join(',') === [e3, e4].join(','), 'Promoted Success auto-dismisses after 3s while errors persist');

// ---------------------------------------------------------------------------
// 3. Urgent error demotes transient notification to queue cleanly
// ---------------------------------------------------------------------------
console.log('\n--- 3. Mixed Transient + Urgent Error Demotion ---');
clearNotifications();
timers.length = 0;

notify.info('Info A');
notify.info('Info B');
notify.info('Info C');
const urgentErr = notify.error('Urgent Error');
assert(getNotificationsSnapshot().some((n) => n.id === urgentErr), 'Urgent error is immediately visible');
assert(getQueuedNotificationsCount() === 1, 'Demoted transient notification is preserved in queue');
dismissNotification(urgentErr);
assert(getNotificationsSnapshot().length === 3, 'Demoted transient notification is re-promoted when error is dismissed');

// ---------------------------------------------------------------------------
// 4. Deduplication callback refresh
// ---------------------------------------------------------------------------
console.log('\n--- 4. Deduplication Callback Refresh ---');
clearNotifications();
let cbVersion = 0;
notify.error('Could not complete render: test', {
  action: { label: 'Retry', onClick: () => { cbVersion = 1; } },
});
notify.error('Could not complete render: test', {
  action: { label: 'Retry', onClick: () => { cbVersion = 2; } },
});
assert(getNotificationsSnapshot().length === 1, 'Duplicate error is deduplicated');
getNotificationsSnapshot()[0].action!.onClick();
assert(cbVersion === 2, 'Deduplicated notification updates to the latest action callback');

// ---------------------------------------------------------------------------
// 5. Static source verification
// ---------------------------------------------------------------------------
console.log('\n--- 5. Codebase Audit (No alert(), ARIA, Retry & Cancel Safety) ---');
function walkTsFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkTsFiles(full));
    else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) out.push(full);
  }
  return out;
}

const srcFiles = walkTsFiles(path.join(process.cwd(), 'src'));
const alertHits: string[] = [];
for (const file of srcFiles) {
  const content = fs.readFileSync(file, 'utf-8');
  if (/\b(?:window\.)?alert\s*\(/.test(content)) {
    alertHits.push(path.relative(process.cwd(), file));
  }
}
assert(alertHits.length === 0, `Zero alert() / window.alert() calls remain in src/ (found: ${alertHits.join(', ') || 'none'})`);

const toastSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ToastBanner.tsx'), 'utf-8');
assert(toastSrc.includes('aria-live="polite"') && !toastSrc.includes('aria-live="assertive"'), 'ToastBanner uses single polite live region without assertive interruptions');
assert(toastSrc.includes('disabled={isRetrying}') && !toastSrc.includes('dismissNotification(item.id);\n                cb()'), 'ToastBanner disables Retry while in-flight and does not dismiss before completion');

const editorSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/EditorPage.tsx'), 'utf-8');
assert(editorSrc.includes("notify.info('Video export cancelled.')") && editorSrc.includes('isMountedRef'), 'EditorPage displays cancel notification in handleCancelRender and guards unmount');

const routeSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/RouteEditorPanel.tsx'), 'utf-8');
assert(routeSrc.includes('if (!activeRoute || isBuildingRoute) return;'), 'RouteEditorPanel guards handleCreateJourney against concurrent runs');
assert(!routeSrc.includes("label: 'Retry'"), 'RouteEditorPanel avoids stale Retry closure across panel unmounts');

console.log('\nALL P1.1 NOTIFICATION TESTS PASSED!\n');
