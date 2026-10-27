// Loads data for a screen, and reloads it every time the screen comes into
// focus (e.g. after going back from a form) and on pull-to-refresh.
//
//   const { data, error, loading, refreshing, reload } = useLoad(() => api('/me/today'));
import { useCallback, useRef, useState } from 'react';
import { useFocusEffect } from 'expo-router';

export function useLoad(loader) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true); // first load
  const [refreshing, setRefreshing] = useState(false); // pull-to-refresh
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  const run = useCallback(async ({ pull = false } = {}) => {
    if (pull) setRefreshing(true);
    try {
      setData(await loaderRef.current());
      setError(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      run();
    }, [run]),
  );

  return { data, error, loading, refreshing, reload: run, refresh: () => run({ pull: true }) };
}
