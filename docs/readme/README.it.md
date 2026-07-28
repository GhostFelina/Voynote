<div align="center">

<img src="../../assets/logo.svg" alt="Voynote" width="88" height="88">

# Voynote

**Un universo per i tuoi appunti.**
Ogni appunto è un mondo. Ogni cartella una galassia. Cancellare è un luogo.

[![Version](https://img.shields.io/badge/version-0.3.0-7C5CFF?style=flat-square)](../../VERSIONS.md)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs)](https://nextjs.org)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres-3ECF8E?style=flat-square&logo=supabase)](https://supabase.com)
[![Languages](https://img.shields.io/badge/languages-10-22D3EE?style=flat-square)](../../packages/i18n)
[![License](https://img.shields.io/badge/license-MIT-A3E635?style=flat-square)](../../LICENSE)

[English](../../README.md) ·
[Türkçe](README.tr.md) ·
[Deutsch](README.de.md) ·
[Español](README.es.md) ·
**Italiano** ·
[日本語](README.ja.md) ·
[한국어](README.ko.md) ·
[Português](README.pt.md) ·
[Русский](README.ru.md) ·
[中文](README.zh.md)

</div>

---

## Che cos'è

Voynote è un'app per appunti la cui tela è un **universo simulato**, resa dal
vivo a sessanta fotogrammi al secondo nel browser.

Un appunto non è una scheda. È un corpo nello spazio — un mondo oceanico, un
gigante gassoso a bande, un gigante con anelli, una luna senza aria, una cometa
con due code — generato dall'**id dell'appunto stesso**: non esistono due
appunti uguali, e lo stesso appunto ha sempre lo stesso aspetto su ogni
dispositivo.

Una cartella non è un elenco. È una **galassia**: una spirale con bande di
polvere che ne tagliano i bracci, un'ellittica liscia, un ammasso globulare
risolto o una nebulosa a emissione — con un buco nero, una stella, una pulsar o
una coppia binaria al centro.

E cancellare non è una voce di menu. È **Gargantua**, un buco nero ray-marched
parcheggiato oltre l'ultima galassia.

> **Perché?** Perché avvicinarsi deve valerne la pena. Un campo di punti
> identici è un diagramma, e un diagramma finisce nel momento in cui lo hai
> capito. Un campo di **oggetti** premia l'avvicinamento.

---

## L'idea

| Concetto | Era | È |
|---|---|---|
| Appunto | Neurone | Un mondo, stella, cometa, meteora o asteroide |
| Cartella | Gruppo | Una galassia con forma e nucleo scelti |
| Collegamento | Sinapsi | Una linea di luce fra due corpi |
| Cestino | Voce di menu | Gargantua, un buco nero supermassiccio |
| Abbandono | Niente | Il corpo si raffredda e si gonfia in gigante rossa |

**Niente di tutto ciò è decorativo.** Un appunto modificato stamattina brucia
bianco; uno non aperto da un anno si è gonfiato ed è diventato rosso.

---

## Sistema visivo

Tutto è **generato da un seme a runtime**. Non c'è una sola risorsa immagine
nella pipeline: un bitmap di un pianeta è *un* pianeta, e la tela zooma su un
intervallo di quattrocento a uno.

### Come si disegna una sfera che ruota in Canvas2D

**1. Latitudine, una volta.** In una texture equirettangolare la latitudine è
lineare in *y*, ma una sfera la mostra come `sin(latitudine)`: i poli si
comprimono. Quella deformazione non cambia mai, quindi viene cotta nella texture.

**2. Longitudine, per fotogramma.** La deformazione orizzontale *deve* muoversi,
perché muoverla è la rotazione. Il disco è tagliato in 40 strisce verticali le
cui larghezze seguono `sin(longitudine)`.

Sopra: un **terminatore spostato verso la luce** (un oscuramento centrato sembra
una lente sporca), un **lembo atmosferico** che deborda dalla sagoma,
**terminatori netti senza riflesso** sui corpi senz'aria, e uno **strato di
nubi** che ruota a velocità diversa dal suolo.

### Gli undici corpi

`terran`, `gasGiant`, `ringed`, `iceGiant`, `lava`, `desert`, `barren`, `star`,
`comet`, `meteor`, `asteroid` — assegnati con un hash **pesato** dell'id.

Inoltre ogni istanza riceve la **propria** tavolozza: l'intera rampa di colore
viene ruotata in tinta, stirata in saturazione e spostata in luminosità. Due
giganti gassosi non sono mai lo stesso beige.

### Le quattro galassie

**I bracci si accumulano dalla luce, non si tracciano come linee.** Un tratto ha
un bordo netto; i bracci veri sono emissione diffusa senza alcun confine. Un
braccio è ora la somma di centinaia di soffici macchie lungo una spirale
*logaritmica*.

- **Spirale** — disco esponenziale, bracci a macchie, stelle blu risolte, nodi
  HII rosa e **bande di polvere** con `destination-out` che sottraggono davvero.
- **Ellittica** — niente bracci, niente polvere, niente stelle giovani.
- **Ammasso** — stelle risolte con spazio vero fra loro (`random()³`).
- **Nebulosa** — filamenti, rosa dell'idrogeno e turchese dell'ossigeno.

### Gargantua

Un buco nero ray-marched in WebGL2, quaranta passi geodetici per pixel. La
costruzione segue il film, che segue la fisica: il **disco dietro** lensato
sopra l'ombra (senza quell'arco hai disegnato un anello), l'**ombra**,
l'**anello di fotoni**, il **disco davanti**.

### Lo sfondo vivo

**Tre** piani di parallasse invece di due. La luminosità stellare segue una
distribuzione cubica, il piano più lontano porta **galassie lontane**, e le
**stelle cadenti** sono *senza stato*.

---

## Animazione

Tutto si muove, e nulla abbastanza in fretta da farsi notare.

| Elemento | Ritmo | Perché |
|---|---|---|
| Rotazione del corpo | `0.012 × spin` | I giganti girano veloci, le rocce lente |
| Strato di nubi | `1.14 ×` superficie | Il tempo non gira col suolo |
| Rotazione galattica | `0.012–0.025 rad/s` | La direzione viene dall'id |
| Scintillazione | Due seni battenti | Un seno è una pulsazione visibile |

### Animazioni di formazione

**2,2 secondi**, e le due scorrono in direzioni opposte di proposito. **Un mondo
si condensa verso l'interno**: un disco protoplanetario spiraleggia dentro, si
accende, lancia un'onda d'urto. **Una galassia si srotola verso l'esterno**:
l'alone collassa, il nucleo si accende, due bracci spazzano verso il bordo
*restando indietro rispetto alla propria rotazione*.

---

## Prestazioni

| Raggio a schermo | Disegno | Costo |
|---|---|---|
| `< 9 px` | Stella puntiforme | 2 blit |
| `9–26 px` | Sprite cachato preilluminato | 1 blit |
| `> 26 px` | Sfera viva, nubi, anelli, lune | ~40 blit |

- **Il loop di render riposa.** Senza cambiamenti e senza animazione non viene
  pianificato alcun fotogramma e la CPU scende a zero.
- **La generazione ha un budget:** al massimo 3 texture per fotogramma.
- **Gli aloni cedono alle galassie** allo zoom lontano.
- **Il testo si disegna nello spazio schermo** — Canvas2D non trasforma
  `shadowBlur`.

Misurato sulla board demo da 109 appunti, scheda visibile: **mediana 16,7 ms,
p99 17,6 ms, zero fotogrammi oltre 33 ms**.

> ⚠️ Chrome non esegue affatto `requestAnimationFrame` nelle schede in
> background. Controlla sempre `document.visibilityState === 'visible'`.

---

## Architettura

Un monorepo Turborepo. Web e mobile condividono il *comportamento*, non solo la
somiglianza.

```
@voynote/core     ── agnostico rispetto alla piattaforma: niente DOM, niente Node
   ├──> @voynote/canvas ── viewport, quadtree, layout, renderer LOD,
   │                       corpi procedurali, Gargantua in WebGL
   │        ├──> apps/web     Next.js 16
   │        └──> apps/mobile  Expo, Skia sullo stesso motore
   └──> @voynote/i18n   10 lingue
```

`Viewport`, `SpatialIndex` e `ForceLayout` non contengono **alcun codice di
disegno**. Lo stato vive in React e *solo* lì.

---

## Per iniziare

```bash
git clone https://github.com/GhostFelina/Voynote.git
cd Voynote
npm install
npm run dev          # → http://localhost:3000/it/demo
```

Node ≥ 20.11, npm ≥ 10. La board demo gira interamente in locale.

---

## Problemi noti

- **Il bloom nasconde Gargantua.** Con `bloom > 0` il buco non viene disegnato
  affatto; con `bloom = 0` è perfetto. Il valore predefinito è `0`.
- **Il typecheck di `apps/mobile`** fallisce perché le dipendenze non sono
  installate.

---

## Licenza

[MIT](../../LICENSE) © 2026 GhostFelina
