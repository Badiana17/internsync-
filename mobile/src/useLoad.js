// Loads data for a screen, and reloads it every time the screen comes into
// focus (e.g. after going back from a form) and on pull-to-refresh.
//
//   const { data, error, loading, refreshing, reload } = useLoad(() => api('/me/today'));
import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

export function useLoad(loader, key = null) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true); // first load
  const [refreshing, setRefreshing] = useState(false); // pull-to-refresh
  const loaderRef = useRef(loader);
  const request = useRef(0);
  useLayoutEffect(() => {
    loaderRef.current = loader;
  }, [loader]);

  const run = useCallback(async ({ pull = false } = {}) => {
    const id = ++request.current;
    if (pull) setRefreshing(true);
    try {
      const next = await loaderRef.current();
      if (id === request.current) {
        setData(next);
        setError(null);
      }
    } catch (err) {
      if (id === request.current) setError(err.message);
    } finally {
      if (id === request.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  const reload = useCallback(() => run(), [run]);
  useFocusEffect(useCallback(() => {
    reload();
  // The key also reloads focused screens when a query, such as the month, changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload, key]));

  return { data, error, loading, refreshing, reload, refresh: () => run({ pull: true }) };
}
