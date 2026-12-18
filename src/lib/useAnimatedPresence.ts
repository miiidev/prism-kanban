import { useEffect, useRef, useState } from "react";

function getEffectiveExitMs(exitMs: number): number {
  if (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    return Math.min(exitMs, 110);
  }
  return exitMs;
}

export function useAnimatedPresence<T>(
  value: T | null | undefined | false,
  exitMs = 175
): { mounted: boolean; closing: boolean; presentValue: T | null } {
  const isPresent = value !== null && value !== undefined && value !== false;
  const [mounted, setMounted] = useState<boolean>(isPresent);
  const [closing, setClosing] = useState<boolean>(false);
  const [presentValue, setPresentValue] = useState<T | null>(isPresent ? (value as T) : null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    if (isPresent) {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setPresentValue(value as T);
      setMounted(true);
      setClosing(false);
      return;
    }

    if (mounted) {
      setClosing(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      const duration = getEffectiveExitMs(exitMs);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        setMounted(false);
        setClosing(false);
        setPresentValue(null);
      }, duration);
    }
  }, [isPresent, value, mounted, exitMs]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  return {
    mounted,
    closing,
    presentValue: isPresent ? (value as T) : presentValue,
  };
}

export function useModalPresence(
  open: boolean,
  exitMs = 175
): { mounted: boolean; closing: boolean } {
  const { mounted, closing } = useAnimatedPresence(open ? true : null, exitMs);
  return { mounted, closing };
}
