<div align="center">

<img src="../../assets/logo.svg" alt="Voynote" width="88" height="88">

# Voynote

**Notlarınız için bir evren.**
Her not bir dünya. Her klasör bir galaksi. Silmek, uçup gittiğiniz bir yer.

[![Version](https://img.shields.io/badge/version-0.3.0-7C5CFF?style=flat-square)](../../VERSIONS.md)
[![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs)](https://nextjs.org)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres-3ECF8E?style=flat-square&logo=supabase)](https://supabase.com)
[![Languages](https://img.shields.io/badge/languages-10-22D3EE?style=flat-square)](../../packages/i18n)
[![License](https://img.shields.io/badge/license-MIT-A3E635?style=flat-square)](../../LICENSE)

[English](../../README.md) ·
**Türkçe** ·
[Deutsch](README.de.md) ·
[Español](README.es.md) ·
[Italiano](README.it.md) ·
[日本語](README.ja.md) ·
[한국어](README.ko.md) ·
[Português](README.pt.md) ·
[Русский](README.ru.md) ·
[中文](README.zh.md)

</div>

---

## Bu nedir

Voynote, tuvali tarayıcıda saniyede altmış kare canlı işlenen **simüle bir evren**
olan bir not uygulamasıdır.

Bir not kart değildir. Uzayda bir cisimdir — okyanus dünyası, bantlı gaz devi,
halkalı dev, havasız uydu, iki kuyruklu bir kuyruklu yıldız — ve **notun kendi
id'sinden** üretilir; bu yüzden iki not asla aynı görünmez, aynı not da her
cihazda sonsuza dek aynı görünür.

Bir klasör liste değildir. Bir **galaksidir**: kollarını kesen toz şeritleriyle
bir sarmal, pürüzsüz bir eliptik, çözünmüş bir küresel küme veya bir emisyon
bulutsusu — merkezinde kara delik, yıldız, atarca ya da çift yıldız.

Silmek de bir menü öğesi değildir. **Gargantua**'dır: son galaksinin ötesine
park edilmiş, ışın yürütmeli bir kara delik. Bir şeyi bir yere sürükleyerek
atarsınız ve sürüklediğiniz yer bunu ciddiye aldığını gösterir.

> **Neden?** Çünkü yakınlaşmanın bir değeri olmalı. Aynı noktalardan oluşan bir
> alan bir diyagramdır ve diyagram, anladığınız anda biter. **Nesnelerden**
> oluşan bir alan yaklaşmayı ödüllendirir.

---

## Fikir

Ürün eskiden bir notun *nöron* olduğunu söylüyordu. Bu metafor tek bir şey
kazandırıyordu — not küçüktür ve başkalarına bağlanır — ve çok şeye mal
oluyordu. Nöronun içi yoktur, yaklaşılacak bir şeyi yoktur.

| Kavram | Eskiden | Şimdi |
|---|---|---|
| Not | Nöron | Dünya, yıldız, kuyruklu yıldız, meteor veya asteroit |
| Klasör | Küme | Şekli ve çekirdeği seçilen bir galaksi |
| Bağlantı | Sinaps | İki cisim arasında bir ışık çizgisi |
| Çöp | Menü öğesi | Gargantua, süper kütleli bir kara delik |
| İhmal | Yok | Cisim soğur ve şişerek kızıl deve dönüşür |

**Buradaki hiçbir şey dekoratif değil.** Bu sabah düzenlediğiniz not beyaz
yanar; bir yıldır açmadığınız şişmiş ve kızarmıştır.

---

## Görsel sistem

Gördüğünüz her şey **çalışma anında bir tohumdan üretilir**. Render hattında tek
bir görsel varlık yoktur ve bu, telif kolaylığı değil bir tasarım kararıdır:

- Bir gezegenin bitmap'i *tek* bir gezegendir. 200 not, 11 resmin kopyası olurdu.
- Bitmap'in çözünürlüğü vardır. Tuval `0.02`–`8` arasında yakınlaşır — dört yüz
  kat. Yakın uçta hayatta kalacak kadar büyük bir doku, uzak uçta 200 tane
  tutulamayacak kadar büyüktür.
- Üretilen yüzey notun id'sinden gelir; *o* not *o* fırtına bandına sonsuza
  dek sahiptir.

### Canvas2D'de dönen küre

Doku örnekleyici ve shader yok, bu yüzden küre eşlemesi blit'lerden kuruldu:

**1. Enlem, bir kez.** Equirectangular dokuda enlem *y*'de doğrusaldır, kürede
`sin(enlem)` — kutuplar sıkışır. Bu warp hiç değişmediği için önbelleğe pişirilir.

**2. Boylam, her karede.** Yatay warp hareket *etmek zorundadır*, çünkü hareket
etmesi zaten dönmenin kendisidir. Disk, genişlikleri `sin(boylam)`'ı izleyen 40
dikey şeride bölünür.

Üstüne: ışığa doğru **kaydırılmış terminatör** (ortalanmış karartma kirli mercek
gibi okunur), silueti bir-iki piksel taşan **atmosferik kenar**, havasız
cisimlerde **sert terminatör ve parlama yok**, okyanus dünyalarında yüzeyden
farklı hızda dönen **bulut tabakası**.

Işık yönü **cismin kendi galaksi çekirdeğinden** gelir; bir bölgedeki her cisim
aynı hilali gösterir ve göz merkezde tek bir ışık kaynağı okur.

### On bir cisim

`terran`, `gasGiant`, `ringed`, `iceGiant`, `lava`, `desert`, `barren`, `star`,
`comet`, `meteor`, `asteroid`.

Türler notun id'sinin **ağırlıklı** hash'iyle atanır, eşit olarak değil. Gerçek
bir sistem çoğunlukla sıradan kaya ve gazdır; halkalı bir dev tam da otuz değil
üç tane olduğu için dikkat çeker. Yıldızlar en nadiridir.

Türün üstüne her örnek **kendi** paletini alır: tüm renk rampası tohumdan gelen
miktarlarla tonda döndürülür, doygunlukta gerilir, açıklıkta kaydırılır. Bant
sayısı, fırtına varlığı ve deniz seviyesi de değişir. İki gaz devi asla aynı bej
değildir.

### Dört galaksi

**Kollar çizgi olarak değil, ışıktan biriktirilir.** İlk deneme sarmal yolları
üç genişlikte `stroke`'ladı ve amatör göründü; sebebi düzeltilemezdi: **stroke'un
keskin kenarı vardır.** Gerçek kollar hiç sınırı olmayan dağınık emisyondur.
Artık bir kol, *logaritmik* bir sarmal boyunca konumu, boyu, parlaklığı ve rengi
sarsılmış yüzlerce yumuşak radyal-gradyan puf'un toplamıdır.

- **Sarmal** — üstel disk, puf alanı kollar, kübik parlaklık dağılımlı çözünmüş
  mavi yıldızlar, azınlıkta pembe HII düğümleri ve `destination-out` ile aynı
  yumuşaklıkta basılan **toz şeritleri**. Kolları kesen karanlık filamentler
  Andromeda fotoğrafını tanınır kılan şeydir.
- **Eliptik** — kol yok, toz yok, genç yıldız yok. Dik profilli yaşlı sarı
  yıldızlar.
- **Küme** — aralarında gerçek boşluk olan çözünmüş yıldızlar, merkeze doğru
  sert yığılma (`random()³`). Tanımlayıcı özellik: onları *sayabilirsiniz*.
- **Bulutsu** — üst üste binen yaylardan filamentler, hidrojen pembesi ve oksijen
  turkuazı, buluta oyulan karanlık Bok globülleri.

Çekirdekler dört türdür: `blackhole`, `sun`, `pulsar`, `binary`. Çekirdek dünya
biriminde değil **ekran pikselinde** kelepçelenir; böylece her zoom'da aynı nesne
olarak okunur.

### Gargantua

2D tuvalin üstünde kendi bağlamında yüzen, WebGL2 ile ışın yürütülen bir kara
delik. Piksel başına kırk jeodezik adım. Yapı filmin, film de fiziğin izini
sürer: gölgenin üstüne merceklenen **arkadaki disk** (bu yay olmadan bir halka
çizmiş olursunuz), gerçekten çıkaran **gölge**, gölgeye yapışan **foton halkası**,
altından geçip gölgeyi örten **öndeki disk**.

### Yaşayan arka plan

İki değil **üç** paralaks katman. İki katman derinlik verir ama göz onları ön ve
arka plan olarak çözer; üçüncüsü iki düzlemi bir hacme dönüştürür. Yıldız
parlaklığı kübik dağılır. En uzak katman **uzak galaksileri** taşır. Her katman
kendi periyodunda titreşir. **Kayan yıldızlar** birkaç saniyede bir geçer ve
*durumsuzdur*: zaman dilimlere bölünür, her dilimin meteoru dilim numarasından
türetilir.

---

## Animasyon

Her şey hareket eder ve hiçbiri hareket olarak fark edilecek kadar hızlı değildir.

| Şey | Hız | Neden |
|---|---|---|
| Cisim dönüşü | `0.012 × spin` | Türe göre farklı: devler hızlı, kayalar yavaş |
| Bulut tabakası | Yüzeyin `1.14 ×`'i | Hava, altındaki zeminle dönmez |
| Uydu yörüngeleri | `0.24 /(1+i)` | Yassılaştırılmış: açıyla görülen bir düzlem |
| Galaksi dönüşü | `0.012–0.025 rad/s` | Yön id'den gelir, komşular farklı döner |
| Yıldız sintilasyonu | Vuruşan iki sinüs | Tek sinüs görünür bir nabızdır |

### Oluşum animasyonları

Bir şey oluşturmak **2,2 saniyelik** bir sinematik oynatır ve ikisi kasten zıt
yönde akar — jest anlamı taşır, hangisinin olduğunu okumadan anlarsınız.

**Bir dünya içe çöker.** Halkalarının işgal edeceği düzlemde eğik bir
protoplaneter disk, her parçacık kendi takviminde içeri sarmallanır (düştükçe
açısal hız artar — açısal momentumun korunumu), sonra tutuşur, sonra şok dalgası
atar.

**Bir galaksi dışa açılır.** Hale çöker, çekirdek yanar, iki kol *kendi
dönüşünün gerisinde kalarak* kenara süpürülür — o gecikme sarmala elini verir.

---

## Performans

Tasarım kısıtı: bir not `0.02` zoom'da nokta, `8` zoom'da nesne olarak okunabilmeli.
Pahalı olan yalnızca ikisinin asla aynı anda olmaması sayesinde karşılanabilir.

| Ekran yarıçapı | Çizim | Maliyet |
|---|---|---|
| `< 9 px` | Nokta yıldız | 2 blit |
| `9–26 px` | Önbellekli ön-ışıklandırılmış sprite | 1 blit |
| `> 26 px` | Canlı küre, bulut, halka, uydu | ~40 blit |

- **Render döngüsü boşta durur.** Durum değiştiğinde *veya* saatle bir şey
  animasyon yaptığında kare çizilir. İkisi de yoksa kare planlanmaz, CPU sıfıra iner.
- **Üretim bütçelidir.** Kare başına en fazla 3 doku.
- **Her şey önbellekli sprite'tır.** Parlamalar, yıldızlar, galaksi diskleri,
  çekirdekler, gökyüzü döşemeleri ve kolların basıldığı yumuşak puf.
- **Uzak zoom'da haleler galaksilere yol verir.** Tek diskin içindeki yüz additive
  hale, altındaki kolları ve toz şeritlerini silen beyaz bir lekeye toplanır.
- **Metin ekran uzayında çizilir.** `shadowBlur` Canvas2D tarafından dönüştürülmez.

109 notluk demo panosunda, sekme görünürken ölçüldü: **medyan 16,7 ms, p99 17,6 ms,
33 ms üstü sıfır kare** (180 kare).

> ⚠️ **Ölçüm tuzağı.** Chrome arka plandaki sekmede `requestAnimationFrame`'i hiç
> çalıştırmaz; rAF bekleyen bir promise hiç çözülmez ve tam olarak donmuş bir
> sayfa gibi görünür. Bir sayıya güvenmeden önce
> `document.visibilityState === 'visible'` kontrol edin.

---

## Mimari

Turborepo monorepo. Bölünme, web ve mobilin birbirine *benzemesi* değil aynı
**davranışı** paylaşması için var.

```
@voynote/core     ── platformdan bağımsız: DOM yok, React Native yok, Node yok
   ├──> @voynote/canvas ── viewport, quadtree, force layout, LOD renderer,
   │                       prosedürel cisimler, WebGL Gargantua
   │        ├──> apps/web     Next.js 16, Canvas2D + WebGL2
   │        └──> apps/mobile  Expo, aynı motor üzerinde Skia
   └──> @voynote/i18n   10 dil, İngilizce kataloğa göre tiplenmiş
```

`Viewport`, `SpatialIndex`, `ForceLayout` ve `BarnesHutTree` **hiç çizim kodu
içermez**; mobil uygulamanın onları Skia arkasında yeniden kullanmasını sağlayan şey budur.

Durum React'te, *yalnızca* React'te yaşar. Motor render için kendi kopyasını tutar.
`setData` fark alır: neredeyse her düzenleme yalnızca notun *söylediğini* değiştirir.

---

## Başlangıç

```bash
git clone https://github.com/GhostFelina/Voynote.git
cd Voynote
npm install
npm run dev          # → http://localhost:3000/tr/demo
```

Node ≥ 20.11, npm ≥ 10. Demo panosu tamamen yerel çalışır — hesap yok, ağ yok,
kalıcılık yok.

---

## Bilinen sorunlar

- **Bloom kara deliği gizliyor.** `bloom > 0` iken Gargantua hiç çizilmiyor;
  `bloom = 0` iken kusursuz çiziliyor. Varsayılan `0`, slider yerinde duruyor.
- **`apps/mobile` typecheck'i** bağımlılıkları kurulu olmadığı için kırık.

---

## Lisans

[MIT](../../LICENSE) © 2026 GhostFelina
