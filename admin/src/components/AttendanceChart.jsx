// "Last 7 days" stacked column chart: per day, how many students were present,
// still need review, or were absent. Plain SVG (no chart library).
// Hover or keyboard-focus a column for its numbers; the table below has them too.
import { useState } from 'react'

const SERIES = [
  { key: 'present', label: 'Present', color: 'var(--chart-good)' },
  { key: 'needs_review', label: 'Needs review', color: 'var(--chart-warning)' },
  { key: 'absent', label: 'Absent', color: 'var(--chart-critical)' },
]

const WIDTH = 560
const HEIGHT = 220
const PAD = { top: 12, right: 8, bottom: 28, left: 32 }
const BAR = 24 // max column width
const GAP = 2 // surface gap between stacked segments

const weekday = (ymd) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-PH', { timeZone: 'UTC', weekday: 'short' })
const shortDate = (ymd) => new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-PH', { timeZone: 'UTC', month: 'short', day: 'numeric' })

// A rectangle with only its top corners rounded (the data end); square at the baseline.
function topRoundedRect(x, y, w, h, r) {
  const rr = Math.min(r, h, w / 2)
  return `M${x},${y + h} V${y + rr} Q${x},${y} ${x + rr},${y} H${x + w - rr} Q${x + w},${y} ${x + w},${y + rr} V${y + h} Z`
}

// Clean tick values: 0, a middle one, and the top (whole students only).
function ticksFor(max) {
  const top = Math.max(2, Math.ceil(max / 2) * 2)
  return [0, top / 2, top]
}

export default function AttendanceChart({ daily }) {
  const [active, setActive] = useState(null) // index of the hovered/focused day

  const totals = daily.map((d) => SERIES.reduce((sum, s) => sum + (d[s.key] ?? 0), 0))
  const ticks = ticksFor(Math.max(...totals, ...daily.map((d) => d.scheduled)))
  const yMax = ticks.at(-1)
  const plotW = WIDTH - PAD.left - PAD.right
  const plotH = HEIGHT - PAD.top - PAD.bottom
  const band = plotW / daily.length
  const barW = Math.min(BAR, band * 0.6)
  const y = (v) => PAD.top + plotH - (v / yMax) * plotH

  return (
    <div className="chart">
      <div className="chart-legend" aria-hidden="true">
        {SERIES.map((s) => (
          <span key={s.key} className="chart-legend-item">
            <span className="chart-swatch" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
      </div>

      <div className="chart-plot">
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="Students present, needing review and absent, per day for the last 7 days">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={PAD.left} x2={WIDTH - PAD.right} y1={y(t)} y2={y(t)} className={t === 0 ? 'chart-baseline' : 'chart-grid'} />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" className="chart-tick">{t}</text>
            </g>
          ))}

          {daily.map((d, i) => {
            const x = PAD.left + band * i + (band - barW) / 2
            // Stack from the baseline up; the topmost non-empty segment gets the rounded end.
            const segments = SERIES.filter((s) => d[s.key] > 0)
            let base = 0
            return (
              <g
                key={d.date}
                className={`chart-column${active === i ? ' is-active' : ''}`}
                tabIndex={0}
                aria-label={`${shortDate(d.date)}: ${d.present} present, ${d.needs_review} need review, ${d.absent ?? 'no'} absent`}
                onPointerEnter={() => setActive(i)}
                onPointerLeave={() => setActive(null)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
              >
                {/* Hit target: the whole band, bigger than the bars. */}
                <rect x={PAD.left + band * i} y={PAD.top} width={band} height={plotH} fill="transparent" />
                {segments.map((s, k) => {
                  const top = base + d[s.key]
                  const y0 = y(base)
                  const y1 = y(top)
                  base = top
                  const h = Math.max(0, y0 - y1 - (k < segments.length - 1 ? GAP : 0))
                  const yTop = y0 - h
                  return k === segments.length - 1
                    ? <path key={s.key} d={topRoundedRect(x, yTop, barW, h, 4)} fill={s.color} />
                    : <rect key={s.key} x={x} y={yTop} width={barW} height={h} fill={s.color} />
                })}
                <text x={x + barW / 2} y={HEIGHT - 10} textAnchor="middle" className="chart-tick">{weekday(d.date)}</text>
              </g>
            )
          })}
        </svg>

        {active != null ? (
          <div
            className="chart-tooltip"
            style={{ left: `${((PAD.left + band * active + band / 2) / WIDTH) * 100}%` }}
            role="status"
          >
            <div className="chart-tooltip-title">{shortDate(daily[active].date)}</div>
            {SERIES.map((s) => (
              <div key={s.key} className="chart-tooltip-row">
                <span className="chart-key" style={{ background: s.color }} />
                <strong>{daily[active][s.key] ?? '—'}</strong>
                <span className="muted">{s.label}</span>
              </div>
            ))}
            <div className="chart-tooltip-row muted">{daily[active].scheduled} scheduled</div>
          </div>
        ) : null}
      </div>

      <details className="chart-table">
        <summary>Show as table</summary>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Scheduled</th>
                {SERIES.map((s) => <th key={s.key}>{s.label}</th>)}
              </tr>
            </thead>
            <tbody>
              {daily.map((d) => (
                <tr key={d.date}>
                  <td>{weekday(d.date)}, {shortDate(d.date)}</td>
                  <td>{d.scheduled}</td>
                  {SERIES.map((s) => <td key={s.key}>{d[s.key] ?? '— (today)'}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  )
}
