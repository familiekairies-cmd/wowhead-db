# Wo wir stehen — Stand 2026-12-30, 11:15 UTC

Diese Datei ist der Momentaufnahme-Faden: was läuft, was belegt ist, was offen ist.
Sie soll es erlauben, ohne Vorwissen einzusteigen.

---

## 1. Das Ziel

Ein **eigenes WoW-Addon** für *World of Warcraft: Forever*. Dafür wird die
Wowhead-Datenbank täglich gespiegelt — **ohne Patricks Heim-IP zu verbrennen**.

Der Scraping-Stack kommt aus dem Referenz-Repo `uposum/wow-forever-scraper`:
ein echter Chrome mintet ein `aws-waf-token` (~72 h gültig, IP-ungebunden), womit
die AWS-WAF-JS-Challenge umgangen wird. Wowhead hat keine offizielle API.

## 2. Was läuft

| | |
|---|---|
| Repo | `github.com/familiekairies-cmd/wowhead-db` (öffentlich → unbegrenzte Actions-Minuten) |
| Workflows | `scrape.yml` (4 Caller-Jobs) → `scrape-one.yml` (wiederverwendbar, `workflow_call`) |
| Zeitplan | Cron `29 3 * * *` (täglich) + manuell per `workflow_dispatch` |
| Job-Timeout | 355 min (GitHub-Miete ist ~6 h/Job) |
| Budgets | Crawl-Deadline 265 min, Listing-Deadline 65 min |
| Items/NPCs | forever/classic/mop-classic 60.000/30.000 · retail 200.000/70.000 |

**Daten landen an zwei Orten:**
1. als Commit `data/<sektion>/` im Repo (das ist die eigentliche Datenbank),
2. als Artefakt `scrape-<sektion>` (30 Tage Aufbewahrung) — seit Commit
   `4d64610` enthalten die Artefakte jetzt auch die `.jsonl`-Dateien, nicht nur
   das Manifest. Vorher ging ein 220-Minuten-Lauf mitsamt 481.000 Drop-Zeilen
   verloren, weil der Commit fehlschlug und der Runner weggeräumt wurde.

## 3. Belegt: wir haben tatsächlich Daten

Run `52682071090` (Run-Nummer 17, `completed/success`). Alle vier Sektionen
haben Snapshot-Commits erzeugt:

```
221b73a retail: daily snapshot 2026-12-30
e84bdf5 forever: daily snapshot 2026-12-30
ce88175 classic: daily snapshot 2026-12-30
d7a264c mop-classic: daily snapshot 2026-12-30
```

Im Repo liegen ~85 MB. Die Zahlen aus den Manifesten:

| Sektion | gelesene Item-Seiten | Drop-Tabellen | Drop-Zeilen | NPC-Seiten | NPC m. Spawns | Items | Laufzeit |
|---|---|---|---|---|---|---|---|
| retail | 7.371 | 2.853 | 274.510 | 2.491 | 1.834 | 50.000 | 266 min |
| forever | 9.687 | 6.923 | 504.393 | 2.713 | 2.511 | 26.223 | 268 min |
| classic | 9.967 | 8.224 | 463.325 | **0** | **0** | 24.541 | 267 min |
| mop-classic | 6.817 | 6.350 | 465.721 | 2.128 | 1.889 | 62.860 | 269 min |
| **gesamt** | **33.842** | | **1.707.949** | **7.332** | | **163.624** | |

Zum Vergleich: der einzige vorher erfolgreiche Lauf (forever, kaputtes Setup)
kam auf 5.396 Seiten / 481.277 Drop-Zeilen. Dieselbe Sektion schafft jetzt
9.687 Seiten — plus 80 % bei vergleichbarer Zeit.

### Was in den Daten drin ist

**`items.jsonl`** — Listungsdaten pro Item: `id, name, slug, quality, itemLevel,
requiredLevel, slot, armor, stats, obtainedBy, from, sellCopper`.

**`item-pages.jsonl`** — der eigentliche Schatz. Feldverteilung bei forever
(9.687 Datensätze):

| Feld | Anzahl | Bedeutung |
|---|---|---|
| `droppedBy` | 6.923 | wer droppt es, mit Chance |
| `disenchant` | 4.208 | was darausgezaubert wird |
| `containedInObject` | 2.230 | in welchen Containern |
| `containedInItem` | 2.201 | in welchen Items/Beuteln |
| `fishedIn` | 674 | wo gefischt wird |
| `soldBy` | 593 | Vendor |
| `rewardFrom` | 527 | Quest |
| `createdBy` | 370 | Handwerk |
| `pickpocketedFrom` | 217 | Taschen |
| `minedFrom` / `skinnedFrom` / `gatheredFrom` | 97 / 34 / 31 | Bergbau / Kürschner / Kräuter |

Drop-Zeilen haben das Format **`[npcId, fallender Prozentwert, Stichproben]`**
(siehe `src/wowhead/pages.ts:11`: `LootRow [id, chance %, samples, avg stack?]`).
Das dritte Feld heißt also, wie belastbar eine Angabe ist.

**`npcs.jsonl`** — `id, name, classification, type, zones, react, minLevel,
maxLevel, spawns, tag, family, boss`. Bei forever haben 2.511 von 5.601
Spawn-Koordinaten, gespeichert als `spawns: { "<uiMapId>": [[x,y], …] }` in
Kartenprozent — direkt auf der In-Game-Karte plotbar.

Dazu `zones.json`, `objects.jsonl`, `quests.jsonl`, `spells.jsonl`.

## 4. Was bereits behoben ist

Alle diese Bugs haben echte Läufe gekostet:

- **`.gitignore` enthielt `data/`** — alle Crawl-Ergebnisse wurden verworfen,
  obwohl der Crawl lief. Der teuerste Fehler überhaupt.
- **Token wurde während des Crawls gemintet** → jetzt als eigener Schritt
  *vor* dem Crawl (`scripts/mint-token.mjs`, Exit 1 wenn es fehlschlägt).
- **Sitemap-URL hart auf `/forever/` codiert** → jetzt sektionsaware via
  `sectionPrefix()`, mit Fallback auf die Basis-Sitemap.
- **Doppelstrich `//items`** → 404 auf jeder Item-Seite.
- **Push-Race** zwischen vier parallelen Jobs → Rebase-and-Retry (5 Versuche).
- **Retail-Falsy-Bug**: `a && '' || b` in einer GitHub-Expression ergibt immer `b`
  → Prefix jetzt über einen Schritt, der `$GITHUB_ENV` schreibt.
- **Listing ohne Zeitgrenze** → Deadline + `LISTING_MODE=sitemap` für retail
  (180.449 Ids in einem Request statt 181 Fenstern à 1.000).
- **Artefakte enthielten nur Metadaten** → jetzt mit den eigentlichen Daten.
- **Keine Live-Beobachtbarkeit** → `scripts/status.mjs` liest Annotations, weil
  GitHub den Log eines laufenden Schritts nur per WebSocket ausliefert.

## 5. Was offen ist

### 5.1 `no WAF token (mint failed)` — immer noch Hauptfehler, 2.218×

Der Mint-Schritt vor dem Crawl läuft bei allen vier Sektionen durch, aber die
On-Demand-Mints *während* des Crawls schlagen weiter fehl:

| Sektion | items | npcs |
|---|---|---|
| retail | 492 | 124 |
| forever | 605 | 128 |
| classic | 595 | 12 |
| mop-classic | 526 | 132 |

Der vorausgemintete Token wird also nicht wiederverwendet, wie er sollte. **Das ist der
teuerste offene Punkt.** HTTP 403 kommt noch dazu: 854× über alle Sektionen.

### 5.2 classic hat null NPC-Daten

`npcs ok: 0` — alle 203 Versuche scheiterten an HTTP 403, 4.920 wurden nie
erreicht. `npcsWithSpawns: 0`. Einzige Sektion ohne Spawn-Daten.

### 5.3 Sitemap-Pagination fehlt

Die Sitemap wird nur mit `?page=1` abgefragt und liefert genau 50.000 URLs —
das ist ein Seitenlimit, keine Gesamtzahl:

| Sektion | Wowhead gesamt | daraus | fehlen |
|---|---|---|---|
| retail | 180.449 | 50.000 | **130.449** |
| mop-classic | 73.199 | 62.860 | 10.339 |

(Manifest-Warnung bei retail: *„180449 item(s) remain unseen by the listing."*)

### 5.4 Wowhead ignoriert bestimmte Filter

`class:0` und `slot:0` werden von Wowhead verworfen, weshalb Chunks
übersprungen werden: 150 Warnungen bei mop-classic, 70 bei classic.

### 5.5 Zeit reicht überall nicht

`notReached`: retail 41.791 · mop-classic 52.338 · forever 15.815 ·
classic 13.906 — zusammen **123.850 Items**, die nie versucht wurden.

### 5.6 Harmlos, aber sichtbar

`Node.js 20 is deprecated`-Warnung bei `actions/cache/restore@v4` und
`actions/cache/save@v4`. Läuft auf 24, aber es steht in jedem Lauf.

### 5.7 nicht verifiziert

- Ob die Daten *inhaltlich* korrekt sind (Qualitäts-Splitting, Heirloom-Filter
  `quality:7`, fehlende Source-Tables bei Items 39/44/46).
- `wrangler whoami` → **not authenticated**. Der Cloudflare-Worker-Relay ist
  nicht deploybar. Wahrscheinlich nicht nötig, aber offen.
- Warum der Tageslauf (Cron 03:29 UTC) als Run 18 erst um **11:07 UTC**
  started. GitHub-Schedules sind oft verspätet — prüfen, ob das regelmäßig so ist.

## 6. Addon-Nutzung — der entscheidende Punkt

**WoW-Addons können keine HTTP-Requests stellen.** Lua läuft in einer Sandbox:
keine Sockets, kein `require("socket")`, kein Fetch. Ein Addon kann zur Laufzeit
gar nicht zu Wowhead sprechen; es liest nur Lua-Dateien, die beim Login geladen
werden.

Damit fällt das „Auffallen" von selbst weg:

```
GitHub-Runner (1 IP, täglich)  →  wowhead-db  →  Build: JSONL → Lua  →  Addon  →  Spieler
```

Wowhead sieht genau einen Clients: den GitHub-Runner. Die Addon-Nutzer tauchen
bei Wowhead nie auf. Der einzige Kontakt ist der tägliche Scraping-Lauf, und der
ist bereits höflich (12 Parallelworker, Pausen, Retries, Token-Cache).

**Das einzige echte Problem ist die Größe.** 85 MB JSON passt nicht in ein
Addon. Etablierter Weg dafür sind `LoadOnDemand`-Companion-AddOns — so gehen
`LibCodex` und `OneWoW`: jedes Datenmodul ist ein eigenes AddOn mit
`## LoadOnDemand: 1`, das erst geladen wird, wenn etwas danach fragt.

## 7. Reihenfolge für die nächsten Schritte

1. **Build-Skript**: JSONL → kompakte Lua-Tabellen, aufgeteilt nach Sektion und
   Datentyp in `LoadOnDemand`-Module. Ziel: ein im Spiel testbarer Datensatz,
   *bevor* die restlichen Crawl-Bugs gejagt werden.
2. **Token-Verwendung reparieren** (5.1) — 2.218 verlorene Seiten.
3. **Sitemap-Pagination** (5.3) — retail von 50.000 auf 180.449.
4. **classic-NPCs** nachziehen (5.2).
5. **Addon-Grundgerüst** darauf aufsetzen.

## 8. Wie man selbst prüft

```bash
# Status aller vier Sektionen (läuft auch während eines Laufs)
node scripts/status.mjs

# Artefakte eines Laufs ansehen / laden
gh api repos/familiekairies-cmd/wowhead-db/actions/runs/<run>/artifacts
gh run download <run> -n scrape-forever -D /tmp/art

# Manifest einer Sektion aus dem Repo lesen
gh api repos/familiekairies-cmd/wowhead-db/contents/data/forever/manifest.json \
  --jq '.content' | base64 -d

# Workflow-Gate vor jedem Push
/tmp/actionlint.exe .github/workflows/*.yml
```

**Fallen, die schon einmal gekostet haben:**
- `scripts/*.mjs` importieren aus `dist/` → nach src-Änderungen `npm run build`.
- `/tmp` ist unter Node nicht resolvable → Temp-Dateien ins Repo schreiben.
- GitHub-Actions-Expressions: kein `??`, leerer String ist falsy.
- `sed -i` bricht bei `${{ … }}` → edit-Tool verwenden.
- Der Log eines *laufenden* Schritts ist nur per WebSocket abrufbar;
  Artefakte gibt es erst am Job-Ende. **Annotations sind der einzige Live-Kanal.**