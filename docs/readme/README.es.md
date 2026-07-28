<div align="center">

<img src="../../assets/logo.svg" alt="Voynote" width="88" height="88">

# Voynote

**Un universo para tus notas.**
Cada nota es un mundo. Cada carpeta, una galaxia. Borrar es un lugar.

[![Version](https://img.shields.io/badge/version-0.3.0-7C5CFF?style=flat-square)](../../VERSIONS.md)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs)](https://nextjs.org)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres-3ECF8E?style=flat-square&logo=supabase)](https://supabase.com)
[![Languages](https://img.shields.io/badge/languages-10-22D3EE?style=flat-square)](../../packages/i18n)
[![License](https://img.shields.io/badge/license-MIT-A3E635?style=flat-square)](../../LICENSE)

[English](../../README.md) ·
[Türkçe](README.tr.md) ·
[Deutsch](README.de.md) ·
**Español** ·
[Italiano](README.it.md) ·
[日本語](README.ja.md) ·
[한국어](README.ko.md) ·
[Português](README.pt.md) ·
[Русский](README.ru.md) ·
[中文](README.zh.md)

</div>

---

## Qué es esto

Voynote es una app de notas cuyo lienzo es un **universo simulado**,
renderizado en vivo a sesenta cuadros por segundo en el navegador.

Una nota no es una tarjeta. Es un cuerpo en el espacio — un mundo oceánico, un
gigante gaseoso con bandas, un gigante anillado, una luna sin aire, un cometa
con dos colas — generado a partir del **propio id de la nota**: no hay dos notas
iguales, y la misma nota se ve igual para siempre en todos los dispositivos.

Una carpeta no es una lista. Es una **galaxia**: una espiral con bandas de polvo
cruzando sus brazos, una elíptica lisa, un cúmulo globular resuelto o una
nebulosa de emisión — con un agujero negro, una estrella, un púlsar o un par
binario en el centro.

Y borrar no es una opción de menú. Es **Gargantua**, un agujero negro
ray-marched aparcado más allá de la última galaxia.

> **¿Por qué?** Porque acercarse tiene que valer la pena. Un campo de puntos
> idénticos es un diagrama, y un diagrama termina en cuanto lo has entendido.
> Un campo de **objetos** recompensa la aproximación.

---

## La idea

| Concepto | Era | Es |
|---|---|---|
| Nota | Neurona | Un mundo, estrella, cometa, meteoro o asteroide |
| Carpeta | Grupo | Una galaxia con forma y núcleo elegidos |
| Enlace | Sinapsis | Una línea de luz entre dos cuerpos |
| Papelera | Opción de menú | Gargantua, un agujero negro supermasivo |
| Abandono | Nada | El cuerpo se enfría y se hincha hasta ser gigante roja |

**Nada de esto es decorativo.** Una nota editada esta mañana arde blanca; una
que llevas un año sin abrir se ha hinchado y enrojecido.

---

## Sistema visual

Todo se **genera a partir de una semilla en tiempo de ejecución**. No hay ni un
solo recurso de imagen: un mapa de bits de un planeta es *un* planeta, y el
lienzo hace zoom en un rango de cuatrocientos a uno.

### Cómo se dibuja una esfera que rota en Canvas2D

**1. Latitud, una vez.** En una textura equirectangular la latitud es lineal en
*y*, pero una esfera la muestra como `sin(latitud)`: los polos se comprimen. Ese
alabeo nunca cambia, así que se hornea en la textura cacheada.

**2. Longitud, por cuadro.** El alabeo horizontal *tiene* que moverse, porque
moverlo es la rotación. El disco se corta en 40 franjas verticales cuyos anchos
de destino siguen `sin(longitud)`.

Encima: un **terminador desplazado hacia la luz** (un oscurecimiento centrado
parece una lente sucia), un **limbo atmosférico** que se derrama fuera de la
silueta, **terminadores duros sin brillo especular** en cuerpos sin aire, y una
**capa de nubes** que rota a distinto ritmo que el suelo.

### Los once cuerpos

`terran`, `gasGiant`, `ringed`, `iceGiant`, `lava`, `desert`, `barren`, `star`,
`comet`, `meteor`, `asteroid` — asignados por un hash **ponderado** del id.

Además, cada instancia recibe su **propia** paleta: toda la rampa de color se
rota en tono, se estira en saturación y se desplaza en luminosidad. Dos gigantes
gaseosos nunca son el mismo beis.

### Las cuatro galaxias

**Los brazos se acumulan de luz, no se trazan como líneas.** Un trazo tiene
borde duro; los brazos reales son emisión difusa sin frontera alguna. Un brazo
es ahora la suma de cientos de manchas suaves a lo largo de una espiral
*logarítmica*.

- **Espiral** — disco exponencial, brazos de manchas, estrellas azules
  resueltas, nudos HII rosas y **bandas de polvo** con `destination-out` que
  restan de verdad.
- **Elíptica** — sin brazos, sin polvo, sin estrellas jóvenes.
- **Cúmulo** — estrellas resueltas con espacio real entre ellas (`random()³`).
- **Nebulosa** — filamentos, rosa de hidrógeno y turquesa de oxígeno.

### Gargantua

Un agujero negro ray-marched en WebGL2, cuarenta pasos geodésicos por píxel. La
construcción sigue a la película, que sigue a la física: el **disco de atrás**
curvado por encima de la sombra (sin ese arco has dibujado un anillo), la
**sombra**, el **anillo de fotones**, el **disco de delante**.

### El fondo vivo

**Tres** capas de paralaje en vez de dos. El brillo estelar sigue una
distribución cúbica, la capa más lejana lleva **galaxias distantes**, y las
**estrellas fugaces** son *sin estado*.

---

## Animación

Todo se mueve, y nada lo bastante rápido como para notarse.

| Elemento | Ritmo | Por qué |
|---|---|---|
| Rotación del cuerpo | `0.012 × spin` | Los gigantes giran rápido, las rocas despacio |
| Capa de nubes | `1.14 ×` superficie | El tiempo no gira con el suelo |
| Rotación galáctica | `0.012–0.025 rad/s` | La dirección sale del id |
| Centelleo | Dos senos batientes | Un seno es un pulso visible |

### Animaciones de formación

**2,2 segundos**, y las dos corren en sentidos opuestos a propósito. **Un mundo
se condensa hacia dentro**: un disco protoplanetario espiralea, se enciende,
lanza una onda de choque. **Una galaxia se desenrolla hacia fuera**: el halo
colapsa, el núcleo se enciende, dos brazos barren hacia el borde *quedándose
detrás de su propia rotación*.

---

## Rendimiento

| Radio en pantalla | Dibujo | Coste |
|---|---|---|
| `< 9 px` | Estrella puntual | 2 blits |
| `9–26 px` | Sprite cacheado preiluminado | 1 blit |
| `> 26 px` | Esfera viva, nubes, anillos, lunas | ~40 blits |

- **El bucle de render descansa.** Sin cambios y sin animación no se programa
  cuadro alguno y la CPU baja a cero.
- **La generación tiene presupuesto:** como mucho 3 texturas por cuadro.
- **Los halos ceden ante las galaxias** en zoom lejano.
- **El texto se dibuja en espacio de pantalla** — Canvas2D no transforma
  `shadowBlur`.

Medido en el tablero demo de 109 notas, pestaña visible: **mediana 16,7 ms, p99
17,6 ms, cero cuadros por encima de 33 ms**.

> ⚠️ Chrome no ejecuta `requestAnimationFrame` en pestañas de fondo. Comprueba
> siempre `document.visibilityState === 'visible'`.

---

## Arquitectura

Un monorepo Turborepo. Web y móvil comparten *comportamiento*, no sólo parecido.

```
@voynote/core     ── agnóstico de plataforma: sin DOM, sin React Native, sin Node
   ├──> @voynote/canvas ── viewport, quadtree, layout, renderer LOD,
   │                       cuerpos procedurales, Gargantua en WebGL
   │        ├──> apps/web     Next.js 16
   │        └──> apps/mobile  Expo, Skia sobre el mismo motor
   └──> @voynote/i18n   10 idiomas
```

`Viewport`, `SpatialIndex` y `ForceLayout` no contienen **ningún código de
dibujo**. El estado vive en React y *sólo* ahí.

---

## Empezar

```bash
git clone https://github.com/GhostFelina/Voynote.git
cd Voynote
npm install
npm run dev          # → http://localhost:3000/es/demo
```

Node ≥ 20.11, npm ≥ 10. El tablero demo funciona totalmente en local.

---

## Problemas conocidos

- **El bloom oculta a Gargantua.** Con `bloom > 0` el agujero no se dibuja en
  absoluto; con `bloom = 0` se dibuja perfecto. El valor por defecto es `0`.
- **El typecheck de `apps/mobile`** falla porque sus dependencias no están
  instaladas.

---

## Licencia

[MIT](../../LICENSE) © 2026 GhostFelina
