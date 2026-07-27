# Voynote — devam notu

**Son güncelleme:** 2026-07-28
**Sürüm:** v0.2.0 (tag atıldı, GitHub'a push edildi)
**Dal:** `main` — origin ile senkron
**Canlı:** https://voynote.vercel.app (Vercel projesi `voynote`)
**Çalıştırma:** `npm run dev` → http://localhost:3000/tr/demo

Bu dosya, oturum yarıda kalırsa kaldığı yerden devam edebilmek içindir.
Kod içindeki yorumlar *neden* sorusunu zaten anlatıyor; burada yalnızca
**durum** ve **sıradaki iş** var.

---

## 1. Kök sorun: donma (ÇÖZÜLDÜ)

Tek satırdı — `packages/canvas/src/renderer.ts`, `drawGalaxyLabel` içinde:

```js
ctx.shadowBlur = 8 * scale;   // scale = 1 / zoom
```

Canvas2D'de `shadowBlur` **transform'a tabi değildir**, çıktı pikseli
cinsindendir. Galaksi görünümünde zoom ≈ 0.096 olduğu için bu 83 piksellik
gölge bulanıklığına dönüşüyordu ve etiketler harf harf çizildiği için kare
başına ~100 kez uygulanıyordu.

| durum | kare süresi |
|---|---|
| önce | **>5000 ms** (8 kare 45 sn'de bitmedi) |
| sonra | **16.6 ms / 60 fps** |

Zoom açıldıkça kötüleşiyordu (`MIN_ZOOM`'da 400 px → tam kilitlenme).

**Çözüm:** galaksi etiketleri artık dünya transform'u kaldırılmış hâlde,
**ekran uzayında** çiziliyor (`drawGalaxyOverlay` sonundaki blok). Harf
genişlikleri `labelLayouts` ile önbelleğe alındı (kare başına ~200
`measureText` → 0).

### Ölçüm tuzağı — dikkat

Sekme arka plandayken Chrome `requestAnimationFrame`'i **askıya alır** ve
`setTimeout`'u 1 sn'ye kelepçeler. Bu, "donma" gibi görünen sahte ölçümler
üretti. Ölçmeden önce mutlaka kontrol et:

```js
document.visibilityState  // 'visible' olmalı
```

---

## 2. Diğer performans işleri (ÇÖZÜLDÜ)

- **Tuş başına tam grafik yeniden kurulumu.** Ölçüldü: 109 notta ~7 ms/karakter.
  `engine.setData` artık fark alıyor (`canPatchInPlace` / `patchInPlace`);
  yalnızca metin değiştiyse yerinde yama yapıyor, quadtree ve galaksi ölçümüne
  hiç dokunmuyor.
- **Çift `setGalaxies`.** `neural-canvas.tsx` içinde tek effect notları ve
  galaksileri birlikte besliyordu; ikiye ayrıldı.
- **Boşta 60 fps.** Saat güdümlü (ambient) kareler 30 fps'e kelepçelendi
  (`AMBIENT_FRAME_MS`). Kullanıcı etkileşimi tam hızda kalıyor.
- **500 ms zoom polling `setInterval`** kaldırıldı; `onZoomChange` kullanılıyor.
- **`setGalaxies` O(galaksi × not)** idi, tek geçişte bucket'lamaya çevrildi.

---

## 3. Görsel/işlev değişiklikleri (ÇÖZÜLDÜ)

- **Kutular tamamen kaldırıldı.** `drawNodeBodies` yok. Not her zoom'da yıldız.
  Tıklanınca **yalnızca o notta** kart açılıyor (`drawOpenCard`), üzerine
  gelinince ekran uzayında etiket (`drawHoverLabel`).
- **Yıldızlar ekran uzayında**, keskin beyaz nokta çekirdek + dar hale
  (`drawStars`). Boyut ekran pikseli olduğu için `GlowCache` artık zoom'la
  thrash etmiyor.
- **Yaşa göre yıldız ölümü:** `stellarForAge` (`packages/core/src/palette.ts`).
  beyaz → sarı → kehribar → turuncu → kızıl, `decay` (sönme) ve `swell`
  (kızıl dev şişmesi) ile. `buildGraph` `updatedAt`'ten türetiyor.
  Demo verisinde yaşlar `ageFor()` ile şimdiye göre dağıtılıyor.
- **Galaksiler üst üste binmiyor:** `separateGalaxies` (core/galaxy.ts) —
  kesişen çiftlerin yarıçapı orantılı küçültülüyor, konum kaydırılmıyor.
- **Galaksi çekirdekleri çeşitli:** `galaxyCoreFor(id)` → `blackhole | sun |
  pulsar | binary`. Boyut hem galaksi yarıçapına oranla hem de **ekran
  pikselinde** kelepçeli, yani ne kayboluyor ne taşıyor.
- **Gargantua** — silme kovası. BlackHolock'un **gerçek shader'ı** taşındı:
  `packages/canvas/src/gargantua-gl.ts` (WebGL2 katmanı,
  `apps/web/src/components/gargantua-layer.tsx`). Ayarlar kullanıcının kendi
  kayıtlı `settings.json`'ından alındı:
  `~/Library/Application Support/@blackholock/desktop/settings.json`
  → style 0 (classic), accent crimson `[1.0, 0.34, 0.2]`, disc 2.0,
  speed 3.1, inclination 8, doppler 0.48, stars 1.05.
  Nota sürükleyip bırakınca siliniyor (`onNotesDestroyed`).
- **Sağ panel Apple Notes referanslı** yeniden yazıldı (`note-panel.tsx`):
  klasör(galaksi) → not listesi → editör, arama, başlık+önizleme+tarih satırı,
  yaş noktası, galaksi ayarları, "galaksiye taşı" seçici.
- **İki yönlü bağ:** canvas'ta yıldıza gelince listede satır vurgulanıp
  görünüre kaydırılıyor; listeden seçince canvas'ta nişangâh
  (`drawLocator`) + kamera hareketi.
- **i18n:** 10 dilin hepsine 12 yeni anahtar eklendi, `npm run i18n:check` temiz.

---

## 4. Sonradan eklenenler (BİTTİ)

- **Gargantua sürüklenebilir.** `setGargantuaPosition` konumu sabitliyor
  (`gargantuaPlacement`), böylece `placeGargantua()` geri çekmiyor.
  `resetGargantuaPosition()` otomatiğe döndürüyor.
- **Görsel ayar paneli** (`canvas-controls.tsx`): ışıma, bağlantılar,
  parlaklık, disk hızı, eğim, doppler, yıldız yoğunluğu, mercek etkisi, renk.
  10 dile çevrildi.
- **Galaksi sürüklenebilir** (üyeleriyle birlikte taşınıyor, `isPinned`).
- **Vercel'e deploy edildi.** `.vercelignore` şart — ilk deneme yerel
  `node_modules` (471MB) + `.next` (308MB) yüklediği için 100MB sınırına
  takılmıştı.

---

## 5. Son tur (BİTTİ)

- **Not özelleştirme:** editörde renk + parlaklık. Şekil *bilerek yok* —
  kutular kalktığı için hiçbir şey yapmazdı. Renk kartın aksanını ve nottan
  çıkan bağlantıları boyar; **yıldızın rengini değil**, çünkü o yaştan geliyor
  ve elle değiştirilebilseydi çürüme sinyali anlamsızlaşırdı. `styleNote`
  bilerek `updatedAt`'i güncellemiyor.
- **Işıma galaksi başına:** `Galaxy.glow`, `setGalaxies` içinde üye düğümlere
  `glowScale` olarak yazılıyor (kare başına map lookup yok).
- **Uzak zoom etiket yığılması:** galaksinin ekran genişliği adı taşıyamıyorsa
  etiket çizilmiyor.

---

## 6. v0.2.0 turu (BİTTİ)

- **Eğimde kara deliğin üstü kesiliyordu.** Shader sönümü dikeyde 1.3x eziliyor
  ve daha diskin içinde başlıyordu (`0.42*infl`). İzotropik yapıldı, sönüm
  diskin dışına (`0.74*infl`) alındı.
- **Kara delik çevresindeki karanlık halka.** `uHasScreen=0` iken shader
  bölgeyi %62 opak "porthole" yapıyordu; kendi gökyüzümüz olduğu için bu sadece
  yıldızları karartıyordu. Artık alfa yalnızca gölge + disk.
- **Yıldız alanı bağımsız arka plan.** `drawStarfield` — %4 ve %11 paralaks iki
  kat, ekran uzayında döşeli. Gargantua'nın kendi alanı varsayılan 0.
- **Bağlantı rengi** (beyaz dahil) + **galaksiler arası ışın** şiddeti/kapatma.
- **Nesne tabanlı özelleştirme menüsü:** Gargantua / Galaksiler / Yıldızlar /
  Bağlantılar sekmeleri. Galaksi seçilip merkez cismi de seçilebiliyor.
- **Galaksi de kara deliğe sürüklenip silinebiliyor.**
- **Kenar kaydırma:** sürüklerken kenara dayanınca kamera kayıyor — bu olmadan
  çöp kutusu ulaşılamaz bir hedefti.
- **Sağ tık menüsü** (yıldız / galaksi / boşluk için ayrı eylemler).
- **"Yutulanlar"** listesi: silinenler + geri getir + kalıcı sil.
- **SQL 0005:** `galaxies.is_pinned`, `core`, `glow`.

---

## 7. SIRADAKİ İŞ (yapılmadı)

1. **Kare süresi son ölçümü yapılamadı** — Chrome arka plandaki sekmede
   `requestAnimationFrame`'i askıya alıyor. Pencere önde iken tekrar ölç
   (bkz. §1 sonundaki uyarı). Beklenen: ~16 ms.
2. **Gargantua ayarları kalıcı değil** — sayfa yenilenince `DEFAULT_GARGANTUA`'ya
   dönüyor. localStorage veya board ayarlarına yazılmalı.
3. **Galaksi çekirdeği seçilemiyor** — `galaxyCoreFor(id)` ile id'den türüyor,
   panelde yalnızca gösteriliyor. Seçilebilir olması için `Galaxy`'ye alan +
   migration gerekir.
4. `apps/mobile` typecheck'i bağımlılıkları kurulu olmadığı için kırık
   (önceden beri). `npm run typecheck` bu yüzden kırmızı; web/core/canvas temiz.

---

## 8. Doğrulama

```bash
npx tsc --noEmit -p packages/core/tsconfig.json     # temiz
npx tsc --noEmit -p packages/canvas/tsconfig.json   # temiz
npx tsc --noEmit -p apps/web/tsconfig.json          # temiz
npm run i18n:check                                  # temiz
```

Tarayıcıda ölçerken sekmenin görünür olduğundan emin ol (bkz. §1).
