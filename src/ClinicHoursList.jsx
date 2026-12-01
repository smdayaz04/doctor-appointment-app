const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

function displayTime(value) {
  const [hour, minute] = value.split(':').map(Number)
  return { clock: `${hour % 12 || 12}:${String(minute).padStart(2, '0')}`, period: hour < 12 ? 'AM' : 'PM' }
}

function timeRange(from, through) {
  const start = displayTime(from)
  const end = displayTime(through)
  return `${start.clock}${start.period === end.period ? '' : ` ${start.period}`}–${end.clock} ${end.period}`
}

export default function ClinicHoursList({ hours }) {
  const groups = []
  for (const row of [...hours].sort((a, b) => a.weekday - b.weekday)) {
    const label = timeRange(row.opens, row.closes) +
      (row.break_start && row.break_end ? ` (break ${timeRange(row.break_start, row.break_end)})` : '')
    const previous = groups.at(-1)
    if (previous?.last === row.weekday - 1 && previous.label === label) previous.last = row.weekday
    else groups.push({ first: row.weekday, last: row.weekday, label })
  }
  return <ul className="compact-list">{groups.map(({ first, last, label }) =>
    <li key={first}>{weekdays[first - 1]}{first !== last && `–${weekdays[last - 1]}`} · {label}</li>)}</ul>
}
