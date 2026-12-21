import { useEffect, useId, useRef } from 'react';

let pendingBackTimer: number | null = null;
let currentGuardOwner: string | null = null;

/**
 * Integrates a modal dialog with the browser/Android back gesture.
 * If onBackClose returns false, the close was intercepted (e.g. unsaved changes confirmation)
 * and the history guard entry is restored so the next back press stays inside the app.
 */
export function useModalBackClose(isOpen: boolean, onBackClose: () => boolean | void): void {
  const modalId = useId();
  const onBackCloseRef = useRef(onBackClose);

  useEffect(() => {
    onBackCloseRef.current = onBackClose;
  }, [onBackClose]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') {
      return;
    }

    let closedByPop = false;
    let activeGuard = true;

    const hadPendingBack = pendingBackTimer !== null;
    if (pendingBackTimer !== null) {
      window.clearTimeout(pendingBackTimer);
      pendingBackTimer = null;
    }

    const writeGuard = (mode: 'push' | 'replace') => {
      const prev =
        window.history.state && typeof window.history.state === 'object'
          ? window.history.state
          : {};
      const nextState = { ...prev, cadenceModal: modalId };
      if (mode === 'replace') {
        window.history.replaceState(nextState, '');
      } else {
        window.history.pushState(nextState, '');
      }
      currentGuardOwner = modalId;
    };

    writeGuard(hadPendingBack ? 'replace' : 'push');

    const handlePopState = () => {
      if (!activeGuard) return;
      const currentState = window.history.state as { cadenceModal?: string } | null;
      if (currentState?.cadenceModal === modalId) {
        return;
      }
      const result = onBackCloseRef.current();
      if (result === false) {
        writeGuard('push');
        return;
      }
      closedByPop = true;
      activeGuard = false;
      if (currentGuardOwner === modalId) {
        currentGuardOwner = null;
      }
    };

    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      const currentState = window.history.state as { cadenceModal?: string } | null;
      if (activeGuard && !closedByPop && currentState?.cadenceModal === modalId) {
        pendingBackTimer = window.setTimeout(() => {
          pendingBackTimer = null;
          const latest = window.history.state as { cadenceModal?: string } | null;
          if (currentGuardOwner === modalId && latest?.cadenceModal === modalId) {
            currentGuardOwner = null;
            window.history.back();
          }
        }, 0);
      } else if (currentGuardOwner === modalId) {
        currentGuardOwner = null;
      }
      activeGuard = false;
    };
  }, [isOpen, modalId]);
}
