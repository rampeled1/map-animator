import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  APP_EXPIRED_TITLE,
  APP_EXPIRED_MESSAGE,
} from '../services/appAccessService';
import { openExternalUrl } from '../platform/platformAdapter';

interface ExpirationModalProps {
  isOpen: boolean;
  updateUrl?: string;
  onClose: () => void;
}

export const ExpirationModal: React.FC<ExpirationModalProps> = ({
  isOpen,
  updateUrl,
  onClose,
}) => {
  const [urlUnavailableNotice, setUrlUnavailableNotice] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setUrlUnavailableNotice(false);
      return;
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleUpdateClick = () => {
    if (!updateUrl) {
      setUrlUnavailableNotice(true);
      return;
    }
    openExternalUrl(updateUrl);
  };

  return createPortal(
    <div
      className="scrim"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="dialog p-6 space-y-4 max-w-sm w-full"
        role="dialog"
        aria-modal="true"
        aria-labelledby="expiration-modal-title"
        data-testid="expiration-modal"
      >
        <div className="space-y-2">
          <h3
            id="expiration-modal-title"
            className="text-base font-bold text-[var(--text)]"
          >
            {APP_EXPIRED_TITLE}
          </h3>
          <p className="text-xs text-[var(--muted)] leading-relaxed">
            {APP_EXPIRED_MESSAGE}
          </p>
          {urlUnavailableNotice && (
            <p
              className="text-xs text-amber-400 leading-relaxed pt-1"
              data-testid="expiration-url-unavailable"
            >
              Update link is currently unavailable. Please download the latest version from the official website.
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="ghost text-xs px-3.5 py-2"
            data-testid="expiration-modal-close"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleUpdateClick}
            className="px-4 py-2 rounded-lg bg-teal-500 hover:bg-teal-400 text-slate-950 font-bold text-xs shadow-md transition-colors cursor-pointer"
            data-testid="expiration-modal-update"
          >
            Update
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
