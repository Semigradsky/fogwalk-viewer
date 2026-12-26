/* Сетка fogwalk: базовые ячейки — тайлы Web Mercator зума 20, ключ = x·2^32 + y.
   Земли (секторы) — тайлы зума 14: 64×64 базовых ячеек. Проекция и обратно;
   чистая математика, без DOM. */

export const N = 1 << 20
export const TILE = 256
export const EQUATOR_M = 40075016.686
export const EARTH_KM2 = 510072000

/* ---- Земли: сторона в базовых ячейках, ключ земли, пиксельный размер на зуме z,
   порог знамени (четверть земли) и ключи координат. ---- */
export const SECTOR_CELLS = 64 // базовых ячеек на сторону земли
export const SECTOR_SIDE = 1 << 14 // земель на ось мира (тайлов зума 14) = 16384
export const SECTOR_AREA = SECTOR_CELLS * SECTOR_CELLS // ячеек в земле = 4096
export const SECTOR_QUARTER = SECTOR_AREA / 4 // ячеек для знамени = 1024

export const sectorKey = (x, y) => (x >>> 6) * SECTOR_SIDE + (y >>> 6) // x, y — базовые ячейки
export const sectorX = (k) => Math.floor(k / SECTOR_SIDE)
export const sectorY = (k) => k - sectorX(k) * SECTOR_SIDE
export const sectorPx = (z) => TILE * Math.pow(2, z - 14) // сторона земли в px
export const sectorRaised = (n) => n >= SECTOR_QUARTER // знамя земли поднято

export const cellX = (k) => Math.floor(k / 4294967296)
export const cellY = (k) => k - cellX(k) * 4294967296

export const mx = (lon) => (lon + 180) / 360
export const my = (lat) => {
  const s = Math.sin((Math.min(85.05, Math.max(-85.05, lat)) * Math.PI) / 180)
  return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)
}
export const latOf = (m) =>
  (Math.atan(Math.sinh(Math.PI * (1 - 2 * m))) * 180) / Math.PI
export const lonOf = (m) => m * 360 - 180
