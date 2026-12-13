import { useCallback, useEffect, useRef, useState } from 'react';

export interface LongPressState {
  active: boolean;
  unlocked: boolean;
  label: string;
  remainingSec: number;
}

/**
 * Spec-aligned 1-second continuous long-press anti-accidental-trigger guard.
 * Cancels immediately on pointerup/mouseup/touchend/touchcancel/blur/contextmenu or >8px movement.
 */
export function useLongPressUnlock(durationMs = 1000) {
  const [hud, setHud] = useState<LongPressState>({
    active: false,
    unlocked: false,
    label: '',
    remainingSec: durationMs / 1000,
  });
  const timerRef = useRef<number | null>(null);
  const startPosRef = useRef<{ x: number; y: number } | null>(null);
  const startTimeRef = useRef<number>(0);

  const cancel = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    startPosRef.current = null;
    setHud((prev) => (prev.active || prev.unlocked ? { active: false, unlocked: false, label: '', remainingSec: durationMs / 1000 } : prev));
  }, [durationMs]);

  useEffect(() => {
    const onAbort = () => cancel();
    window.addEventListener('mouseup', onAbort);
    window.addEventListener('touchend', onAbort);
    window.addEventListener('touchcancel', onAbort);
    window.addEventListener('pointerup', onAbort);
    window.addEventListener('pointercancel', onAbort);
    window.addEventListener('blur', onAbort);
    window.addEventListener('contextmenu', onAbort);
    return () => {
      window.removeEventListener('mouseup', onAbort);
      window.removeEventListener('touchend', onAbort);
      window.removeEventListener('touchcancel', onAbort);
      window.removeEventListener('pointerup', onAbort);
      window.removeEventListener('pointercancel', onAbort);
      window.removeEventListener('blur', onAbort);
      window.removeEventListener('contextmenu', onAbort);
    };
  }, [cancel]);

  const startHold = useCallback(
    (label: string, clientX: number, clientY: number, onUnlocked: () => void) => {
      cancel();
      startPosRef.current = { x: clientX, y: clientY };
      startTimeRef.current = performance.now();
      setHud({ active: true, unlocked: false, label, remainingSec: durationMs / 1000 });
      timerRef.current = window.setInterval(() => {
        const elapsed = performance.now() - startTimeRef.current;
        const rem = Math.max(0, (durationMs - elapsed) / 1000);
        if (elapsed >= durationMs) {
          if (timerRef.current !== null) {
            window.clearInterval(timerRef.current);
            timerRef.current = null;
          }
          setHud({ active: true, unlocked: true, label, remainingSec: 0 });
          onUnlocked();
        } else {
          setHud({ active: true, unlocked: false, label, remainingSec: rem });
        }
      }, 50);
    },
    [cancel, durationMs],
  );

  const checkMove = useCallback(
    (clientX: number, clientY: number) => {
      if (!startPosRef.current || hud.unlocked) return;
      const dist = Math.hypot(clientX - startPosRef.current.x, clientY - startPosRef.current.y);
      if (dist > 8) cancel();
    },
    [cancel, hud.unlocked],
  );

  return { hud, startHold, checkMove, cancel };
}
