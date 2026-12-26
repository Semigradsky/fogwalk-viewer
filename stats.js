/* Разбор сохранения в числа: агрегация для панели (computeStats) и суммы
   за календарный период (histRange/histSum). Чистые функции над данными
   бэкапа, без DOM. */

export const starOf = (c) =>
  c >= 32 ? 5 : c >= 16 ? 4 : c >= 8 ? 3 : c >= 4 ? 2 : c >= 2 ? 1 : 0

/* Сундук — находка с ключом c:. Клады карт (t:), возвраты клятв (o:) и
   прочие даровые находки (x:) — не сундуки: игра их в счёт не берёт. */
export const isChest = (key) => String(key || "").startsWith("c:")

/* Источники наград в журнале — по префиксам ref; порядок задаёт порядок строк. */
export const CAT_LABELS = [
  ["lv", "награды за уровни"],
  ["q", "ежедневные и недельные задания"],
  ["mp", "подъёмы монументов, паломничества"],
  ["sec", "вехи земель"],
  ["st", "полные сеты реликвий и их звёзды"],
  ["r", "прочее"],
]

/* Подарки круглых уровней (lvlg:) — с версии 1.18; lvlg не задевает lvl:. */
export const catOf = (ref) =>
  ref.startsWith("lvl:") || ref.startsWith("lvlg:")
    ? "lv"
    : ref.startsWith("q:") || ref.startsWith("w:")
      ? "q"
      : ref.startsWith("monxp:") || ref.startsWith("pilgrim:")
        ? "mp"
        : ref.startsWith("sec:")
          ? "sec"
          : ref.startsWith("set:") || ref.startsWith("star:")
            ? "st"
            : "r"

/* Метки ходока из kit.marks: строки «id|lat|lon|color|words», id — момент
   постановки. Битые координаты отбрасываем, порядок — по времени. */
export const parseMarks = (kit) =>
  ((kit && kit.marks) || [])
    .map((s) => {
      const p = String(s).split("|", 5)
      return {
        id: +p[0] || 0,
        lat: +p[1],
        lon: +p[2],
        color: p[3] | 0,
        words: p[4] || "",
      }
    })
    .filter((mk) => isFinite(mk.lat) && isFinite(mk.lon))
    .sort((a, b) => a.id - b.id)

/* Агрегация сохранения для панели: дни, находки, журнал. Чистая функция
   над данными бэкапа. Клетки и гербы (xs/ys, sectorFill…) разбирает
   setData — они нужны карте; рамку просмотра setData строит сама из
   маршрутов и находок (o.walks, o.finds). */
export function computeStats(o) {
  const days = o.days || []
  let dCells = 0,
    dMeters = 0,
    dSteps = 0,
    dBeacon = 0,
    firstDay = null,
    lastDay = null
  for (const d of days) {
    dCells += d.cells || 0
    dMeters += d.meters || 0
    dSteps += d.steps || 0
    if (d.beacon) dBeacon++
    if (firstDay === null || d.day < firstDay) firstDay = d.day
    if (lastDay === null || d.day > lastDay) lastDay = d.day
  }

  const finds = o.finds || []
  const byRarity = [0, 0, 0, 0]
  let n = 0,
    dup = 0
  const relicCopies = new Map()
  // Сундук — это ключ c:; в finds попадают и не сундуки: возвраты клятв (o:),
  // клады карт сокровищ (t:) и даровые находки (экспедиции x:, подарки уровней
  // lv:, ny:relic, подарки дороги st:/rf:). Золото и опыт раскладываем по ним.
  const fs = { c: [0, 0], t: [0, 0], o: [0, 0], x: [0, 0] }
  const fCat = (key) =>
    isChest(key)
      ? "c"
      : String(key || "").startsWith("t:")
        ? "t"
        : String(key || "").startsWith("o:")
          ? "o"
          : "x"
  for (const f of finds) {
    if (isChest(f.key)) {
      n++
      const rr = f.rarity | 0
      if (byRarity[rr] !== undefined) byRarity[rr]++
      if (f.duplicate) dup++
    }
    const b = fs[fCat(f.key)]
    b[0] += f.coins || 0
    b[1] += f.xp || 0
    if (f.relic) relicCopies.set(f.relic, (relicCopies.get(f.relic) || 0) + 1)
  }
  const fCoins = fs.c[0] + fs.t[0] + fs.o[0] + fs.x[0],
    fXp = fs.c[1] + fs.t[1] + fs.o[1] + fs.x[1]
  const stars = [0, 0, 0, 0, 0, 0]
  for (const c of relicCopies.values()) stars[starOf(c)]++

  const ledger = o.ledger || []
  // Журнал смешивает награды и траты (отрицательные coins): покупки, крафт,
  // взносы клятв. И то и другое раскладываем по источникам из ref.
  const cat = {}
  for (const [k] of CAT_LABELS) cat[k] = [0, 0]
  // Монументы и перенос монументов — своё, снаряжение (gear) — своё,
  // купленное навсегда — косметика и спутники (стили, облики, pal),
  // остальные покупки (усиления, карты, слухи, экспедиции…) — прочее.
  const spend = { oath: 0, craft: 0, mon: 0, gear: 0, cosm: 0, other: 0 }
  for (const e of ledger) {
    const c = e.coins || 0
    if (c < 0) {
      const ref = e.ref || ""
      if (ref.startsWith("buy:monument:") || ref.startsWith("buy:monmove:"))
        spend.mon -= c
      else if (ref.startsWith("buy:gear:")) spend.gear -= c
      else if (
        ref.startsWith("buy:style:") ||
        ref.startsWith("buy:pal:") ||
        ref.startsWith("buy:look:")
      )
        spend.cosm -= c
      else if (ref.startsWith("buy:")) spend.other -= c
      else if (ref.startsWith("craft:")) spend.craft -= c
      else spend.oath -= c // взносы клятв (oathstake:)
      continue
    }
    const b = cat[catOf(e.ref || "")]
    b[0] += c
    b[1] += e.xp || 0
  }

  return {
    days: {
      n: days.length,
      dCells,
      dMeters,
      dSteps,
      dBeacon,
      firstDay,
      lastDay,
    },
    finds: {
      n,
      byRarity,
      dup,
      fs,
      fCoins,
      fXp,
      relics: relicCopies.size,
      stars,
    },
    ledger: { spend, cat },
  }
}

/* ---- Периоды истории. Периоды — календарные (день, неделя с понедельника,
   месяц); shift — сколько периодов назад от текущего, 0 = текущий. ---- */
export const histRange = (unit, shift) => {
  const now = new Date()
  if (unit === "day") {
    const a = new Date(now.getFullYear(), now.getMonth(), now.getDate() + shift)
    return [
      a.getTime(),
      new Date(a.getFullYear(), a.getMonth(), a.getDate() + 1).getTime(),
    ]
  }
  if (unit === "week") {
    const mon = now.getDate() - ((now.getDay() + 6) % 7) + shift * 7
    const a = new Date(now.getFullYear(), now.getMonth(), mon)
    return [
      a.getTime(),
      new Date(a.getFullYear(), a.getMonth(), a.getDate() + 7).getTime(),
    ]
  }
  const a = new Date(now.getFullYear(), now.getMonth() + shift, 1)
  return [a.getTime(), new Date(a.getFullYear(), a.getMonth() + 1, 1).getTime()]
}

// Суммы по окну [from, to): сундуки — по finds (там редкости), золото
// и опыт — находки плюс журнал; траты — только отрицательные записи
// журнала (опыт в игре не тратится).
export const histSum = (data, from, to) => {
  const rar = [0, 0, 0, 0]
  let chests = 0,
    coins = 0,
    xp = 0,
    spent = 0
  for (const f of (data && data.finds) || []) {
    const at = f.at || 0
    if (at < from || at >= to) continue
    coins += f.coins || 0
    xp += f.xp || 0
    if (isChest(f.key)) {
      chests++
      const rr = f.rarity | 0
      if (rar[rr] !== undefined) rar[rr]++
    }
  }
  for (const e of (data && data.ledger) || []) {
    const at = e.at || 0
    if (at < from || at >= to) continue
    const c = e.coins || 0
    if (c < 0) spent -= c
    else {
      coins += c
      xp += e.xp || 0
    }
  }
  return { chests, rar, coins, spent, xp }
}
