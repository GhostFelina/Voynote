# Voynote — devam notu

**Son güncelleme:** 2026-07-28
**Sürüm:** v0.3.0 + kaydedilmemiş büyük tur (nöron → gök cismi)
**Dal:** `main` — origin'in 1 commit ilerisinde, bu turun tamamı henüz commit edilmedi
**Canlı:** https://voynote.vercel.app (Vercel projesi `voynote`)
**Çalıştırma:** `npm run dev` → http://localhost:3000/tr/demo

> **v0.4 tasarım/uygulama turu başladı (2026-07-28):** Chrome denetiminden
> sonra seçilen görsel yön "Cosmic Atlas" oldu. İlk dilimde bağlantı ve
> galaksiler arası ışın katmanları kapatıldı; açık tema koyu astronomik tuval
> kullanacak şekilde ayrıştırıldı; demo pano durumu localStorage'da kalıcı
> hâle getirildi; Kara Delik bekleme süresi 7 güne indirildi; not ve galaksi
> pinleme eylemleri editör ve sağ tık menülerine bağlandı. Ayrıntı ve doğrulama
> sonuçları `AI_WORKLOG.md` dosyasının son kaydında.

Bu dosya, oturum yarıda kalırsa kaldığı yerden devam edebilmek içindir.
Kod içindeki yorumlar _neden_ sorusunu zaten anlatıyor; burada yalnızca
**durum** ve **sıradaki iş** var.

---

## 1. Bu turun konusu: nöron sistemi bırakıldı

Ürünün metaforu değişti. Bir not artık **nöron** değil, uzayda bir **gök
cismi**; bir klasör **galaksi**. Bu bir isim değişikliği değil — render
modelinin tamamı buna göre yeniden yazıldı.

### Yeni dosyalar

| Dosya                                           | İş                                                    |
| ----------------------------------------------- | ----------------------------------------------------- |
| `packages/core/src/bodies.ts`                   | 11 gök cismi taksonomisi, ağırlıklı atama, tohum      |
| `packages/canvas/src/bodies.ts`                 | Prosedürel yüzey üretimi + küre eşleme + halka/kuyruk |
| `packages/canvas/src/preview.ts`                | Seçiciler için canlı önizleme (aynı kodu çalıştırır)  |
| `apps/web/src/components/body-picker.tsx`       | "Yeni not" → gövde seçimi                             |
| `apps/web/src/components/galaxy-creator.tsx`    | "Yeni galaksi" → şekil + çekirdek + renk              |
| `apps/web/src/components/celestial-preview.tsx` | `BodyOrb` / `GalaxyOrb`                               |
| `apps/web/src/components/split.tsx`             | Sürüklenebilir bölme (%0–%100)                        |
| `apps/web/src/components/dialog.tsx`            | İki seçicinin paylaştığı modal kabuk                  |
| `apps/web/src/components/home-sections.tsx`     | Ana sayfanın canlı parçaları                          |

### Kritik teknik karar: her şey üretilir, hiçbir şey yüklenmez

İstenen "21st vb. telifsiz gezegen görselleri" **kullanılmadı** ve bu bilinçli:
21st.dev bir React bileşen defteri, gezegenler ise `<canvas>` içinde çiziliyor —
DOM bileşeni oraya giremez. Ayrıca bitmap bir gezegen tek bir gezegendir, 200
notta 11 resmin kopyası olur ve zoom 0.02–8 aralığında ya bulanıklaşır ya
belleği patlatır. Bunun yerine her yüzey **notun kendi id'sinden** üretiliyor:
telif sorunu sıfır, her zoom'da keskin, ve iki not asla aynı dünya değil.

### Canvas2D'de dönen küre nasıl yapıldı

Shader yok, doku örnekleyici yok. İki parçaya bölündü:

1. **Enlem, bir kez.** Equirectangular dokuda enlem _y_'de doğrusaldır, kürede
   `sin(enlem)`. Bu warp her karede aynı olduğu için önbelleğe pişiriliyor
   (`warpLatitude`, satır satır blit).
2. **Boylam, her karede.** Disk `SLICES` (40) dikey şeride bölünüyor, şerit
   genişlikleri `sin(boylam)` ile, kaynak sütun dönüş fazıyla kaydırılıyor.

Sonuç gerçek bir küre: detaylar kenara yaklaşırken sıkışıyor, arkaya dönüyor,
bir tur sonra öbür taraftan geliyor.

---

## 2. LOD — üç kademe

| Zoom (ekran yarıçapı) | Ne çizilir                         | Maliyet  |
| --------------------- | ---------------------------------- | -------- |
| < 9 px                | Nokta yıldız (`drawStars`)         | 2 blit   |
| 9–26 px               | Önbellekli ön-ışıklandırılmış disk | 1 blit   |
| > 26 px               | Canlı küre + bulut + halka + uydu  | ~40 blit |

Sınırlarda **çapraz geçiş** var (`BODY_FADE_START`), sert kesme yok — yoksa
zoom sırasında ekrandaki yüz cisim aynı karede başka bir çizime dönüşüyor ve
bu geçiş değil, arıza gibi okunuyor.

**Üretim bütçesi:** kare başına en fazla `BUILD_BUDGET` (3) doku üretiliyor.
Bir pan'la 40 yeni cisim görüşe girdiğinde hepsini aynı karede üretmek 40
kare düşürürdü.

---

## 3. Kullanıcı geri bildirimleriyle düzeltilenler

- **"Hepsi aynı görünüyor."** `varyPalette` eklendi: her cismin paleti kendi
  tohumundan gelen bir HSL kaymasıyla (ton ±%13, doygunluk ×0.66–1.34,
  açıklık ×0.83–1.17) döndürülüyor. Ayrıca bant sayısı, fırtına varlığı,
  deniz seviyesi de tohumdan. Artık iki gaz devi aynı bej değil.
- **Galaksi çekirdekleri.** Demo galaksileri `GALAXY_CORES` üzerinde
  döngüsel atanıyor (hash değil) — 9 galakside dört tür de görünüyor.
- **"Galaksiler gerçek görünmüyor."** `galaxySprite` tamamen yeniden yazıldı.
  Artık dört şekil dört ayrı çizim: `paintSpiral` (üstel disk + logaritmik
  sarmal kollar + **toz şeritleri** `destination-out` ile + HII düğümleri +
  küçük sıcak şişkinlik), `paintElliptical`, `paintCluster`, `paintNebula`.
  Toz şeritleri kilit ayrıntı — Andromeda'yı tanınır kılan şey o.

---

## 4. Gargantua (kullanıcı: "bozuk, kayboluyor, sabit değil")

Üç ayrı hata vardı, üçü de farklı:

1. **Kayboluyordu — çözüldü.** `placeGargantua` her `setGalaxies` çağrısında
   konumu yeniden türetiyordu; galaksiler her not hareketinde yeniden
   ölçüldüğü için delik sürükleniyordu. `gargantuaAnchor` eklendi: konum bir
   kez türetilip sabitleniyor, yarıçap panoyla büyümeye devam ediyor.
2. **Uzaklaşınca yok oluyordu — çözüldü.** Ekran yarıçapına 15 px taban
   kondu (`gargantua-layer.tsx`). Konum tam kalıyor, yalnızca çizim boyutu
   tabanlanıyor — galaktik çekirdeklerin izlediği kuralın aynısı.
3. **Bloom açıkken hiç çizilmiyor — AÇIK HATA, geçici olarak kapatıldı.**

### ⚠️ Açık hata: bloom zinciri kara deliği yutuyor

`bloom > 0` iken Gargantua **hiç** çizilmiyor. `bloom = 0` yapınca kusursuz
çiziliyor — teşhis tam olarak bu deneyle konuldu.

Denenen ve **çözmeyen** (ama ikisi de gerçek hataydı, düzeltildi ve kaldı):

- Varsayılan framebuffer offscreen yolunda hiç temizlenmiyordu. Composite bir
  _blend_, replace değil. Düzeltildi + `BloomPipeline.retarget()` eklendi.
- Post zinciri VAO bağlı olmadan çiziyordu. Zincir artık VAO içinde.

Şu an `DEFAULT_GARGANTUA.bloom = 0`. Slider hâlâ erişilebilir.
`appearance.ts` PREFIX'i **v1 → v2** yükseltildi, yoksa kayıtlı 0.15 yeni
varsayılanı ezerdi ve mevcut oturumlarda delik sonsuza dek görünmezdi.

**Sıradaki adım:** `finish()` içinde her paştan sonra `gl.getError()` ve
`checkFramebufferStatus()` okuyup hangi paşın boş ürettiğini bulmak.

---

## 5. Ölçüm tuzağı — bu turda tekrar düşüldü

Sekme arka plandayken Chrome `requestAnimationFrame`'i **hiç çalıştırmaz**.
`rAF` bekleyen bir promise hiç çözülmez ve bu, "sayfa donuyor" gibi görünen
45 saniyelik sahte bir timeout üretir. Bu turda tam olarak bu oldu ve bir
süre gerçek bir donma sanıldı.

**Ölçmeden önce mutlaka:**

```js
document.visibilityState; // 'visible' olmalı
```

Sekme görünürken ölçülen gerçek değerler: **medyan 16.7 ms, p99 17.6 ms,
33 ms üstü sıfır kare** (180 kare). Yani 60 fps temiz.
Kullanıcının bildirdiği takılma **tarayıcıda tekrarlanamadı**.

---

## 6. Diğer bitenler

- **%100 uzaktan açılış.** `engine.fitToUniverse()` — galaksiler _ve_
  Gargantua'yı çerçeveler, `fitToGalaxies`'ten daha dışa çıkar. Hem demo hem
  hero bununla açılıyor.
- **Sürüklenebilir bölme.** %0'dan %100'e. Uçlarda kapanma (`SNAP_PX`),
  klavye desteği (ok/Home/End), çift tıkla sıfırlama, localStorage'da kalıcı.
  %100'de tuval `hidden` — sıfır genişlikte bir tuval hâlâ render eder.
- **Doğum animasyonları.** 900 ms → 2200 ms. Gezegen: içe çöken
  protoplaneter disk → tutuşma → şok dalgası. Galaksi: çöken hale → çekirdek
  tutuşması → dışa açılan kollar. İki yön kasten zıt.
- **Yaşayan evren.** 3 paralaks katman (2'den), uzak galaksi lekeleri,
  katman başına sintilasyon, **durumsuz kayan yıldızlar** (zaman dilimden
  türer, havuz yok).
- **Ana sayfa sıfırdan.** `apps/web/src/app/[locale]/page.tsx` tamamen
  yeniden yazıldı — pencere kromu maketi, rozet şeridi ve kart ızgarası
  gitti. Yerine ekran başına tek iddia, tam taşan canlı hero, gerçek dönen
  gövde vitrini. Apple ürün sayfalarının işleyen kısmı tipografi değil, her
  bölümün tek bir şey söyleyip durması.
- **i18n.** 27 yeni anahtar × 10 dil, artı nöron sözlüğünün tamamı
  değiştirildi (`heroTitle` dahil). `node scripts/i18n-check.mjs` temiz.

---

## 7. SIRADAKİ İŞ

### 2026-07-28 aktif durum

- Cosmic Atlas yönü uygulanıyor. Bağlantı/ışın katmanları kapalı; açık temada
  astronomik tuval karanlık ve okunaklı kalıyor.
- Demo durumu localStorage'da kalıcı. Not ve galaksi pinleri, konumlar, stiller,
  silme ve geri yükleme yenileme sonrası korunuyor.
- Yeni not akışı artık **galaksi → gökcismi → başlık/zengin düzenleyici**.
- Karadelik 7 günlük yumuşak silme modeli galaksi + üye notları birlikte
  taşıyor ve aynı üyelikle geri yüklüyor; Chrome'da uçtan uca doğrulandı.
- Hatırlatıcı artık gerçek tarih/saat ve durum modeli kullanıyor. Nötron yıldızı
  çarpışması, galaksi çarpışması ve süpernova seçenekleri var; zamanı gelen olay
  Chrome'da uçtan uca doğrulandı.
- Sıradaki ürün dilimi: aynı kozmik olay bileşenini landing anlatısında
  etkileşimli vitrine dönüştürmek ve ardından auth/Supabase temelini bağlamak.
- Landing kozmik vitrini tamamlandı ve Light/OLED Chrome kontrolünden geçti.
  Sıradaki ürün dilimi auth/Supabase temelini mevcut yapılandırmaya zarar
  vermeden bağlamak; eksik dış servis sırları için örnek ortam ve SQL teslimi
  hazırlanacak.
- Açık tema denetiminde landing'in astronomik anlatısını bozduğu doğrulandı.
  Light, System ve ayrı Dark seçenekleri kaldırıldı; ürün artık yalnızca OLED
  siyah tema kullanıyor. Eski tema çerezleri ilk boyamada otomatik OLED'e
  geçiriliyor. Landing ve demo Chrome'da tekrar doğrulandı.
- Landing motion/cinematic pass tamamlandı: sürekli kamera drift/zoom, neural
  flicker ve bağlantı çizgileri kapatıldı. Galaxy View, Infinite Canvas,
  Deleting Is a Place ve kozmik olaylar gerçekçi, sabit WebP sahneler veya sabit
  gerçek ürün tuvaliyle değiştirildi; Chrome görsel kontrolünden geçti.
- Hero Cosmic Atlas v2 tamamlandı: eski canlı pano arka planı kaldırıldı; üç
  gerçekçi galaksi + fiziksel Karadelik içeren 118 KB WebP sahne ve mobil odak
  kadrajı eklendi. Hatırlatıcı vitrininin sembol ikonları kaldırılıp büyük
  sinematik önizleme ve görsel olay kartları getirildi.
- Hero ürün anlatısı güçlendirildi: “kainat temalı not alma uygulaması” ifadesi
  doğrudan görünür; gerçek Voynote gökcismi render'ını kullanan sakin animasyon
  bir notun dünyaya, ardından galaksiye dönüşmesini anlatıyor. Reduced-motion
  kullanıcıları için hareket yerine sabit açıklama gösteriliyor.
- Hero sonrasına etkileşimli not oluşturma vitrini eklendi: zengin not yazma →
  gerçek hareketli dünya seçme → spiral galaksiye yerleştirme adımları hem
  otomatik ilerliyor hem kullanıcı tarafından seçilebiliyor.
- Not oluşturma vitrininin sentetik gezegen/galaksi render'ları kaldırıldı;
  ImageGen üretimi teleskop-estetiği spiral galaksi + atmosferik dünya sahnesi
  kullanılıyor. Mobil düzen kompakt üç adım ve tek görsel odağa geçirildi.
- Eski nöron SVG logosu kaldırıldı. Not kıvrımı, dünya ve spiral yörüngeyi tek
  amblemde birleştiren şeffaf Voynote v2 marka işareti header/footer'a bağlandı;
  mobil header taşması giderildi.

1. **Bloom hatası** (bkz. §4). Tek gerçek açık hata.
2. **Galaksiler uzak zoom'da not parlamalarının altında kalıyor.** Sarmal
   yapı yakından güzel, ama galaksi görünümünde 100+ notun toplam additive
   halesi diski bastırıyor. Ya `glowStrength` uzakta azaltılmalı ya galaksi
   alfası `far` ile artırılmalı.
3. **Not düzenleyicide gövde değiştirme.** Seçici yalnızca _oluştururken_
   var; mevcut bir notun gövdesini değiştirmek için `note-panel.tsx`
   içindeki `NoteEditor`'a bir satır gerekiyor. Model ve render hazır
   (`style.body` yamalanabilir, `patchInPlace` işliyor).
4. **Commit yok.** Bu turun tamamı çalışma ağacında. `npm run verify`
   çalıştırılıp commit edilmeli.
5. `apps/mobile` typecheck'i bağımlılıkları kurulu olmadığı için kırık
   (önceden beri). `npm run typecheck` bu yüzden kırmızı; web/core/canvas temiz.

---

## 8. Doğrulama

```bash
npx tsc --noEmit -p packages/core/tsconfig.json     # temiz
npx tsc --noEmit -p packages/canvas/tsconfig.json   # temiz
npx tsc --noEmit -p apps/web/tsconfig.json          # temiz
node scripts/i18n-check.mjs                         # temiz (10/10, 498 anahtar)
node scripts/check-secrets.mjs                      # temiz (117 dosya)
```

Tarayıcıda ölçerken sekmenin görünür olduğundan emin ol (bkz. §5).

### GitHub'da public yapmak

Güvenli. `.env.local` hiç commit edilmemiş ve iki ayrı `.gitignore` kuralıyla
kapalı, geçmişte de yok; içinde yalnızca kısa ömürlü `VERCEL_OIDC_TOKEN` var.
Kodda gömülü Supabase anahtarı / `service_role` / JWT yok. Lisans MIT.
`package.json`'daki `"private": true` yalnızca npm publish'i engeller,
GitHub'ı etkilemez.
