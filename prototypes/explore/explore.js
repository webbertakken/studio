// Explore sketches: four layouts over the same real work, chosen by the address (#a, #b, #c, #d).
const NOW = new Date('2026-12-22T13:00:00Z')
const ME = 'webber'
// A drawing of two people from a private photograph stays out of the sketch.
const work = window.WORK.filter((item) => (item.file || item.kind === 'sound') && !item.id.startsWith('0696a795'))
const main = document.getElementById('main')

const KIND_NAMES = { picture: 'Picture', drawing: 'Drawing', model: '3D model', song: 'Song', sound: 'Sound' }
const KIND_WORDS = { picture: ['a picture', 'pictures'], drawing: ['a drawing', 'drawings'], model: ['a 3D model', '3D models'], song: ['a song', 'songs'], sound: ['a sound', 'sounds'] }
/** How many of a kind, in words: "a song", "4 songs". */
const countWords = (kind, n) => (n === 1 ? KIND_WORDS[kind][0] : `${n} ${KIND_WORDS[kind][1]}`)
const MARKS = { drawing: 'SVG', model: '3D', song: 'Song', sound: 'Sound' }

/** What a work is called: its title's first clause, else its kind. */
const titleOf = (item) => {
  const words = (item.title ?? '').split(/[,:.;]/)[0].trim()
  if (!words) return KIND_NAMES[item.kind]
  return words.length > 52 ? `${words.slice(0, 50).trimEnd()}…` : words
}
const ago = (iso) => {
  const minutes = Math.round((NOW - new Date(iso)) / 60000)
  if (minutes < 60) return `${minutes} min ago`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.round(hours / 24)
  return days === 1 ? 'yesterday' : `${days} days ago`
}
const dayOf = (iso) => {
  const day = new Date(iso)
  const days = Math.floor((new Date(NOW.toDateString()) - new Date(day.toDateString())) / 86400000)
  if (days === 0) return 'Today'
  if (days === 1) return 'Yesterday'
  return day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
}
const initial = (name) => name.trim()[0]?.toUpperCase() ?? '?'
const avatar = (name, big = false) =>
  `<span class="avatar${big ? ' big' : ''}" data-who="${name}" aria-hidden="true">${initial(name)}</span>`

/** Bursts: one maker's run of the same kind of work from the same words within three hours, as one stack. */
const burstsOf = (items) => {
  const bursts = []
  for (const item of items) {
    const last = bursts.at(-1)
    const lead = last?.[0]
    const same =
      lead &&
      lead.maker === item.maker &&
      lead.kind === item.kind &&
      (lead.prompt ?? '').slice(0, 40) === (item.prompt ?? '').slice(0, 40) &&
      new Date(last.at(-1).madeAt) - new Date(item.madeAt) < 3 * 3600_000
    if (same) last.push(item)
    else bursts.push([item])
  }
  return bursts
}

const face = (item, { lazy = true } = {}) => {
  if (!item.file)
    return `<span class="glyph" aria-hidden="true"><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M2 13a2 2 0 0 0 2-2V7a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0V4a2 2 0 0 1 4 0v13a2 2 0 0 0 4 0v-4a2 2 0 0 1 2-2"/></svg></span>`
  return `<img src="${item.file}" alt="" ${lazy ? 'loading="lazy"' : ''} width="512" height="512" />`
}
const tile = (item, extra = '') =>
  `<a class="art" href="#" data-id="${item.id}" ${extra}>${face(item)}${MARKS[item.kind] ? `<span class="mark">${MARKS[item.kind]}</span>` : ''}${item.kind === 'song' ? '<span class="play" aria-hidden="true"></span>' : ''}</a>`

const makers = () => {
  const counts = new Map()
  for (const item of work) counts.set(item.maker, (counts.get(item.maker) ?? 0) + 1)
  return [...counts]
}
const filters = () => `
  <div class="filters" role="toolbar" aria-label="Filters">
    <button class="chip plain" aria-pressed="true">Everyone</button>
    ${makers()
      .map(([name, count]) => `<button class="chip" aria-pressed="false">${avatar(name)}${name === ME ? 'You' : name} <span class="chip-count">${count}</span></button>`)
      .join('')}
    <span style="width:8px"></span>
    ${['All', 'Pictures', 'Drawings', '3D', 'Songs', 'Sounds'].map((label, i) => `<button class="chip plain" aria-pressed="${i === 0}">${label}</button>`).join('')}
  </div>`

/** Lights the room with a picture: its mean hue and chroma, as useRoom does in the studio. */
const rooms = new Map()
const light = async (src) => {
  if (!src) return
  if (!rooms.has(src)) {
    rooms.set(
      src,
      new Promise((resolve) => {
        const image = new Image()
        image.src = src
        image.decode().then(() => {
          const canvas = document.createElement('canvas')
          canvas.width = canvas.height = 24
          const context = canvas.getContext('2d')
          context.drawImage(image, 0, 0, 24, 24)
          const data = context.getImageData(0, 0, 24, 24).data
          let a = 0
          let b = 0
          let n = 0
          for (let i = 0; i < data.length; i += 4) {
            const [r, g, bl] = [data[i], data[i + 1], data[i + 2]].map((v) => {
              const c = v / 255
              return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
            })
            const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * bl)
            const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * bl)
            const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * bl)
            const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
            const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
            const chroma = Math.hypot(A, B)
            if (chroma > 0.03) {
              a += A
              b += B
              n++
            }
          }
          const hue = n ? ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 : 250
          const chroma = n ? Math.min(0.12, Math.max(0.035, Math.hypot(a / n, b / n) * 0.9)) : 0.03
          resolve({ hue, chroma })
        }, () => resolve({ hue: 250, chroma: 0.03 }))
      }),
    )
  }
  const { hue, chroma } = await rooms.get(src)
  document.documentElement.style.setProperty('--room-h', hue.toFixed(1))
  document.documentElement.style.setProperty('--room-c', chroma.toFixed(3))
  document.documentElement.style.setProperty('--room-art', `url("${src}")`)
}

/* A: the wall. */
const wall = () => {
  const bursts = burstsOf(work)
  main.innerHTML = `
    <div class="page-head"><h1 class="headline">Explore</h1>${filters()}</div>
    <div class="wall">${bursts
      .map((burst) => {
        const item = burst[0]
        const stacked = burst.length > 1
        return `<div class="cell${stacked ? ' stack' : ''}" data-src="${item.file ?? ''}">${tile(item).replace('</a>', `${stacked ? `<span class="count">${burst.length}</span>` : ''}</a>`)}<span class="over"><span class="t">${titleOf(item)}</span><span class="byline quiet label">${avatar(item.maker)}<span>${item.maker === ME ? 'You' : item.maker} · ${ago(item.madeAt)}</span></span></span></div>`
      })
      .join('')}</div>`
  const cells = [...main.querySelectorAll('.cell')]
  const heat = (cell) => {
    for (const each of cells) each.classList.toggle('hot', each === cell)
    light(cell.dataset.src)
  }
  for (const cell of cells) {
    cell.addEventListener('pointerenter', () => heat(cell))
    cell.addEventListener('focusin', () => heat(cell))
  }
  const first = cells.find((cell) => cell.dataset.src)
  if (first && location.search.includes('hot')) heat(cells[Number(new URLSearchParams(location.search).get('hot')) || 0])
  else light(first?.dataset.src)
}

/* B: people. */
const people = () => {
  const byMaker = makers()
    .map(([name]) => ({ name, items: work.filter((item) => item.maker === name) }))
    .sort((a, b) => (a.name === ME) - (b.name === ME) || b.items[0].madeAt.localeCompare(a.items[0].madeAt))
  const summary = (items) => {
    const week = items.filter((item) => NOW - new Date(item.madeAt) < 7 * 86400000)
    const counts = {}
    for (const item of week) counts[item.kind] = (counts[item.kind] ?? 0) + 1
    const words = Object.entries(counts).map(([kind, n]) => countWords(kind, n))
    return words.length ? `${words.join(', ')} this week` : 'Nothing this week'
  }
  main.innerHTML = `
    <div class="page-head"><h1 class="headline">Explore</h1>${filters()}</div>
    ${byMaker
      .map(
        ({ name, items }) => `
      <section class="person" aria-labelledby="p-${initial(name)}">
        <div class="person-head">${avatar(name, true)}<div><h2 class="display" id="p-${initial(name)}">${name === ME ? 'You' : name}</h2>
          <span class="quiet label">${summary(items)} · last made ${ago(items[0].madeAt)}</span></div>
          <a class="pill quiet see" href="#">See all ${items.length}</a></div>
        <div class="shelf">${burstsOf(items)
          .slice(0, 8)
          .map((burst) => tile(burst[0]))
          .join('')}</div>
      </section>`,
      )
      .join('')}
    <section class="person"><div class="person-head"><h2 class="title">Everything, newest first</h2></div>
      <div class="everything">${work.slice(0, 24).map((item) => tile(item)).join('')}</div></section>`
  light(byMaker[0].items.find((item) => item.file)?.file)
}

/* C: the daybook. */
const daybook = () => {
  const days = new Map()
  for (const burst of burstsOf(work)) {
    const day = dayOf(burst[0].madeAt)
    if (!days.has(day)) days.set(day, [])
    days.get(day).push(burst)
  }
  // Sessions: a maker's bursts within one day sit together.
  const sessions = (bursts) => {
    const out = []
    for (const burst of bursts) {
      const last = out.at(-1)
      if (last && last.maker === burst[0].maker && new Date(last.bursts.at(-1)[0].madeAt) - new Date(burst[0].madeAt) < 4 * 3600_000)
        last.bursts.push(burst)
      else out.push({ maker: burst[0].maker, bursts: [burst] })
    }
    return out
  }
  const said = (bursts) => {
    const items = bursts.flat()
    const counts = {}
    for (const item of items) counts[item.kind] = (counts[item.kind] ?? 0) + 1
    return Object.entries(counts)
      .map(([kind, n]) => countWords(kind, n))
      .join(' and ')
  }
  main.innerHTML = `
    <div class="page-head"><h1 class="headline">Explore</h1>${filters()}</div>
    ${[...days]
      .slice(0, 5)
      .map(
        ([day, bursts]) => `
      <section class="day"><h2 class="title">${day}</h2>
        ${sessions(bursts)
          .map(({ maker, bursts: own }) => {
            const lead = own[0][0]
            const items = own.flat()
            const shown = items.slice(0, 7)
            return `<article class="session">
              <span class="who">${avatar(maker, true)}</span>
              <div class="said-col"><div class="byline"><span class="title">${maker === ME ? 'You' : maker}</span><span class="quiet label">made ${said(own)} · ${ago(lead.madeAt)}</span></div>
              ${lead.prompt ? `<p class="said prompt"><q>${lead.prompt.length > 150 ? `${lead.prompt.slice(0, 148)}…` : lead.prompt}</q></p>` : ''}
              ${lead.prompt ? '<div class="acts"><a class="pill" href="#">Make one like this</a><a class="pill quiet" href="#">Open</a></div>' : ''}</div>
              <div><div class="strip">${shown.map((item, i) => tile(item, i === 0 ? '' : '').replace('class="art"', `class="art${i === 0 ? ' lead' : ''}"`)).join('')}${items.length > shown.length ? `<a class="more" href="#">+${items.length - shown.length}</a>` : ''}</div>
              </div>
            </article>`
          })
          .join('')}
      </section>`,
      )
      .join('')}`
  light(work.find((item) => item.file)?.file)
}

/* D: the spotlight. */
const spotlight = () => {
  const shown = burstsOf(work).map((burst) => burst[0]).filter((item) => item.file)
  const index = Number(new URLSearchParams(location.search).get('i') ?? 0)
  const item = shown[index]
  const others = work.filter((each) => each.maker === item.maker && each.id !== item.id && each.file).slice(0, 12)
  main.innerHTML = `
    <div class="page-head"><h1 class="headline">Explore</h1>${filters()}</div>
    <section class="spot" aria-label="${titleOf(item)}">
      <div class="stage"><img src="${item.file}" alt="${item.prompt ?? titleOf(item)}" width="512" height="512" />
        ${MARKS[item.kind] ? `<span class="mark">${MARKS[item.kind]}</span>` : ''}
        <a class="arrow prev" href="#" aria-label="Newer">‹</a><a class="arrow next" href="#" aria-label="Older">›</a></div>
      <div class="facts-side">
        <div class="byline">${avatar(item.maker)}<span class="label">${item.maker === ME ? 'You' : item.maker} · ${ago(item.madeAt)}</span></div>
        <h2 class="display">${titleOf(item)}</h2>
        ${item.prompt ? `<p class="prompt quiet" style="margin:0">${item.prompt.length > 220 ? `${item.prompt.slice(0, 218)}…` : item.prompt}</p>` : ''}
        <dl><dt>Model</dt><dd>${item.model ?? ''}</dd><dt>Kind</dt><dd>${KIND_NAMES[item.kind]}</dd></dl>
        <div class="filters"><a class="pill primary" href="#">Make one like this</a><a class="pill" href="#">Download</a></div>
      </div>
    </section>
    <div class="film" role="list" aria-label="The team’s newest">${shown
      .slice(0, 24)
      .map((each, i) => tile(each, i === index ? 'aria-current="true"' : '').replace('class="art"', 'class="art" role="listitem"'))
      .join('')}</div>
    <section class="more-by"><div class="page-head"><h2 class="title">More from ${item.maker === ME ? 'you' : item.maker}</h2></div>
      <div class="everything">${others.map((each) => tile(each)).join('')}</div></section>`
  light(item.file)
}

const options = { a: wall, b: people, c: daybook, d: spotlight }
const draw = () => (options[location.hash.slice(1)] ?? wall)()
window.addEventListener('hashchange', draw)
draw()
