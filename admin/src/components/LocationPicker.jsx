// Pick a company's location on an OpenStreetMap map (free, no API key).
// - Search a place or address, use this computer's location, click the map,
//   or drag the pin.
// - The blue circle is the geofence: time-ins outside it are flagged.
import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import markerIcon from 'leaflet/dist/images/marker-icon.png'
import markerIcon2x from 'leaflet/dist/images/marker-icon-2x.png'
import markerShadow from 'leaflet/dist/images/marker-shadow.png'
import { Button } from './ui'

// Vite renames image files, which breaks Leaflet's default pin icon, so we
// give it the real image URLs.
const pinIcon = L.icon({
  iconUrl: markerIcon,
  iconRetinaUrl: markerIcon2x,
  shadowUrl: markerShadow,
  iconSize: [25, 41],
  iconAnchor: [12, 41],
  shadowSize: [41, 41],
})

const PHILIPPINES = [12.8797, 121.774]

// latitude / longitude: numbers, or null when no spot is picked yet.
// radius: geofence radius in meters (draws the circle).
// onPick({ latitude, longitude, address? }) is called when the spot changes.
export default function LocationPicker({ latitude, longitude, radius, onPick }) {
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const markerRef = useRef(null)
  const circleRef = useRef(null)
  const onPickRef = useRef(onPick)
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [message, setMessage] = useState(null)

  useEffect(() => {
    onPickRef.current = onPick
  })

  // Create the map once (centered on the saved spot, or the whole Philippines).
  useEffect(() => {
    const start = latitude != null ? [latitude, longitude] : PHILIPPINES
    const map = L.map(containerRef.current).setView(start, latitude != null ? 17 : 6)
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map)
    map.on('click', (e) => onPickRef.current({ latitude: e.latlng.lat, longitude: e.latlng.lng }))
    mapRef.current = map

    // The map lives in a pop-up; re-measure whenever its box changes size.
    const observer = new ResizeObserver(() => map.invalidateSize())
    observer.observe(containerRef.current)
    return () => {
      observer.disconnect()
      map.remove()
      mapRef.current = null
      markerRef.current = null
      circleRef.current = null
    }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps -- the starting view is only needed once

  // Keep the pin and the geofence circle on the chosen spot.
  useEffect(() => {
    const map = mapRef.current
    if (!map || latitude == null || longitude == null) return
    const point = [latitude, longitude]
    if (!markerRef.current) {
      markerRef.current = L.marker(point, { icon: pinIcon, draggable: true }).addTo(map)
      markerRef.current.on('dragend', () => {
        const p = markerRef.current.getLatLng()
        onPickRef.current({ latitude: p.lat, longitude: p.lng })
      })
      circleRef.current = L.circle(point, { color: '#2563eb', weight: 2, fillOpacity: 0.15 }).addTo(map)
    } else {
      markerRef.current.setLatLng(point)
      circleRef.current.setLatLng(point)
    }
    circleRef.current.setRadius(Number(radius) || 0)
  }, [latitude, longitude, radius])

  function goTo(lat, lng, address) {
    mapRef.current?.setView([lat, lng], 18)
    onPick({ latitude: lat, longitude: lng, address })
  }

  // Nominatim is OpenStreetMap's free place search. Its rules: search only
  // when the user asks (no search-as-you-type) and at most 1 request per second.
  async function search() {
    if (!query.trim() || searching) return
    setSearching(true)
    setMessage(null)
    try {
      const url = 'https://nominatim.openstreetmap.org/search?format=jsonv2&countrycodes=ph&limit=5'
        + `&accept-language=en&q=${encodeURIComponent(query.trim())}`
      const places = await (await fetch(url)).json()
      setResults(places)
      if (places.length === 0) setMessage('No places found. Try a shorter name, or click the spot on the map.')
    } catch {
      setMessage("Couldn't search right now. Click the spot on the map instead.")
    } finally {
      setSearching(false)
    }
  }

  function useMyLocation() {
    if (!navigator.geolocation) return setMessage("This browser can't share its location.")
    setMessage('Getting your location…')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setMessage('A laptop location can be off by a few hundred meters. Drag the pin onto the exact building.')
        goTo(pos.coords.latitude, pos.coords.longitude)
      },
      () => setMessage('Location is not available or was not allowed. Search or click the map instead.'),
      { enableHighAccuracy: true, timeout: 15000 },
    )
  }

  return (
    <div className="location-picker">
      <div className="location-search">
        <input
          className="input"
          placeholder="Search a place or address, e.g. Cebu IT Park"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault() // don't submit the company form
              search()
            }
          }}
        />
        <Button variant="secondary" onClick={search} loading={searching}>Search</Button>
        <Button variant="secondary" onClick={useMyLocation}>Use my location</Button>
      </div>

      {results.length ? (
        <ul className="location-results">
          {results.map((place) => (
            <li key={place.place_id}>
              <button
                type="button"
                onClick={() => {
                  setResults([])
                  goTo(Number(place.lat), Number(place.lon), place.display_name)
                }}
              >
                {place.display_name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {message ? <p className="field-hint">{message}</p> : null}

      <div ref={containerRef} className="location-map" />
      <p className="field-hint">
        {latitude != null
          ? `Pinned at ${latitude.toFixed(6)}, ${longitude.toFixed(6)}. Click the map or drag the pin to adjust. The blue circle is the geofence.`
          : 'Search a place, use your location, or click the map to place the company pin.'}
      </p>
    </div>
  )
}
