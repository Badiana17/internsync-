// Small wrapper around fetch for talking to the InternSync backend.
// - Adds the login token to every request.
// - The free Render server sleeps when idle and can take up to a minute to
//   wake up: after 3 seconds we tell the app (onSlowChange) so it can show
//   "Waking up the server…". We wait up to 75 s; GET requests retry once.
// - A 401 on a logged-in request means the session ended: we log out.
const BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '')
const SLOW_AFTER_MS = 3000
const TIMEOUT_MS = 75000

let authToken = null
let onUnauthorized = () => {}
const slowListeners = new Set()
let slowCount = 0

export class ApiError extends Error {
  constructor(message, status = 0, body = {}) {
    super(message)
    this.status = status // 0 = no response (network problem)
    this.code = body.code
    this.body = body
  }
}

// Readable text for an error, including the server's per-field messages.
export function describeError(err) {
  const fields = err?.body?.fields
  if (fields?.length) return fields.map((f) => (f.field ? `${f.field}: ${f.message}` : f.message)).join('\n')
  return err?.message || 'Something went wrong. Please try again.'
}

export function setAuthToken(token) {
  authToken = token
}

export function setUnauthorizedHandler(handler) {
  onUnauthorized = handler
}

export function onSlowChange(listener) {
  slowListeners.add(listener)
  return () => slowListeners.delete(listener)
}

function changeSlowCount(delta) {
  slowCount += delta
  slowListeners.forEach((listener) => listener(slowCount > 0))
}

async function fetchWithTimeout(url, options) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

// blob: true returns the response as a file (e.g. a PDF) instead of JSON.
export async function api(path, { method = 'GET', body, blob = false } = {}) {
  if (!BASE_URL) throw new ApiError('VITE_API_URL is not set. Add it to admin/.env and restart.')
  const token = authToken
  const options = {
    method,
    headers: {
      Accept: 'application/json',
      ...(body !== undefined && { 'Content-Type': 'application/json' }),
      ...(token && { Authorization: `Bearer ${token}` }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  }

  let markedSlow = false
  const slowTimer = setTimeout(() => {
    markedSlow = true
    changeSlowCount(+1)
  }, SLOW_AFTER_MS)

  let response
  try {
    const attempts = method === 'GET' ? 2 : 1 // never repeat a change automatically
    for (let i = 1; i <= attempts; i++) {
      try {
        response = await fetchWithTimeout(BASE_URL + path, options)
        break
      } catch {
        if (i === attempts) throw new ApiError(`Can't reach the server (${BASE_URL}). Check your connection.`)
      }
    }
  } finally {
    clearTimeout(slowTimer)
    if (markedSlow) changeSlowCount(-1)
  }

  if (blob && response.ok) return response.blob()

  let data = {}
  try {
    data = await response.json()
  } catch {
    // empty or non-JSON body
  }
  if (!response.ok) {
    if (response.status === 401 && token) onUnauthorized(data.error)
    throw new ApiError(data.error || 'Something went wrong. Please try again.', response.status, data)
  }
  return data
}
