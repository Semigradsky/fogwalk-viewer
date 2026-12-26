/* global L */
import { ARM_NAMES, ARM_SRC, armOf, percentUp, sectorName } from "./arms.js"
import {
  cellX,
  cellY,
  EARTH_KM2,
  EQUATOR_M,
  latOf,
  lonOf,
  mx,
  my,
  N,
  SECTOR_AREA,
  SECTOR_SIDE,
  sectorKey,
  sectorPx,
  sectorRaised,
  sectorX,
  sectorY,
  TILE,
} from "./geo.js"
import {
  BAG_NAMES,
  FOG_NAMES,
  GEAR_NAMES,
  kitName,
  LOOK_KIND_NAMES,
  LOOK_NAMES,
  PAL_NAMES,
} from "./kit-names.js"
import {
  CAT_LABELS,
  computeStats,
  histRange,
  histSum,
  isChest,
  parseMarks,
} from "./stats.js"

const $ = (s) => document.querySelector(s)

const RARITY_COLORS = ["#8a7350", "#2F6596", "#6E3F9E", "#B4441E"]
const RARITY_NAMES = ["обычных", "редких", "эпических", "легендарных"]
// Те же редкости в именительном падеже — для строк-подписей в «Истории».
const RARITY_LABELS = ["обычные", "редкие", "эпические", "легендарные"]
// Цвета меток ходока — как в игре (WorldOverlay.MARKS), по индексу color.
const MARK_COLORS = ["#C8402E", "#E0A030", "#3E8E5A", "#3F7FBF", "#8658B0"]

/* ---- Карта. ---- */
const map = L.map("map", {
  zoomAnimation: false,
  worldCopyJump: true,
  minZoom: 4,
  maxZoom: 19,
}).setView([50.087, 14.421], 13)
const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution:
    '&copy; <a href="https://www.openstreetmap.org/copyright">Участники OpenStreetMap</a>',
}).addTo(map)
// OSM блокирует тайлы без Referer (страница, открытая как файл) — предупредим об этом.
let tileErrors = 0
tiles.on("tileerror", () => {
  if (++tileErrors === 6) $("#tiles-warning").hidden = false
})

/* ---- Холст поверх тайлов: сетка, расчищенные ячейки, заполненность земель, сундуки. ---- */
const canvas = $("#overlay")
const ctx = canvas.getContext("2d")
// Холст живёт в overlayPane: при перетаскивании он движется вместе с тайлами
// (панель карты трансформируется), а перерисовка привязывается к текущему её положению.
map.getPane("overlayPane").appendChild(canvas)
const layers = {
  grid: true,
  fog: false,
  cells: false,
  sectors: true,
  arms: false,
  finds: false,
  marks: true,
}
let data = null // разобранный бэкап
let marks = [] // метки ходока из kit.marks, разобранные
let xs = null,
  ys = null // координаты базовых ячеек (тайлы зума 20)
const agg = new Map() // уровень → Set агрегированных тайлов
const sectorFill = new Map() // земля (тайл зума 14) → сколько её ячеек расчищено
const sectorArm = new Map() // земля → индекс её герба
const raisedArms = new Set() // гербы, чьи знамёна подняты (земля нанесена на карту)
let raf = 0
const schedule = () => {
  if (!raf)
    raf = requestAnimationFrame(() => {
      raf = 0
      draw()
    })
}
map.on("move moveend zoom zoomend viewreset resize", schedule)
window.addEventListener("resize", schedule)

function aggregate(level) {
  let s = agg.get(level)
  if (!s) {
    const d = 20 - level,
      M = 1 << level
    s = new Set()
    for (let i = 0; i < xs.length; i++) s.add((xs[i] >>> d) * M + (ys[i] >>> d))
    agg.set(level, s)
  }
  return s
}

function draw() {
  const size = map.getSize()
  if (size.x <= 0 || size.y <= 0) return
  const dpr = Math.max(1, window.devicePixelRatio || 1)
  const w = Math.round(size.x * dpr),
    h = Math.round(size.y * dpr)
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
    canvas.style.width = size.x + "px"
    canvas.style.height = size.y + "px"
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, size.x, size.y)

  const z = map.getZoom()
  const world = TILE * Math.pow(2, z)
  // Начало координат холста: пиксельный origin карты плюс текущее смещение панели —
  // иначе нарисованное отстаёт от тайлов, когда панель переехала, а origin не обновился.
  const po = map.getPixelOrigin()
  const tl = map.containerPointToLayerPoint([0, 0])
  L.DomUtil.setPosition(canvas, tl)
  const ox = po.x + tl.x,
    oy = po.y + tl.y
  // На зуме z рисуем клетки уровня z+6 (не мельче 4 px), ближе — сами базовые ячейки.
  const level = Math.min(20, Math.floor(z) + 6)
  const step = TILE * Math.pow(2, z - level)
  const set = xs && (layers.cells || layers.fog) ? aggregate(level) : null

  /* Заполненность земель: цвет по доле расчищенных ячеек земли (тайл зума 14). */
  const drawSectors = () => {
    if (!layers.sectors || !sectorFill.size) return
    const sstep = sectorPx(z)
    // Число процентов внутри квадрата — когда квадрат ещё вмещает текст.
    const label = sstep >= 36
    if (label) {
      ctx.font =
        "600 " + Math.max(11, Math.min(22, sstep / 6)) + "px sans-serif"
      ctx.textAlign = "center"
      ctx.textBaseline = "middle"
    }
    sectorFill.forEach((n, k) => {
      const p = (n * 100) / SECTOR_AREA
      const tx = sectorX(k),
        ty = sectorY(k)
      let px = tx * sstep - ox
      if (px + sstep <= 0) px += world
      else if (px >= size.x) px -= world
      if (px + sstep <= 0 || px >= size.x) return
      const py = ty * sstep - oy
      if (py + sstep <= 0 || py >= size.y) return
      ctx.fillStyle =
        p >= 99
          ? "rgba(47,101,150,0.32)"
          : p > 40
            ? "rgba(85,129,60,0.30)"
            : p > 25
              ? "rgba(174,122,28,0.30)"
              : "rgba(158,58,85,0.30)"
      ctx.fillRect(px, py, sstep, sstep)
      if (label) {
        // Светлый ореол, чтобы цифры читались поверх тайлов OSM.
        ctx.lineWidth = 3
        ctx.strokeStyle = "rgba(251,244,226,0.75)"
        const t = percentUp(p) + "%",
          cx = px + sstep / 2,
          cy = py + sstep / 2
        ctx.strokeText(t, cx, cy)
        ctx.fillStyle = "rgba(43,29,16,0.85)"
        ctx.fillText(t, cx, cy)
      }
    })
  }

  /* Гербы: каждый квадрат земли видимого окна, не только расчищенные.
       Заливка — по знамени этой земли: зелёная, когда земля нанесена на
       карту (от четверти), красноватая — когда нет. Поверх — герб земли:
       в цвете с золотым сиянием, если такой герб ещё нужно найти, серым —
       если уже найден (знамя такого заряда где-либо поднималось). Мельче
       8 px квадраты не рисуем, герб — пока квадрат меньше 30 px. */
  const drawArms = () => {
    if (!layers.arms) return
    const sstep = sectorPx(z)
    if (sstep >= 8) {
      const armPic = sstep >= 30
      const txA = Math.floor(ox / sstep) - 1,
        txB = Math.floor((ox + size.x) / sstep) + 1
      const tyA = Math.floor(oy / sstep) - 1,
        tyB = Math.floor((oy + size.y) / sstep) + 1
      for (let ty = tyA; ty <= tyB; ty++) {
        if (ty < 0 || ty >= SECTOR_SIDE) continue
        const py = ty * sstep - oy
        if (py + sstep <= 0 || py >= size.y) continue
        for (let tx = txA; tx <= txB; tx++) {
          const px = tx * sstep - ox
          if (px + sstep <= 0 || px >= size.x) continue
          // Мир повторяется по кругу: квадрат другой копии — та же земля.
          const wx = ((tx % SECTOR_SIDE) + SECTOR_SIDE) % SECTOR_SIDE
          const k = wx * SECTOR_SIDE + ty
          const n = sectorFill.get(k) || 0
          ctx.fillStyle = sectorRaised(n)
            ? "rgba(85,129,60,0.30)"
            : "rgba(158,58,85,0.30)"
          ctx.fillRect(px, py, sstep, sstep)
          if (!armPic) continue
          let a = sectorArm.get(k)
          if (a === undefined) sectorArm.set(k, (a = armOf(wx, ty)))
          const im = armImgs[a]
          if (!im.complete || !im.naturalWidth) continue
          const sz = Math.min(sstep * 0.66, 240)
          const s = Math.min(sz / im.naturalWidth, sz / im.naturalHeight)
          const dw = im.naturalWidth * s,
            dh = im.naturalHeight * s
          const dx = px + (sstep - dw) / 2,
            dy = py + (sstep - dh) / 2
          if (raisedArms.has(a)) {
            ctx.drawImage(grayArm(a), dx, dy, dw, dh)
          } else {
            // Герб ещё не найден: рисуем в цвете с золотым сиянием,
            // чтобы такие гербы бросались в глаза. Сила сияния растёт
            // с размером квадрата, второй проход усиливает его.
            ctx.save()
            ctx.shadowColor = "rgba(255,190,64,0.85)"
            ctx.shadowBlur = Math.min(Math.max(4, sstep * 0.08), 30)
            ctx.drawImage(im, dx, dy, dw, dh)
            ctx.drawImage(im, dx, dy, dw, dh)
            ctx.restore()
          }
        }
      }
    }
  }

  /* Расчищенные ячейки — светлой охрой; в режиме тумана — прорези в пелене. */
  const drawCells = () => {
    if (!set) return
    const M = 1 << level
    const each = (fn) =>
      set.forEach((k) => {
        const tx = Math.floor(k / M),
          ty = k - tx * M
        let px = tx * step - ox
        if (px + step <= 0) px += world
        else if (px >= size.x) px -= world
        if (px + step <= 0 || px >= size.x) return
        const py = ty * step - oy
        if (py + step <= 0 || py >= size.y) return
        fn(px, py)
      })
    if (layers.fog) {
      ctx.fillStyle = "rgba(199,178,136,0.9)"
      ctx.fillRect(0, 0, size.x, size.y)
      ctx.save()
      ctx.globalCompositeOperation = "destination-out"
      ctx.beginPath()
      each((px, py) => ctx.rect(px, py, step, step))
      ctx.fill()
      ctx.restore()
    } else {
      ctx.beginPath()
      const r = step >= 7 ? 1.1 : 0.45
      each((px, py) => ctx.rect(px + r, py + r, step - 2 * r, step - 2 * r))
      ctx.fillStyle = "rgba(237,207,143,0.72)"
      ctx.fill()
      if (step >= 10) {
        ctx.strokeStyle = "rgba(174,122,28,0.5)"
        ctx.lineWidth = 1
        ctx.stroke()
      }
    }
  }

  /* Сетка, как туман в игре: тонкие линии по клеткам, жирнее — границы земель (зум 14). */
  const drawGrid = () => {
    if (!layers.grid) return
    const lines = (st, style) => {
      ctx.beginPath()
      const gx = ((-ox % st) + st) % st
      for (let x = gx; x <= size.x; x += st) {
        ctx.moveTo(x, 0)
        ctx.lineTo(x, size.y)
      }
      const gy = ((-oy % st) + st) % st
      for (let y = gy; y <= size.y; y += st) {
        ctx.moveTo(0, y)
        ctx.lineTo(size.x, y)
      }
      ctx.strokeStyle = style
      ctx.lineWidth = 1
      ctx.stroke()
    }
    lines(step, "rgba(43,29,16,0.13)")
    const sec = sectorPx(z)
    if (sec >= 44) lines(sec, "rgba(43,29,16,0.24)")
  }

  /* Сундуки: точки, крупнее и ярче с редкостью; показываем с зума 13.
       Только настоящие сундуки (ключ c:) — как их считает и сама игра:
       клады карт (t:), клятвы (o:), экспедиции (x:) и прочие даровые находки не рисуем. */
  const drawChests = () => {
    if (!(layers.finds && data && z >= 13)) return
    ctx.lineWidth = 1
    ctx.strokeStyle = "rgba(43,29,16,0.55)"
    for (const f of data.finds || []) {
      if (!isChest(f.key)) continue
      const px = mx(f.lon) * world - ox
      if (px < -8 || px > size.x + 8) continue
      const py = my(f.lat) * world - oy
      if (py < -8 || py > size.y + 8) continue
      const rr = 2.5 + (f.rarity | 0) * 1.1
      ctx.beginPath()
      ctx.arc(px, py, rr, 0, 6.28318)
      ctx.fillStyle = RARITY_COLORS[f.rarity | 0] || RARITY_COLORS[0]
      ctx.fill()
      ctx.stroke()
    }
  }

  /* Метки ходока (kit.marks): булавка ножкой в точку; слова — когда карта близко. */
  const drawMarks = () => {
    if (!(layers.marks && marks.length)) return
    ctx.lineWidth = 1.5
    ctx.strokeStyle = "#4A3420"
    for (const mk of marks) {
      const px = mx(mk.lon) * world - ox
      if (px < -40 || px > size.x + 40) continue
      const py = my(mk.lat) * world - oy
      if (py < -40 || py > size.y + 40) continue
      const head = py - 16
      ctx.beginPath()
      ctx.moveTo(px, py - 10)
      ctx.lineTo(px, head)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(px, head, 6.5, 0, 6.28318)
      ctx.fillStyle =
        MARK_COLORS[(((mk.color | 0) % 5) + 5) % 5] || MARK_COLORS[0]
      ctx.fill()
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(px, head, 2.4, 0, 6.28318)
      ctx.fillStyle = "#FFF6E0"
      ctx.fill()
      if (mk.words) {
        // Как в игре: слова показываются, когда километр на экране уже велик.
        const pxKm =
          (1000 * world) / (EQUATOR_M * Math.cos((mk.lat * Math.PI) / 180))
        if (pxKm >= 90) {
          const label =
            mk.words.length > 22
              ? mk.words.slice(0, 21).trimEnd() + "…"
              : mk.words
          ctx.font = "11px sans-serif"
          const bw = ctx.measureText(label).width + 12
          ctx.fillStyle = "rgba(255,246,224,0.92)"
          ctx.beginPath()
          if (ctx.roundRect) ctx.roundRect(px - bw / 2, py + 4, bw, 16, 8)
          else ctx.rect(px - bw / 2, py + 4, bw, 16)
          ctx.fill()
          ctx.fillStyle = "#4A3420"
          ctx.textAlign = "center"
          ctx.textBaseline = "middle"
          ctx.fillText(label, px, py + 12)
        }
      }
    }
  }

  drawSectors()
  drawArms()
  drawCells()
  drawGrid()
  drawChests()
  drawMarks()
}

/* ---- Чтение файла. ---- */
function loadFile(file) {
  const reader = new FileReader()
  reader.onload = () => {
    let o
    try {
      o = JSON.parse(reader.result)
    } catch (err) {
      return fail("Не удалось разобрать JSON: " + err.message)
    }
    if (!o || typeof o !== "object" || o.app !== "fogwalk")
      return fail('Это не сохранение Fogwalk: поле app не равно "fogwalk".')
    setData(o, file.name)
  }
  reader.onerror = () => fail("Не удалось прочитать файл.")
  reader.readAsText(file)
}

function fail(msg) {
  const el = $("#error")
  el.hidden = false
  el.innerHTML = "<h2>Не загружено</h2><p>" + esc(msg) + "</p>"
}

/* ---- Разбор и показ. ---- */

function setData(o, name) {
  data = o
  agg.clear()
  sectorFill.clear()
  sectorArm.clear()
  raisedArms.clear()
  // Метки ходока — строки «id|lat|lon|color|words», разбирает stats.js.
  marks = parseMarks(o.kit)

  const cells = o.cells || []
  xs = new Int32Array(cells.length)
  ys = new Int32Array(cells.length)
  let minX = Infinity,
    maxX = -Infinity,
    minY = Infinity,
    maxY = -Infinity
  const perY = new Map()
  for (let i = 0; i < cells.length; i++) {
    const x = cellX(cells[i]),
      y = cellY(cells[i])
    xs[i] = x
    ys[i] = y
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
    perY.set(y, (perY.get(y) || 0) + 1)
    const sk = sectorKey(x, y)
    if (!sectorFill.has(sk)) sectorArm.set(sk, armOf(sectorX(sk), sectorY(sk)))
    sectorFill.set(sk, (sectorFill.get(sk) || 0) + 1)
  }
  let areaM2 = 0
  for (const [y, n] of perY) {
    const m = (EQUATOR_M * Math.cos((latOf((y + 0.5) / N) * Math.PI) / 180)) / N
    areaM2 += n * m * m
  }
  // Нанесённая на карту земля (от четверти) подняла знамя своего герба:
  // такой заряд уже найден и на карте рисуется серым.
  sectorFill.forEach((n, k) => {
    if (sectorRaised(n)) raisedArms.add(sectorArm.get(k))
  })

  const hasCells = cells.length > 0
  const { days, finds, ledger } = computeStats(o)
  render({
    name,
    hasCells,
    count: cells.length,
    areaM2,
    minX,
    maxX,
    minY,
    maxY,
    days,
    finds,
    ledger,
  })

  /* Куда смотреть: рамка по ячейкам, иначе по всем точкам маршрутов и находкам. */
  if (hasCells) {
    map.fitBounds(
      L.latLngBounds(
        [latOf((maxY + 1) / N), lonOf(minX / N)],
        [latOf(minY / N), lonOf((maxX + 1) / N)],
      ),
      { padding: [50, 50] },
    )
  } else {
    const pts = []
    for (const w of o.walks || [])
      for (let i = 0; i + 1 < (w.route || []).length; i += 2)
        pts.push([w.route[i], w.route[i + 1]])
    for (const f of o.finds || []) pts.push([f.lat, f.lon])
    if (pts.length)
      map.fitBounds(L.latLngBounds(pts), { padding: [50, 50], maxZoom: 16 })
  }
  schedule()
}

/* ---- Панель. ---- */
const nf0 = new Intl.NumberFormat("ru-RU")
const nf1 = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 })
const fmtKm = (m) => nf1.format(m / 1000) + " км"
// Отрицательные суммы (траты) показываем со знаком минус.
const fmtS = (v) => (v < 0 ? "−" + nf0.format(-v) : nf0.format(v))
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  )
// Строка панели «подпись — значение»: значение экранируется; cls — отступ
// (sub — первый уровень, sub2 — второй).
const row = (label, value, cls = "") =>
  `<div class="kv${cls ? ` ${cls}` : ""}"><span>${esc(label)}</span><b>${esc(value)}</b></div>`
const sub = (label, v) => (v ? row(label, fmtS(v), "sub") : "")
const sub2 = (label, v) => (v ? row(label, fmtS(v), "sub2") : "")
/* История: день/неделя/месяц с шагом назад-вперёд; shift — сколько
     периодов назад от текущего, 0 = текущий. Диапазоны и суммы —
     histRange и histSum из stats.js. */
const histState = { unit: "day", shift: 0 }
const fmtDay = (d) =>
  new Date(d * 86400000).toLocaleDateString("ru-RU", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "2-digit",
  })

// История: контейнер рисуется вместе с панелью, содержимое — renderHist
// (он же перевешивает слушатели после каждой перерисовки).
function renderHist() {
  const box = $("#hist-view")
  if (!box) return
  const [from, to] = histRange(histState.unit, histState.shift)
  const sum = histSum(data, from, to)
  const fd = (ms) =>
    new Date(ms).toLocaleDateString("ru-RU", {
      day: "numeric",
      month: "short",
    })
  const a2 = new Date(from)
  const label =
    histState.unit === "day"
      ? a2.toLocaleDateString("ru-RU", {
          weekday: "short",
          day: "numeric",
          month: "short",
        })
      : histState.unit === "week"
        ? `${fd(from)}–${fd(to - 1)}`
        : a2.toLocaleDateString("ru-RU", { month: "long" }) +
          (a2.getFullYear() !== new Date().getFullYear()
            ? ` ${a2.getFullYear()}`
            : "")
  const units = [
    ["day", "день"],
    ["week", "неделя"],
    ["month", "месяц"],
  ]
  box.innerHTML = `
<div class="hist-units">
  ${units
    .map(
      ([u, t]) =>
        `<label><input type="radio" name="hist-unit" value="${u}"${
          histState.unit === u ? " checked" : ""
        } /> ${t}</label>`,
    )
    .join("")}
</div>
<div class="hist-step">
  <button type="button" id="hist-prev" class="hist-btn" title="Предыдущий период">‹</button>
  <span class="hist-label">${label}</span>
  <button type="button" id="hist-next" class="hist-btn" title="Следующий период"${
    histState.shift >= 0 ? " disabled" : ""
  }>›</button>
</div>
<div class="kv"><span>Сундуки</span><b>${nf0.format(sum.chests)}</b></div>
${sum.rar.map((n, i) => (n ? sub2(RARITY_LABELS[i], n) : "")).join("")}
${sub("Золото собрано", sum.coins)}
${sum.spent ? row("Золото потрачено", sum.spent, "sub") : ""}
${sub("Опыт собрано", sum.xp)}`
  box.querySelectorAll('input[name="hist-unit"]').forEach((r) =>
    r.addEventListener("change", (ev) => {
      histState.unit = ev.target.value
      histState.shift = 0
      renderHist()
    }),
  )
  $("#hist-prev").addEventListener("click", () => {
    histState.shift--
    renderHist()
  })
  $("#hist-next").addEventListener("click", () => {
    if (histState.shift < 0) {
      histState.shift++
      renderHist()
    }
  })
}

/* ---- Карточки панели: каждая функция возвращает HTML своей карточки. ---- */

function cardWorld(a) {
  const km2 = a.areaM2 / 1e6
  const share = km2 > 0 ? Math.max(1, Math.round(EARTH_KM2 / km2)) : null
  const cellM =
    (EQUATOR_M *
      Math.cos((latOf((a.minY + a.maxY + 1) / 2 / N) * Math.PI) / 180)) /
    N
  return `<section class="card"><h2>Мир</h2>
${row("Расчищено ячеек", nf0.format(a.count))}
${row("Площадь", `${km2 >= 100 ? nf0.format(Math.round(km2)) : nf1.format(km2)} км²`)}
${share ? row("Доля мира", `1 : ${nf0.format(share)}`) : ""}
${row("Ячейка", `≈ ${Math.round(cellM)} м`)}
</section>`
}

function cardDays(a) {
  return `<section class="card"><h2>Дни</h2>
${row(
  "Дней",
  `${nf0.format(a.days.n)}${
    a.days.firstDay !== null
      ? ` (${fmtDay(a.days.firstDay)} — ${fmtDay(a.days.lastDay)})`
      : ""
  }`,
)}
${row("Пройдено", fmtKm(a.days.dMeters))}
${row("Ячеек за дни", nf0.format(a.days.dCells))}
${a.days.dSteps ? row("Шагов", nf0.format(a.days.dSteps)) : ""}
${a.days.dBeacon ? row("Дней с маяком", nf0.format(a.days.dBeacon)) : ""}
</section>`
}

function cardChests(a) {
  const chips = a.finds.byRarity
    .map(
      (n, i) =>
        `<span class="chip"><i class="dot" style="background:${RARITY_COLORS[i]}"></i>${nf0.format(n)} ${RARITY_NAMES[i]}</span>`,
    )
    .join("")
  const starChips = a.finds.stars
    .map((n, i) =>
      i > 0 && n
        ? `<span class="chip">${"★".repeat(i)} ${nf0.format(n)}</span>`
        : "",
    )
    .filter(Boolean)
    .join("")
  return `<section class="card"><h2>Сундуки</h2>
${row("Открыто", nf0.format(a.finds.n))}
<div class="chips">${chips}</div>
${a.finds.relics ? row("Видов реликвий", nf0.format(a.finds.relics)) : ""}
${starChips ? `<div class="chips">${starChips}</div>` : ""}
<label class="toggle"><input type="checkbox" id="ly-finds" ${layers.finds ? "checked" : ""} /> показать на карте <span class="mini">(с зума 13)</span></label>
</section>`
}

function cardTreasury(a) {
  const lg = a.ledger
  const lSpend =
    lg.spend.oath +
    lg.spend.craft +
    lg.spend.mon +
    lg.spend.gear +
    lg.spend.cosm +
    lg.spend.other
  let lGold = 0,
    lXpT = 0
  for (const [k] of CAT_LABELS) {
    lGold += lg.cat[k][0]
    lXpT += lg.cat[k][1]
  }
  const catRows = (i) =>
    CAT_LABELS.map(([k, label]) =>
      lg.cat[k][i] ? sub2(label, lg.cat[k][i]) : "",
    ).join("")
  // Разбор «из находок»: сундуки, клады карт, клятвы, остальное (экспедиции
  // и дары). Порядок массива задаёт порядок строк.
  const findRows = (i) =>
    [
      ["сундуки", a.finds.fs.c[i]],
      ["клады", a.finds.fs.t[i]],
      ["клятвы", a.finds.fs.o[i]],
      ["прочее", a.finds.fs.x[i]],
    ]
      .map(([label, v]) => (v ? sub2(label, v) : ""))
      .join("")
  const spendRows = [
    ["клятвы", lg.spend.oath],
    ["крафт", lg.spend.craft],
    ["монументы", lg.spend.mon],
    ["снаряжение", lg.spend.gear],
    ["косметика и спутники", lg.spend.cosm],
    ["прочее", lg.spend.other],
  ]
    .map(([label, v]) => sub2(label, -v))
    .join("")
  return `<section class="card"><h2>Казна</h2>
${row("Золото", nf0.format(a.finds.fCoins + lGold - lSpend))}
${sub("из находок", a.finds.fCoins)}
${findRows(0)}
${lGold ? sub("награды по журналу", lGold) : ""}
${catRows(0)}
${sub("потрачено", -lSpend)}
${spendRows}
${row("Опыт", nf0.format(lXpT + a.finds.fXp))}
${sub("из находок", a.finds.fXp)}
${findRows(1)}
${lXpT ? sub("награды по журналу", lXpT) : ""}
${catRows(1)}
</section>`
}

function cardKit(k) {
  const rows = []
  // Значения экранирует row — здесь они сырые; незнакомый id выводится как есть.
  rows.push([
    "Туман",
    (k.fog ? kitName(FOG_NAMES, k.fog) : "—") +
      (k.fogDensity != null
        ? ` · ${Math.round(k.fogDensity * 100)} % плотности`
        : ""),
  ])
  if (k.companion) rows.push(["Спутник", kitName(PAL_NAMES, k.companion)])
  if (Array.isArray(k.owned))
    rows.push(["Куплено", `${nf0.format(k.owned.length)} предметов`])
  const gear = Object.entries(k.gear || {})
  if (gear.length) {
    rows.push(["Снаряжение", ""])
    gear.forEach(([id, l]) =>
      rows.push([kitName(GEAR_NAMES, id), `ур. ${l}`, "sub"]),
    )
  }
  const bond = Object.entries(k.bond || {})
  if (bond.length) {
    rows.push(["Дружба", ""])
    bond.forEach(([id, m]) =>
      rows.push([kitName(PAL_NAMES, id), fmtKm(m), "sub"]),
    )
  }
  if (k.shields) rows.push(["Щиты", nf0.format(k.shields)])
  if (Array.isArray(k.shielded) && k.shielded.length)
    rows.push(["Дней под щитом", nf0.format(k.shielded.length)])
  if (k.altars) rows.push(["Алтари", `${nf0.format(k.altars)} в сумке`])
  if (Array.isArray(k.ring) && k.ring.length >= 2)
    rows.push(["Кольцо", `${nf0.format(k.ring.length / 2)} точек`])
  if (Array.isArray(k.sites) && k.sites.length)
    rows.push(["Монументы", nf0.format(k.sites.length)])
  const looks = Object.entries(k.looks || {})
  if (looks.length) {
    rows.push(["Облик", ""])
    looks.forEach(([c, v]) =>
      rows.push([
        kitName(LOOK_KIND_NAMES, c),
        kitName(LOOK_NAMES[c] || {}, v),
        "sub",
      ]),
    )
  }
  const bag = Object.entries(k.bag || {})
  if (bag.length) {
    rows.push(["Сумка мастерской", ""])
    bag.forEach(([id, n]) =>
      rows.push([kitName(BAG_NAMES, id), `× ${n}`, "sub"]),
    )
  }
  if (k.luck) rows.push(["Удача", nf0.format(k.luck)])
  return `<section class="card"><h2>Снаряжение</h2>
${rows.map((r) => row(r[0], r[1], r[2])).join("")}
</section>`
}

function render(a) {
  $("#error").hidden = true
  $("#btn-label").textContent = "Загрузить другой файл…"
  // Сведения о файле — в первой секции панели; подсказка после загрузки не нужна.
  const fm = /fogwalk-(\d{4}-\d{2}-\d{2})/.exec(a.name)
  $("#save-name").textContent = a.name
  $("#save-file").hidden = false
  $("#save-date").textContent = fm
    ? new Date(fm[1] + "T00:00:00Z").toLocaleDateString("ru-RU", {
        timeZone: "UTC",
        day: "numeric",
        month: "long",
        year: "numeric",
      })
    : "дата в имени не найдена"
  $("#save-created").hidden = false
  $("#file-hint").hidden = true
  const s = $("#stats")
  s.hidden = false
  const parts = []
  if (a.hasCells) parts.push(cardWorld(a))
  if (a.days.n) parts.push(cardDays(a))
  if (a.finds.n) parts.push(cardChests(a))
  parts.push(cardTreasury(a))
  if (data.finds || data.ledger) {
    // История: контейнер с пустым #hist-view — содержимое рисует renderHist.
    parts.push(`<section class="card"><h2>История</h2>
<div id="hist-view"></div>
</section>`)
  }
  if (data.kit) parts.push(cardKit(data.kit))
  s.innerHTML = parts.join("")
  renderHist()

  // Переключатель сундуков живёт в карточке «Сундуки» — привяжем после отрисовки.
  const lyFinds = $("#ly-finds")
  if (lyFinds)
    lyFinds.addEventListener("change", (ev) => {
      layers.finds = ev.target.checked
      schedule()
    })
}

/* ---- Управление. ---- */
$("#file").addEventListener("change", (ev) => {
  const f = ev.target.files && ev.target.files[0]
  if (f) loadFile(f)
  ev.target.value = ""
})

$("#ly-grid").addEventListener("change", (ev) => {
  layers.grid = ev.target.checked
  schedule()
})
$("#ly-marks").addEventListener("change", (ev) => {
  layers.marks = ev.target.checked
  schedule()
})
// Заливка карты — одна из четырёх: расчищенное, туман, заполненность земель
// или гербы; подсказки — у заполненности и гербов.
document.querySelectorAll('input[name="fill"]').forEach((r) => {
  r.addEventListener("change", (ev) => {
    if (!ev.target.checked) return
    layers.cells = ev.target.value === "cells"
    layers.fog = ev.target.value === "fog"
    layers.sectors = ev.target.value === "sectors"
    layers.arms = ev.target.value === "arms"
    $("#fill-legend").hidden = !layers.sectors
    $("#arms-legend").hidden = !layers.arms
    schedule()
  })
})

// Гербы: нажатие в квадрат земли показывает её герб карточкой, как в игре
// (карточка земли: рисунок герба, имя земли, доля и поднято ли знамя).
map.on("click", (ev) => {
  if (!layers.arms) return
  const w = ev.latlng.wrap()
  const tx = Math.floor(mx(w.lng) * SECTOR_SIDE),
    ty = Math.floor(my(w.lat) * SECTOR_SIDE)
  if (tx < 0 || ty < 0 || tx >= SECTOR_SIDE || ty >= SECTOR_SIDE) return
  const k = tx * SECTOR_SIDE + ty
  const n = sectorFill.get(k) || 0
  const a = sectorArm.get(k) ?? armOf(tx, ty)
  const p = (n * 100) / SECTOR_AREA
  L.popup({ className: "arm-pop", closeButton: true })
    .setLatLng(ev.latlng)
    .setContent(
      `<img src="${ARM_SRC[a]}" alt="${esc(ARM_NAMES[a])}"` +
        (raisedArms.has(a)
          ? ' style="filter: grayscale(1); opacity: 0.55">'
          : ">") +
        `<div><div class="land">${esc(sectorName(tx, ty))}</div>` +
        `<div>герб: <b>${esc(ARM_NAMES[a])}</b></div>` +
        `<div class="note">` +
        (n
          ? `нанесено на карту ${percentUp(p)}% · `
          : "ничего не расчищено · ") +
        (sectorRaised(n)
          ? '<span class="ok">знамя поднято</span>'
          : "знамя не поднято") +
        "</div></div>",
    )
    .openOn(map)
})

window.addEventListener("dragover", (ev) => {
  ev.preventDefault()
  document.body.classList.add("drag")
})
window.addEventListener("dragleave", (ev) => {
  if (!ev.relatedTarget) document.body.classList.remove("drag")
})
window.addEventListener("drop", (ev) => {
  ev.preventDefault()
  document.body.classList.remove("drag")
  const f = ev.dataTransfer.files && ev.dataTransfer.files[0]
  if (f) loadFile(f)
})

/* ---- Рисунки гербов: те же, что в игре (res/drawable-nodpi), webp до 160 px
     на сторону. ARM_SRC выше — 24 data-URI по порядку зарядов, вставлены
     генератором; картинки рисуются в квадратах земель и в попапе герба. ---- */
const armImgs = ARM_SRC.map((src) => {
  const im = new Image()
  im.onload = () => schedule()
  im.src = src
  return im
})

/* Серая полупрозрачная копия герба для найденных зарядов. ctx.filter
     на каждый drawImage тормозит (фильтр гоняется per-pixel при каждой
     перерисовке), поэтому он применяется один раз: копии готовятся лениво
     (всего 24 герба) и дальше рисуются как обычные картинки, без save/restore. */
const armGray = []
const grayArm = (a) => {
  let c = armGray[a]
  if (!c) {
    const im = armImgs[a]
    c = document.createElement("canvas")
    c.width = im.naturalWidth
    c.height = im.naturalHeight
    const g = c.getContext("2d")
    g.globalAlpha = 0.55
    g.filter = "grayscale(1)"
    g.drawImage(im, 0, 0)
    armGray[a] = c
  }
  return c
}

draw()
