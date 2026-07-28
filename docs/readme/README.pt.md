<div align="center">

<img src="../../assets/logo.svg" alt="Voynote" width="88" height="88">

# Voynote

**Um universo para as tuas notas.**
Cada nota é um mundo. Cada pasta, uma galáxia. Apagar é um lugar.

[![Version](https://img.shields.io/badge/version-0.3.0-7C5CFF?style=flat-square)](../../VERSIONS.md)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs)](https://nextjs.org)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres-3ECF8E?style=flat-square&logo=supabase)](https://supabase.com)
[![Languages](https://img.shields.io/badge/languages-10-22D3EE?style=flat-square)](../../packages/i18n)
[![License](https://img.shields.io/badge/license-MIT-A3E635?style=flat-square)](../../LICENSE)

[English](../../README.md) ·
[Türkçe](README.tr.md) ·
[Deutsch](README.de.md) ·
[Español](README.es.md) ·
[Italiano](README.it.md) ·
[日本語](README.ja.md) ·
[한국어](README.ko.md) ·
**Português** ·
[Русский](README.ru.md) ·
[中文](README.zh.md)

</div>

---

## O que é isto

O Voynote é uma app de notas cuja tela é um **universo simulado**, desenhado ao
vivo a sessenta imagens por segundo no navegador.

Uma nota não é um cartão. É um corpo no espaço — um mundo oceânico, um gigante
gasoso com bandas, um gigante com anéis, uma lua sem ar, um cometa com duas
caudas — gerado a partir do **próprio id da nota**: não há duas notas iguais, e
a mesma nota tem sempre o mesmo aspeto em qualquer dispositivo.

Uma pasta não é uma lista. É uma **galáxia**: uma espiral com faixas de poeira a
cortar-lhe os braços, uma elíptica lisa, um enxame globular resolvido ou uma
nebulosa de emissão — com um buraco negro, uma estrela, um pulsar ou um par
binário ao centro.

E apagar não é uma opção de menu. É **Gargantua**, um buraco negro *ray-marched*
estacionado para lá da última galáxia.

> **Porquê?** Porque aproximar-se tem de valer a pena. Um campo de pontos
> idênticos é um diagrama, e um diagrama acaba assim que o percebeste. Um campo
> de **objetos** recompensa a aproximação.

---

## A ideia

| Conceito | Era | É |
|---|---|---|
| Nota | Neurónio | Um mundo, estrela, cometa, meteoro ou asteroide |
| Pasta | Grupo | Uma galáxia com forma e núcleo escolhidos |
| Ligação | Sinapse | Uma linha de luz entre dois corpos |
| Reciclagem | Opção de menu | Gargantua, um buraco negro supermassivo |
| Abandono | Nada | O corpo arrefece e incha até gigante vermelha |

**Nada disto é decorativo.** Uma nota editada esta manhã arde branca; uma que
não abres há um ano inchou e ficou vermelha.

---

## Sistema visual

Tudo é **gerado a partir de uma semente em tempo de execução**. Não há um único
recurso de imagem: um bitmap de um planeta é *um* planeta, e a tela faz zoom num
intervalo de quatrocentos para um.

### Como se desenha uma esfera a rodar em Canvas2D

**1. Latitude, uma vez.** Numa textura equirretangular a latitude é linear em
*y*, mas uma esfera mostra-a como `sin(latitude)`: os polos comprimem-se. Essa
deformação nunca muda, por isso é cozida na textura em cache.

**2. Longitude, por imagem.** A deformação horizontal *tem* de se mover, porque
movê-la é a rotação. O disco é cortado em 40 fatias verticais cujas larguras
seguem `sin(longitude)`.

Por cima: um **terminador deslocado para a luz** (um escurecimento centrado
parece uma lente suja), um **limbo atmosférico** que transborda da silhueta,
**terminadores duros sem brilho especular** nos corpos sem ar, e uma **camada de
nuvens** que roda a ritmo diferente do solo.

### Os onze corpos

`terran`, `gasGiant`, `ringed`, `iceGiant`, `lava`, `desert`, `barren`, `star`,
`comet`, `meteor`, `asteroid` — atribuídos por um hash **ponderado** do id.

Além disso, cada instância recebe a **sua própria** paleta: toda a rampa de cor é
rodada em matiz, esticada em saturação e deslocada em luminosidade. Dois
gigantes gasosos nunca são o mesmo bege.

### As quatro galáxias

**Os braços acumulam-se de luz, não são traçados como linhas.** Um traço tem
aresta dura; os braços reais são emissão difusa sem fronteira nenhuma. Um braço
é agora a soma de centenas de manchas suaves ao longo de uma espiral
*logarítmica*.

- **Espiral** — disco exponencial, braços de manchas, estrelas azuis resolvidas,
  nós HII cor-de-rosa e **faixas de poeira** com `destination-out` que subtraem
  mesmo.
- **Elíptica** — sem braços, sem poeira, sem estrelas jovens.
- **Enxame** — estrelas resolvidas com espaço real entre elas (`random()³`).
- **Nebulosa** — filamentos, rosa do hidrogénio e turquesa do oxigénio.

### Gargantua

Um buraco negro *ray-marched* em WebGL2, quarenta passos geodésicos por pixel. A
construção segue o filme, que segue a física: o **disco de trás** curvado por
cima da sombra (sem esse arco desenhaste um anel), a **sombra**, o **anel de
fotões**, o **disco da frente**.

### O fundo vivo

**Três** camadas de paralaxe em vez de duas. O brilho estelar segue uma
distribuição cúbica, a camada mais distante leva **galáxias longínquas**, e as
**estrelas cadentes** são *sem estado*.

---

## Animação

Tudo se move, e nada depressa o suficiente para dar por isso.

| Elemento | Ritmo | Porquê |
|---|---|---|
| Rotação do corpo | `0.012 × spin` | Os gigantes giram depressa, as rochas devagar |
| Camada de nuvens | `1.14 ×` superfície | O tempo não roda com o chão |
| Rotação galáctica | `0.012–0.025 rad/s` | A direção vem do id |
| Cintilação | Dois senos em batimento | Um seno é uma pulsação visível |

### Animações de formação

**2,2 segundos**, e as duas correm em sentidos opostos de propósito. **Um mundo
condensa-se para dentro**: um disco protoplanetário espirala, acende-se, lança
uma onda de choque. **Uma galáxia desenrola-se para fora**: o halo colapsa, o
núcleo acende, dois braços varrem até à orla *ficando atrás da própria rotação*.

---

## Desempenho

| Raio no ecrã | Desenho | Custo |
|---|---|---|
| `< 9 px` | Estrela pontual | 2 blits |
| `9–26 px` | Sprite em cache pré-iluminado | 1 blit |
| `> 26 px` | Esfera viva, nuvens, anéis, luas | ~40 blits |

- **O ciclo de render descansa.** Sem alterações e sem animação não é agendada
  qualquer imagem e o CPU cai a zero.
- **A geração tem orçamento:** no máximo 3 texturas por imagem.
- **Os halos cedem às galáxias** em zoom distante.
- **O texto é desenhado no espaço do ecrã** — o Canvas2D não transforma
  `shadowBlur`.

Medido no quadro demo de 109 notas, separador visível: **mediana 16,7 ms, p99
17,6 ms, zero imagens acima de 33 ms**.

> ⚠️ O Chrome não executa de todo `requestAnimationFrame` em separadores em
> segundo plano. Verifica sempre `document.visibilityState === 'visible'`.

---

## Arquitetura

Um monorepo Turborepo. Web e móvel partilham *comportamento*, não apenas
semelhança.

```
@voynote/core     ── agnóstico da plataforma: sem DOM, sem React Native, sem Node
   ├──> @voynote/canvas ── viewport, quadtree, layout, renderer LOD,
   │                       corpos procedurais, Gargantua em WebGL
   │        ├──> apps/web     Next.js 16
   │        └──> apps/mobile  Expo, Skia sobre o mesmo motor
   └──> @voynote/i18n   10 idiomas
```

`Viewport`, `SpatialIndex` e `ForceLayout` não contêm **qualquer código de
desenho**. O estado vive no React e *só* aí.

---

## Começar

```bash
git clone https://github.com/GhostFelina/Voynote.git
cd Voynote
npm install
npm run dev          # → http://localhost:3000/pt/demo
```

Node ≥ 20.11, npm ≥ 10. O quadro demo corre inteiramente em local.

---

## Problemas conhecidos

- **O bloom esconde Gargantua.** Com `bloom > 0` o buraco não é desenhado de
  todo; com `bloom = 0` fica perfeito. O valor por omissão é `0`.
- **O typecheck de `apps/mobile`** falha porque as dependências não estão
  instaladas.

---

## Licença

[MIT](../../LICENSE) © 2026 GhostFelina
