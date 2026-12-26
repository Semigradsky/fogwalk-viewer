/* Названия купленного (kit) для панели: id из сохранения → текст из игры.
   Импортируется из app.js. */

/* ---- Названия купленного: id из сохранения → текст из игры
   (res/values-ru/strings.xml, ContentRu.kt). Незнакомый id выводится
   как есть — сохранение из будущей версии не должно терять данные. ---- */
export const FOG_NAMES = {
  parchment: "Старый пергамент",
  snow: "Дыхание зимы",
  midnight: "Звёздная ночь",
  ember: "Пепел дракона",
  aurora: "Эльфийские огни",
  mist: "Серебряный туман",
}
export const PAL_NAMES = {
  hedgehog: "Ёжик",
  cat: "Кот",
  fox: "Лис",
  owl: "Сова",
  elder: "Странник",
  granny: "Бабушка",
  token: "Золотая фишка",
}
export const GEAR_NAMES = {
  cloak: "Туманный плащ",
  senses: "Чутьё охотника",
  satchel: "Котомка алхимика",
  boots: "Сапоги-скороходы",
  hook: "Крюк-кошка",
  altars: "Печать хранителя алтарей",
}
// Название вида убранства и его значения; значения у видов пересекаются
// (золото, угли), поэтому хранятся по видам.
export const LOOK_KIND_NAMES = {
  trail: "След",
  stone: "Камень",
  frame: "Рамка",
  burst: "Вспышка",
}
export const LOOK_NAMES = {
  trail: {
    ink: "Чернила",
    gold: "Золотая нить",
    ember: "Угли",
    frost: "Иней",
    fireflies: "Светлячки",
    paws: "Следы",
    garland: "Гирлянда",
  },
  stone: {
    stone: "Тёсаный камень",
    marble: "Мрамор",
    bronze: "Бронза",
    jade: "Нефрит",
    obsidian: "Обсидиан",
    gold: "Золото",
  },
  frame: {
    plain: "Простая",
    silver: "Серебро",
    emerald: "Изумруд",
    ruby: "Рубин",
    aurora: "Сияние севера",
  },
  burst: {
    confetti: "Конфетти",
    coins: "Золотой дождь",
    petals: "Лепестки",
    snow: "Снежок",
    stars: "Звёзды",
    embers: "Угли",
    fireworks: "Фейерверк",
  },
}
export const BAG_NAMES = {
  star: "Падающая звезда",
  compass: "Компас искателя",
  key: "Золотой ключ",
}
export const kitName = (map, id) => map[id] || id
