// Loads data for a page and reloads it when `deps` change.
//   const { data, error, loading, reload } = useLoad(() => api('/admin/users'), [])
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

export function useLoad(loader, deps = []) {
  const [data, setData] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(true)
  // Always call the latest loader (it may use new filter values).
  const loaderRef = useRef(loader)
  useLayoutEffect(() => {
    loaderRef.current = loader
  })

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setData(await loaderRef.current())
      setError(null)
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  // Re-run whenever the caller's deps change (e.g. new filters).
  useEffect(() => {
    reload()
  }, [reload, ...deps]) // eslint-disable-line react-hooks/exhaustive-deps

  return { data, error, loading, reload }
}
