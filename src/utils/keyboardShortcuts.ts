export interface ShortcutKeyEventLike {
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  key: string;
}

export interface ShortcutTargetLike {
  closest?: (selector: string) => { type?: string } | null;
  tagName?: string;
  type?: string;
  isContentEditable?: boolean;
}

const NON_TEXT_INPUT_TYPES = new Set([
  'range',
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'color',
  'file',
  'hidden',
  'image',
]);

/**
 * Returns true when focus is inside a text-editing control where native
 * browser undo/redo (Cmd/Ctrl+Z, Cmd/Ctrl+Y) should be preserved.
 */
export function isTextEditingTarget(target: ShortcutTargetLike | null): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;

  if (typeof target.closest === 'function') {
    if (target.closest('textarea, [contenteditable="true"]')) {
      return true;
    }
    const input = target.closest('input');
    if (input) {
      const inputType = (input.type || 'text').toLowerCase();
      return !NON_TEXT_INPUT_TYPES.has(inputType);
    }
    return false;
  }

  const tag = (target.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const inputType = (target.type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  return false;
}

/**
 * Returns true when focus is inside any form control (input, textarea, select,
 * or contenteditable) where single-key global shortcuts should not fire.
 */
export function isAnyFormControlTarget(target: ShortcutTargetLike | null): boolean {
  if (!target) return false;
  if (target.isContentEditable) return true;

  if (typeof target.closest === 'function') {
    return Boolean(
      target.closest('input, textarea, select, [contenteditable="true"]')
    );
  }

  const tag = (target.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function isUndoRedoShortcut(e: ShortcutKeyEventLike): boolean {
  if (!(e.metaKey || e.ctrlKey)) return false;
  const k = e.key.toLowerCase();
  return k === 'z' || k === 'y';
}

/**
 * Determines whether EditorPage's global keyboard shortcut handler should
 * process the key event. App Undo/Redo is allowed on non-text controls like
 * <input type="range"> and <select>, while text controls keep native Undo/Redo
 * and single-key shortcuts remain blocked on all form controls.
 */
export function shouldHandleGlobalShortcut(
  e: ShortcutKeyEventLike,
  target: ShortcutTargetLike | null
): boolean {
  if (isUndoRedoShortcut(e)) {
    return !isTextEditingTarget(target);
  }
  return !isAnyFormControlTarget(target);
}
