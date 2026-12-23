import { useCallback, useEffect, useRef, useState } from "react";
import { friendlyError } from "./api";

/**
 * Tiny data-loading hook: runs `fn` on mount and whenever `key` changes.
 * (TanStack Query replaces this when screens get busier in Phase 3.)
 */
export function useAsync<T>(fn: () => Promise<T>, key: unknown[] = []) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const [data, setData] = useState<T | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await fnRef.current());
    } catch (e) {
      setError(friendlyError(e));
    } finally {
      setLoading(false);
    }
  }, []);
  const keyString = JSON.stringify(key);
  useEffect(() => {
    reload();
  }, [reload, keyString]);
  return { data, error, loading, reload, setData };
}
