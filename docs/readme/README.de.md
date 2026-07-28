<div align="center">

<img src="../../assets/logo.svg" alt="Voynote" width="88" height="88">

# Voynote

**Ein Universum für deine Notizen.**
Jede Notiz ist eine Welt. Jeder Ordner eine Galaxie. Löschen ist ein Ort.

[![Version](https://img.shields.io/badge/version-0.3.0-7C5CFF?style=flat-square)](../../VERSIONS.md)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs)](https://nextjs.org)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres-3ECF8E?style=flat-square&logo=supabase)](https://supabase.com)
[![Languages](https://img.shields.io/badge/languages-10-22D3EE?style=flat-square)](../../packages/i18n)
[![License](https://img.shields.io/badge/license-MIT-A3E635?style=flat-square)](../../LICENSE)

[English](../../README.md) ·
[Türkçe](README.tr.md) ·
**Deutsch** ·
[Español](README.es.md) ·
[Italiano](README.it.md) ·
[日本語](README.ja.md) ·
[한국어](README.ko.md) ·
[Português](README.pt.md) ·
[Русский](README.ru.md) ·
[中文](README.zh.md)

</div>

---

## Was das ist

Voynote ist eine Notiz-App, deren Leinwand ein **simuliertes Universum** ist,
live im Browser mit sechzig Bildern pro Sekunde gerendert.

Eine Notiz ist keine Karte. Sie ist ein Körper im Raum — eine Ozeanwelt, ein
gebänderter Gasriese, ein Ringplanet, ein kahler Mond, ein Komet mit zwei
Schweifen — erzeugt aus der **eigenen ID der Notiz**. Keine zwei Notizen sehen
gleich aus, und dieselbe Notiz sieht auf jedem Gerät für immer gleich aus.

Ein Ordner ist keine Liste. Er ist eine **Galaxie**: eine Spirale mit
Staubbändern quer über den Armen, eine glatte Elliptische, ein aufgelöster
Kugelsternhaufen oder ein Emissionsnebel — mit einem Schwarzen Loch, einer
Sonne, einem Pulsar oder einem Doppelstern im Zentrum.

Und Löschen ist kein Menüpunkt. Es ist **Gargantua**, ein ray-marched Schwarzes
Loch jenseits der letzten Galaxie.

> **Warum?** Weil Hineinzoomen sich lohnen muss. Ein Feld identischer Punkte ist
> ein Diagramm, und ein Diagramm ist fertig, sobald man es verstanden hat. Ein
> Feld aus **Objekten** belohnt das Näherkommen.

---

## Die Idee

| Konzept | War | Ist |
|---|---|---|
| Notiz | Neuron | Welt, Stern, Komet, Meteor oder Asteroid |
| Ordner | Cluster | Eine Galaxie mit gewählter Form und Kern |
| Verbindung | Synapse | Eine Lichtlinie zwischen zwei Körpern |
| Papierkorb | Menüpunkt | Gargantua, ein supermassives Schwarzes Loch |
| Vernachlässigung | Nichts | Der Körper kühlt ab und wird zum Roten Riesen |

**Nichts davon ist Dekoration.** Eine heute bearbeitete Notiz brennt weiß; eine
seit einem Jahr ungeöffnete ist aufgebläht und rot.

---

## Visuelles System

Alles wird **zur Laufzeit aus einem Seed erzeugt**. Es gibt kein einziges
Bild-Asset in der Render-Pipeline — eine Design-Entscheidung, keine
Lizenz-Bequemlichkeit: ein Bitmap-Planet ist *ein* Planet, und die Leinwand
zoomt über einen vierhundertfachen Bereich.

### Wie eine rotierende Kugel in Canvas2D entsteht

**1. Breitengrad, einmal.** In einer equirektangularen Textur ist der
Breitengrad linear in *y*, auf einer Kugel aber `sin(Breitengrad)` — die Pole
stauchen. Dieser Warp ändert sich nie und wird in die gecachte Textur gebacken.

**2. Längengrad, pro Frame.** Der horizontale Warp *muss* sich bewegen, denn
seine Bewegung ist die Rotation. Die Scheibe wird in 40 vertikale Streifen
zerlegt, deren Zielbreiten `sin(Längengrad)` folgen.

Darüber: ein **zum Licht versetzter Terminator** (eine zentrierte Abdunklung
liest sich als schmutzige Linse), ein **atmosphärischer Rand**, der über die
Silhouette hinausläuft, **harte Terminatoren ohne Glanzlicht** bei luftlosen
Körpern, und eine **Wolkendecke**, die anders rotiert als der Boden darunter.

### Die elf Körper

`terran`, `gasGiant`, `ringed`, `iceGiant`, `lava`, `desert`, `barren`, `star`,
`comet`, `meteor`, `asteroid` — zugewiesen über einen **gewichteten** Hash der
ID. Ein echtes System besteht meist aus gewöhnlichem Gestein und Gas.

Zusätzlich bekommt jede Instanz ihre **eigene** Palette: die gesamte Farbrampe
wird im Farbton rotiert, in der Sättigung gedehnt und in der Helligkeit
verschoben. Zwei Gasriesen sind nie dasselbe Beige.

### Die vier Galaxien

**Arme werden aus Licht akkumuliert, nicht als Linien gestrichen.** Ein Strich
hat eine harte Kante; echte Arme sind diffuse Emission ohne jede Grenze. Ein Arm
ist jetzt die Summe hunderter weicher Radialgradienten-Tupfer entlang einer
*logarithmischen* Spirale.

- **Spirale** — exponentielle Scheibe, Tupfer-Arme, aufgelöste blaue Sterne,
  rosa HII-Knoten und **Staubbänder** mit `destination-out`, die wirklich
  subtrahieren. Dunkle Filamente quer über den Armen machen ein Foto von
  Andromeda unverwechselbar.
- **Elliptisch** — keine Arme, kein Staub, keine jungen Sterne.
- **Haufen** — aufgelöste Sterne mit echtem Zwischenraum (`random()³`).
- **Nebel** — Filamente, Wasserstoff-Rosa und Sauerstoff-Türkis, dunkle Globulen.

### Gargantua

Ein WebGL2-ray-marched Schwarzes Loch mit vierzig Geodäten-Schritten pro Pixel.
Der Aufbau folgt dem Film, der der Physik folgt: die **hinten gelinste
Scheibe** (ohne diesen Bogen hat man einen Ring gezeichnet), der **Schatten**,
der **Photonenring**, die **Scheibe davor**.

### Lebendiger Hintergrund

**Drei** Parallaxenebenen statt zwei — zwei ergeben Tiefe, die dritte macht aus
zwei Ebenen ein Volumen. Sternhelligkeit kubisch verteilt, ferne Galaxien auf
der hintersten Ebene, und **Sternschnuppen**, die *zustandslos* sind.

---

## Animation

Alles bewegt sich, und nichts schnell genug, um als Bewegung aufzufallen.

| Element | Rate | Warum |
|---|---|---|
| Körperrotation | `0.012 × spin` | Riesen drehen schnell, Gestein langsam |
| Wolkendecke | `1.14 ×` Oberfläche | Wetter dreht nicht mit dem Boden |
| Galaxienrotation | `0.012–0.025 rad/s` | Richtung aus der ID |
| Szintillation | Zwei schwebende Sinus | Ein Sinus ist ein sichtbarer Puls |

### Entstehungsanimationen

**2,2 Sekunden**, und die beiden laufen bewusst gegenläufig. **Eine Welt
kondensiert nach innen**: eine protoplanetare Scheibe spiralt herein, zündet,
wirft eine Schockwelle. **Eine Galaxie wickelt sich nach außen ab**: der Halo
kollabiert, der Kern zündet, zwei Arme fegen nach außen — *hinter ihrer eigenen
Rotation zurückbleibend*, und dieser Verzug gibt der Spirale ihre Händigkeit.

---

## Performance

| Bildschirmradius | Zeichnung | Kosten |
|---|---|---|
| `< 9 px` | Punktstern | 2 Blits |
| `9–26 px` | Gecachtes vorbeleuchtetes Sprite | 1 Blit |
| `> 26 px` | Lebende Kugel, Wolken, Ringe, Monde | ~40 Blits |

- **Die Render-Schleife ruht.** Ohne Änderung und ohne Animation wird kein Frame
  geplant und die CPU-Last geht auf null.
- **Erzeugung ist budgetiert:** höchstens 3 Texturen pro Frame.
- **Halos weichen bei weiter Zoomstufe den Galaxien.**
- **Text wird im Bildschirmraum gezeichnet** — `shadowBlur` wird von Canvas2D
  nicht transformiert.

Gemessen am 109-Notizen-Board, Tab sichtbar: **Median 16,7 ms, p99 17,6 ms,
null Frames über 33 ms**.

> ⚠️ Chrome führt `requestAnimationFrame` in Hintergrund-Tabs gar nicht aus.
> Immer `document.visibilityState === 'visible'` prüfen.

---

## Architektur

Ein Turborepo-Monorepo. Web und Mobile teilen sich *Verhalten*, nicht bloß
Ähnlichkeit.

```
@voynote/core     ── plattformunabhängig: kein DOM, kein React Native, kein Node
   ├──> @voynote/canvas ── Viewport, Quadtree, Layout, LOD-Renderer,
   │                       prozedurale Körper, WebGL-Gargantua
   │        ├──> apps/web     Next.js 16
   │        └──> apps/mobile  Expo, Skia über derselben Engine
   └──> @voynote/i18n   10 Sprachen
```

`Viewport`, `SpatialIndex` und `ForceLayout` enthalten **überhaupt keinen
Zeichencode**. Der Zustand lebt in React und *nur* dort.

---

## Loslegen

```bash
git clone https://github.com/GhostFelina/Voynote.git
cd Voynote
npm install
npm run dev          # → http://localhost:3000/de/demo
```

Node ≥ 20.11, npm ≥ 10. Das Demo-Board läuft vollständig lokal.

---

## Bekannte Probleme

- **Bloom verbirgt Gargantua.** Bei `bloom > 0` wird das Loch gar nicht
  gezeichnet; bei `bloom = 0` perfekt. Standard ist `0`.
- **`apps/mobile` typecheck** schlägt fehl, weil die Abhängigkeiten fehlen.

---

## Lizenz

[MIT](../../LICENSE) © 2026 GhostFelina
