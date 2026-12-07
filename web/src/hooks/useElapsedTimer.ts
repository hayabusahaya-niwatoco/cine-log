import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Tracks real-time elapsed seconds (0.1s resolution) during async operations
 * such as GAS cold starts or TMDb lookups.
 */
export function useElapsedTimer() {
  const [isRunning, setIsRunning] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const intervalRef = useRef<number | null>(null);
  const activeCountRef = useRef(0);
  const startedAtRef = useRef<number>(0);

  const clearTick = useCallback(() => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      clearTick();
    };
  }, [clearTick]);

  const runWithTimer = useCallback(
    async <T>(task: () => Promise<T>): Promise<T> => {
      activeCountRef.current += 1;
      if (activeCountRef.current === 1) {
        startedAtRef.current = performance.now();
        setElapsedSec(0);
        setIsRunning(true);
        clearTick();
        intervalRef.current = window.setInterval(() => {
          setElapsedSec((performance.now() - startedAtRef.current) / 1000);
        }, 100);
      }

      try {
        return await task();
      } finally {
        activeCountRef.current = Math.max(0, activeCountRef.current - 1);
        if (activeCountRef.current === 0) {
          clearTick();
          setIsRunning(false);
        }
      }
    },
    [clearTick]
  );

  return {
    isRunning,
    elapsedSec,
    formattedElapsed: `${elapsedSec.toFixed(1)}s`,
    runWithTimer
  };
}
