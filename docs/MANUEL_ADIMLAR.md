# Manuel Adımlar

Bu belge, **senin elinle yapman gereken** işleri sırayla anlatır. Kodun tamamı
hazır; buradakiler hesap açma, anahtar alma ve SQL çalıştırma gibi benim
yapamayacağım adımlar.

Her adımın başında ne kadar süreceği ve neyi açtığı yazıyor. Sırayla gitmen
gerekmiyor ama 1 → 2 → 3 sırası en az sürtünmeli olanı.

> **Şu an ne çalışıyor?** Hiçbirini yapmadan `npm run dev` çalışır: açılış
> sayfası, 10 dil, hukuk merkezi ve `/demo` oyun alanı tamamen çevrimdışı
> çalışır. Aşağıdakiler hesap girişi ve eşitlemeyi açar.

---

## Özet tablo

| # | Adım | Süre | Neyi açar |
| --- | --- | --- | --- |
| 1 | Supabase projesi | ~10 dk | Veritabanı, kimlik doğrulama, dosya depolama |
| 2 | SQL migration'ları | ~5 dk | Şema, RLS, galaksiler, hatırlatmalar |
| 3 | `.env.local` | ~2 dk | Uygulamanın Supabase'e bağlanması |
| 4 | Vercel | ~5 dk | Canlı yayın |
| 5 | Google girişi | ~10 dk | "Google ile devam et" |
| 6 | Apple girişi | ~20 dk | "Apple ile devam et" (Apple Developer üyeliği gerekir) |
| 7 | GitHub girişi | ~5 dk | "GitHub ile devam et" |
| 8 | Bildirimler | ~10 dk | Hatırlatma bildirimleri |

---

## 1 · Supabase projesi

**Süre:** ~10 dakika · **Gerekli:** evet

1. [supabase.com/dashboard](https://supabase.com/dashboard) → **New project**
2. Ayarlar:
   - **Name:** `voynote`
   - **Database password:** güçlü bir parola üret ve **parola yöneticine
     kaydet**. Bu parola bir daha gösterilmez ve sıfırlamak veritabanını
     yeniden başlatmayı gerektirir.
   - **Region:** `Frankfurt (eu-central-1)`

   > **Bölge neden önemli?** Gizlilik politikamız verinin AB bölgesinde
   > tutulduğunu söylüyor. Başka bir bölge seçersen
   > `legal/en/privacy.md` ve `legal/tr/privacy.md` içindeki tabloyu da
   > güncellemen gerekir — yoksa yayımladığın metin yanlış olur.

3. Proje hazır olunca **Project Settings → API** sayfasından üç değeri kopyala:

   | Alan | Nereye gidecek |
   | --- | --- |
   | **Project URL** | `NEXT_PUBLIC_SUPABASE_URL` |
   | **anon / public** | `NEXT_PUBLIC_SUPABASE_ANON_KEY` |
   | **service_role** | `SUPABASE_SERVICE_ROLE_KEY` |

> ⚠️ **service_role anahtarı RLS'i tamamen atlar.** Asla `NEXT_PUBLIC_` ön eki
> verme, asla bir client bileşenine import etme, asla tarayıcı konsoluna
> yapıştırma. Sızarsa **hemen** yenile — o anahtarı elinde tutan herkes tüm
> kullanıcıların verisini okuyabilir ve silebilir.

---

## 2 · SQL migration'larını çalıştır

**Süre:** ~5 dakika · **Gerekli:** evet

Dört dosya var ve **sırayla** çalıştırılmalı. Her biri bir öncekinin
oluşturduğu tablolara ve fonksiyonlara dayanıyor.

### Yol A — Supabase SQL Editor (önerilen, CLI kurmadan)

Dashboard → **SQL Editor** → **New query**. Her dosyanın içeriğini yapıştır ve
**Run** de. Sıra:

| Sıra | Dosya | Ne yapar |
| --- | --- | --- |
| 1 | `supabase/migrations/0001_init.sql` | Profiller, çalışma alanları, panolar, notlar, bağlantılar, ekler + **her tabloda RLS** |
| 2 | `supabase/migrations/0002_storage.sql` | `attachments` ve `avatars` kovaları + erişim politikaları |
| 3 | `supabase/migrations/0003_reminders_and_retention.sql` | Bildirim kuyruğu, veri dışa aktarma, hesap silme, saklama görevleri |
| 4 | `supabase/migrations/0004_galaxies.sql` | Galaksi tablosu, not üyeliği, bütünlük tetikleyicisi |

Her çalıştırmadan sonra **"Success. No rows returned"** görmelisin. Kırmızı bir
hata çıkarsa **durdur** ve bir sonrakine geçme — hata mesajını bana ilet.

### Yol B — Supabase CLI

```bash
# Zaten kurulu (v2.101.0). Sadece bağla ve gönder:
supabase login
supabase link --project-ref <proje-ref>   # URL'deki xxxx.supabase.co kısmı
supabase db push
```

### Doğrulama

SQL Editor'de çalıştır:

```sql
-- Sekiz tablo dönmeli ve hepsinde rowsecurity = true olmalı.
select tablename, rowsecurity
  from pg_tables
 where schemaname = 'public'
 order by tablename;
```

Beklenen: `attachments`, `boards`, `edges`, `galaxies`, `notes`,
`notification_queue`, `profiles`, `push_tokens`, `workspace_members`,
`workspaces` — **hepsinde `rowsecurity = t`**.

Bir tanede bile `f` görürsen o tablo internete açık demektir. Durdur ve bana
söyle.

### pg_cron notu

`0003` dosyası, planın destekliyorsa `pg_cron` ile iki zamanlanmış görev kurar.
Desteklemiyorsa sessizce atlar ve şu uyarıyı basar:

```
NOTICE:  pg_cron unavailable — schedule enqueue_due_reminders() and run_retention() externally.
```

Bu uyarıyı görürsen sorun değil; 8. adımdaki Vercel Cron alternatifini kullan.

---

## 3 · `.env.local` dosyası

**Süre:** ~2 dakika · **Gerekli:** evet

```bash
cd ~/Desktop/Voynote
cp .env.example .env.local
```

Sonra `.env.local` dosyasını aç ve 1. adımdaki üç değeri yapıştır:

```bash
NEXT_PUBLIC_SUPABASE_URL=https://xxxxxxxxxxxx.supabase.co
NEXT_PUBLIC_SUPABASE_ANON_KEY=eyJhbGciOi...
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOi...
```

Dev sunucusunu yeniden başlat (`Ctrl+C`, sonra `npm run dev`). Ortam
değişkenleri sadece başlangıçta okunur.

> `.env.local` `.gitignore` içinde — GitHub'a **gitmez**. Bu yüzden tek kopyası
> senin diskinde. `npm run backup` bu dosyayı da yedeğe dâhil eder; zaten
> varlık sebeplerinden biri budur.

---

## 4 · Vercel

**Süre:** ~5 dakika · **Gerekli:** canlı yayın için

1. [vercel.com/new](https://vercel.com/new) → **Import Git Repository** →
   `GhostFelina/Voynote`
2. **Framework Preset:** Next.js (otomatik algılanır)
3. **Root Directory:** `apps/web` ← **bunu elle seçmen gerekiyor**

   > Monorepo olduğu için Vercel kökü varsayılan alır ve build başarısız olur.
   > `apps/web` seçtiğinde Vercel workspace'i otomatik anlar.

4. **Environment Variables** — üç değeri de ekle. Her biri için
   **Production**, **Preview** ve **Development** kutularının üçünü de işaretle:

   | Ad | Değer |
   | --- | --- |
   | `NEXT_PUBLIC_SUPABASE_URL` | 1. adımdaki Project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | 1. adımdaki anon key |
   | `SUPABASE_SERVICE_ROLE_KEY` | 1. adımdaki service_role key |
   | `NEXT_PUBLIC_SITE_URL` | Alan adın, örn. `https://voynote.vercel.app` |

5. **Deploy**

Bundan sonra `main` dalına yapılan her push otomatik yayına gider. Diğer
dallara push preview URL'i üretir.

### Alan adı

**Project Settings → Domains** → alan adını ekle. Vercel gerekli DNS
kayıtlarını gösterir. Ekledikten sonra `NEXT_PUBLIC_SITE_URL` değerini yeni
alan adıyla güncelle — canonical URL'ler ve hreflang etiketleri bu değeri
kullanıyor.

---

## 5 · Google ile giriş

**Süre:** ~10 dakika · **Gerekli:** hayır

1. [console.cloud.google.com](https://console.cloud.google.com) → yeni proje
2. **APIs & Services → OAuth consent screen**
   - User type: **External**
   - App name: `Voynote`
   - Support email: `kopukfad@gmail.com`
   - Authorized domains: `supabase.co` ve varsa kendi alan adın
3. **Credentials → Create Credentials → OAuth client ID**
   - Type: **Web application**
   - **Authorized redirect URIs:**
     ```
     https://<proje-ref>.supabase.co/auth/v1/callback
     ```
4. Client ID ve Client Secret'ı kopyala
5. Supabase → **Authentication → Providers → Google** → aç, ikisini yapıştır,
   kaydet

---

## 6 · Apple ile giriş

**Süre:** ~20 dakika · **Gerekli:** hayır ama **iOS için zorunlu**

> Apple App Store kuralı: başka bir üçüncü taraf girişi (Google gibi)
> sunuyorsan **Sign in with Apple da sunmak zorundasın.** Bunu atlarsan
> uygulaman reddedilir.

**Gereken:** Apple Developer Program üyeliği (yıllık 99 USD).

1. [developer.apple.com](https://developer.apple.com/account) →
   **Certificates, Identifiers & Profiles**
2. **Identifiers** → yeni **App ID**
   - Bundle ID: `com.ghostfelina.voynote`
   - Capabilities: **Sign in with Apple** işaretle
3. **Identifiers** → yeni **Services ID**
   - Identifier: `com.ghostfelina.voynote.web`
   - **Sign in with Apple** → **Configure**:
     - Domains: `<proje-ref>.supabase.co`
     - Return URLs: `https://<proje-ref>.supabase.co/auth/v1/callback`
4. **Keys** → yeni key → **Sign in with Apple** → App ID'ni seç
   - `.p8` dosyasını indir → **bu dosya bir kez indirilebilir**, kaybedersen
     yeni key üretmen gerekir
   - Key ID'yi ve Team ID'yi (sağ üst köşede) not al
5. Supabase → **Authentication → Providers → Apple**:
   - Services ID → `com.ghostfelina.voynote.web`
   - Team ID
   - Key ID
   - `.p8` dosyasının **tüm içeriği** (ilk `BEGIN PRIVATE KEY` satırı dâhil)

---

## 7 · GitHub ile giriş

**Süre:** ~5 dakika · **Gerekli:** hayır

1. [github.com/settings/developers](https://github.com/settings/developers) →
   **New OAuth App**
   - Application name: `Voynote`
   - Homepage URL: alan adın
   - **Authorization callback URL:**
     ```
     https://<proje-ref>.supabase.co/auth/v1/callback
     ```
2. **Generate a new client secret** → hemen kopyala, bir daha gösterilmez
3. Supabase → **Authentication → Providers → GitHub** → aç, ikisini yapıştır

---

## 8 · Bildirimler ve zamanlanmış görevler

**Süre:** ~10 dakika · **Gerekli:** hatırlatmalar için

### Expo token

1. [expo.dev](https://expo.dev) → **Account Settings → Access tokens** →
   **Create token**
2. `.env.local` ve Vercel'e ekle: `EXPO_ACCESS_TOKEN=...`

### Cron

`pg_cron` planında varsa 2. adımda zaten kuruldu, bir şey yapmana gerek yok.

Yoksa Vercel Cron kullan. Önce bir gizli anahtar üret:

```bash
openssl rand -base64 32
```

Bunu `CRON_SECRET` olarak hem `.env.local` hem Vercel'e ekle, sonra
`apps/web/vercel.json` dosyasını oluştur:

```json
{
  "crons": [
    { "path": "/api/cron/reminders", "schedule": "*/5 * * * *" },
    { "path": "/api/cron/retention", "schedule": "17 3 * * *" }
  ]
}
```

> Vercel Hobby planı **günde en fazla 2 cron** ve **günlük çalışma** izni
> verir. Beş dakikada bir çalıştırmak için Pro gerekir. Hobby'de kalacaksan
> hatırlatmaları günde bir kez toplu göndermek ya da `pg_cron`'a geçmek daha
> mantıklı.

---

## Sık karşılaşılanlar

**"Invalid API key"** — `.env.local` düzenledikten sonra dev sunucusunu yeniden
başlatmayı unutmuşsundur. Ortam değişkenleri sadece başlangıçta okunuyor.

**"relation does not exist"** — migration'lar sırayla çalışmadı. 2. adımdaki
doğrulama sorgusunu çalıştır, eksik tabloyu bul.

**Vercel build hatası: "Module not found: @voynote/core"** — Root Directory
`apps/web` olarak ayarlanmamış. 4. adımın 3. maddesi.

**Google girişi `redirect_uri_mismatch` diyor** — Google Cloud'daki redirect
URI ile Supabase callback URL'i birebir aynı olmalı; sondaki `/` bile fark
eder.

**RLS yüzünden hiçbir veri gelmiyor** — Beklenen davranış. Giriş yapmamış bir
kullanıcı sadece paylaşılmış panoları görebilir. Kendi verini görmek için önce
hesap açman gerekiyor.

---

## Bittiğinde

```bash
npm run verify   # i18n + tip denetimi + lint + build
npm run backup   # Masaüstüne zaman damgalı yedek
```

Bir sorun çıkarsa hata çıktısını olduğu gibi bana ilet — tahmin etmeye
çalışma, çıktı genelde tam olarak neyin eksik olduğunu söylüyor.
