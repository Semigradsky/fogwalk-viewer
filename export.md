# The backup file

Settings → *Save* (`ui/settings/SettingsScreen.kt`) writes the whole explored world as one JSON file named `fogwalk-<today>.json` (the system's *create document* sheet, MIME `application/json`, truncated write). Settings → *Load* picks a file and merges it back — nothing is lost on either side. The JSON itself comes from `Backup.export` in `app/src/main/java/app/fogwalk/data/Backup.kt` and is one line, no indentation.

`version` is `1` and has never changed. The dates below are release notes: 1.0 backups carry no `walks`, backups before 1.9 no `kit`, before 1.18 no `marks` — all are read with `opt` on import.

## Top level

| Key | Type | What it is |
|---|---|---|
| `app` | string | `"fogwalk"`; import refuses anything else |
| `version` | number | `1` |
| `cells` | array of long | Ids of every explored base cell (~20–40 m across; the id encodes the position, see `geo/Grid`). First-seen times are dropped to keep the file small. |
| `days` | array | One row per calendar day, below |
| `finds` | array | Every chest opened, below |
| `ledger` | array | Every grant of gold and XP not tied to a cell, below |
| `walks` | array | Journeys with their routes, below |
| `kit` | object | The bought-and-earned half of the settings, below |

## `days`

| Field | Type | Meaning |
|---|---|---|
| `day` | long | Epoch day in the local zone |
| `cells` | int | New cells that day |
| `meters` | double | Metres walked |
| `caches` | int | Chests opened |
| `rare` | int | Chests of rare quality or better |
| `beacon` | boolean | The beacon was reached |
| `night` | int | Cells revealed 22:00–04:00 |
| `dawn` | int | Cells revealed 04:00–07:00 |
| `steps` | int | Pedometer steps; absent in older backups |

## `finds`

| Field | Type | Meaning |
|---|---|---|
| `key` | string | The find's primary key: a cache key (`domain/Caches`, each cache opens once), an oath's payout `o:$week`, or the legendary relic of a great round-level gift `lv:$level` (1.18) |
| `at` | long | Epoch millis |
| `rarity` | int | Cache rarity |
| `relic` | string | Relic id; empty when the chest held only sparks |
| `duplicate` | boolean | The relic was already in the collection and turned into sparks |
| `coins`, `xp` | int | What the chest held |
| `lat`, `lon` | double | Where it stood |

## `ledger`

| Field | Type | Meaning |
|---|---|---|
| `ref` | string | Unique reward reference — quests, beacons, sector milestones, level rewards, their round-level gifts and the deeds (the last two since 1.18), purchases; each reward is granted once (the primary key). A few refs are pure notes with no gold or XP: `keyed:$cache` marks a chest already doubled by a golden key (1.18) |
| `at` | long | Epoch millis |
| `coins`, `xp` | int | What it paid. `coins` can be **negative** — spending, not a reward: oath stakes (`oathstake:`), workshop crafts (`craft:`), shop purchases (`buy:`). `xp` is never negative |

The gold and XP balances are nowhere in the file: gold is the **net** sum of `ledger` and `finds` coins (rewards minus stakes/crafts/purchases), XP is the sum of `ledger`, `finds` and one point per cell.

## `walks`

| Field | Type | Meaning |
|---|---|---|
| `start`, `end` | long | Epoch millis |
| `meters` | double | Metres walked |
| `cells` | int | Cells revealed |
| `caches` | int | Chests opened |
| `steps` | int | Pedometer steps; may be absent |
| `lat`, `lon` | double | Where it began, for the journal line |
| `route` | array of numbers | The route as flat lat, lon pairs (lat₁, lon₁, lat₂, lon₂…), rounded to 6 decimals (~0.1 m). One point per the walker's step, about every 10 m; waypoint times are re-derived on import by interpolating between `start` and `end`. |

## `kit`

| Field | Type | Meaning |
|---|---|---|
| `owned` | array of string | Shop items bought for good (fog styles, companions…) |
| `fog` | string | The fog style id worn |
| `fogDensity` | double | 0.6–1 |
| `companion` | string | Who walks the map (`domain/Companions` key) |
| `gear` | object string→int | Gear piece id → level |
| `bond` | object string→double | Companion key → metres walked together, for friendship |
| `shields` | int | Streak wards in the satchel |
| `shielded` | array of long | Epoch days a ward covered |
| `altars` | int | Altars in the satchel |
| `ring` | array of numbers | Altars set on the ground, in order, as flat lat, lon pairs |
| `sites` | array of string | One per monument: `sector|lat|lon|words` (`domain/Monuments`) |
| `looks` | object string→string | Kind prefix (trail, stone, frame, burst) → look id worn |
| `bag` | object string→int | Workshop recipe id → crafted items not used yet |
| `luck` | int | Golden keys turned: the next chests give twice as much |
| `marks` | array of string | The walker's own pins on the map: `id\|lat\|lon\|color\|words`, one per mark (id = the moment it was set, color 0–4, up to 80 characters of words, at most 200 marks) |

## How import merges

Everything lands in one Room transaction, and the map is re-read after:

- `cells` — inserted with first-seen = now, in chunks of 5000; duplicates ignored.
- `days` — field-wise `max`, `beacon` or-ed.
- `finds` — inserted with `seen = true` (no chest animation replay); duplicates ignored.
- `ledger` — granted only when the `ref` is new.
- `walks` — skipped when a walk with the same `start` exists; otherwise the walk is inserted and its waypoints rebuilt from `route` with interpolated times.

The kit merges never-less on either side (`mergeKit`):

- `owned` and `shielded` — union.
- `gear`, `bag`, `bond` — per-key `max`.
- `shields`, `altars`, `luck` — `max`.
- `marks` — union by id; on a clash the local one stands.
- `ring` — taken only when the local ring is empty.
- `sites` — imported plus local; on the same sector the local one stands.
- `looks` — only for kinds with nothing chosen here yet, and only looks that end up owned.
- `fog`, `fogDensity`, `companion` — taken only when the local value is still the untouched default and the imported one is owned.

## What is not exported

The other half of the settings — preferences and ephemeral state: theme, language, units, name, onboarding and story flags, reminder and notification settings, haptics, step counting and Health Connect, last map position, the background-walk flag, badges and level seen, the oath, treasure map, race, rumour, compass, expedition, shrines of the day and past shrines, lantern and radar charms, pinned walks, dismissed chests, the folded panel, the screen kept on during a walk. A restored file brings back the world and the kit, not the preferences.
