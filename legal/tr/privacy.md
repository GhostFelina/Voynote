---
title: Gizlilik Politikası
version: 1.0.0
effective: 2026-07-27
lastUpdated: 2026-07-27
locale: tr
authoritative: false
translationOf: en/privacy.md
---

# Gizlilik Politikası

**Yürürlük: 27 Temmuz 2026 · Sürüm 1.0.0**

Bu metin Voynote'un neyi, neden topladığını; ne kadar sakladığını ve bu konuda
ne yapabileceğinizi anlatır. Okunmak için yazıldı, atlatılmak için değil.

> **Çeviri notu.** Bu belge İngilizce aslın çevirisidir. Bir uyuşmazlık hâlinde
> İngilizce metin esas alınır. KVKK kapsamındaki zorunlu aydınlatma için ayrıca
> [KVKK Aydınlatma Metni](/legal/kvkk) yayımlanmıştır; o belge Türkçe olarak
> asıldır.

Bu metinde "biz" dendiğinde [Kimiz](#1-kimiz) bölümünde belirtilen Voynote
işletmecisi kastedilmektedir.

---

## 1. Kimiz

Voynote, **GhostFelina** (tek işletmeci) tarafından işletilir. İletişim:
**kopukfad@gmail.com**.

AB/BK Genel Veri Koruma Tüzüğü (GDPR) bakımından burada anlatılan kişisel
veriler için **veri sorumlusuyuz**. 6698 sayılı Kişisel Verilerin Korunması
Kanunu (KVKK) bakımından da **veri sorumlusuyuz**.

> **Ölçek hakkında bir not.** Voynote'u tek kişi işletiyor. Hukuk departmanımız
> yok ve varmış gibi yapmıyoruz. Bunun yerine kasıtlı olarak çok küçük bir veri
> ayak izimiz var; yani hakkınızda yanlış kullanabileceğimiz çok az şey mevcut.

---

## 2. Neleri işliyoruz

### 2.1 Bize verdikleriniz

| Veri | Neden bizde | Hukuki sebep (KVKK m.5 / GDPR m.6) |
| --- | --- | --- |
| E-posta adresi | Hesabınızı açmak, girişinizi sağlamak, güvenlik bildirimleri göndermek | Sözleşmenin ifası — KVKK m.5/2-c |
| Parola (özetlenmiş) | Kimliğinizi doğrulamak. Açık hâlini hiç görmüyoruz | Sözleşmenin ifası — KVKK m.5/2-c |
| Görünen ad, profil fotoğrafı (isteğe bağlı) | Paylaşılan panolarda kim olduğunuzu göstermek | Sözleşmenin ifası |
| Notlarınız, panolarınız, bağlantılarınız | Ürünün kendisi budur; saklamak hizmetin ta kendisidir | Sözleşmenin ifası |
| Yüklediğiniz ekler | Notlarınızın içinde göstermek | Sözleşmenin ifası |
| Dil, saat dilimi, tema | Uygulamayı istediğiniz gibi göstermek | Sözleşmenin ifası |

### 2.2 Bizim ürettiklerimiz

| Veri | Neden | Hukuki sebep |
| --- | --- | --- |
| Hesap ve içerik zaman damgaları | Eşitleme, çakışma çözümü, 30 günlük geri alma penceresi | Sözleşmenin ifası |
| Cihaz bildirim jetonu (bildirimleri açarsanız) | İstediğiniz hatırlatmaları iletmek | Açık rıza — KVKK m.5/1 |
| Güvenlik kayıtları: IP adresi, tarayıcı bilgisi, giriş denemeleri | Kaba kuvvet ve kötüye kullanımı tespit etmek | Meşru menfaat — KVKK m.5/2-f |
| Anonim kullanım sayaçları (yalnızca siz açarsanız) | Hangi özelliğin tutulmaya değer olduğunu öğrenmek | Açık rıza |

### 2.3 Bilerek **toplamadıklarımız**

- Reklam takipçisi kullanmıyoruz; üçüncü taraf analiz betiği gömmüyoruz.
- Notlarınızın içeriğini okumuyor, taramıyor, profilleme yapmıyor ve model
  eğitmiyoruz.
- Kişisel veriyi veri simsarlarına satmıyor, kiralamıyor, paylaşmıyoruz. Böyle
  bir düzenleme mevcut değil.
- Özel nitelikli kişisel veriyi (KVKK m.6 / GDPR m.9) bilerek toplamıyoruz. Bir
  nota kendiniz yazarsanız, diğer bütün notlar gibi korunur; notu kilitlerseniz
  bizim için tamamen okunamaz hâle gelir.

---

## 3. Kilitlediğiniz notları biz de okuyamayız

Bu bir niyet beyanı değil, teknik bir güvencedir.

Bir notu kilitlediğinizde parolanız **kendi cihazınızda** bir anahtar türetmek
için kullanılır (PBKDF2-SHA256, 600.000 tur) ve not AES-256-GCM ile şifrelenir.
Sunucuya yalnızca şifreli metin gider. Parola ve türetilen anahtar cihazınızdan
hiç çıkmaz, bize hiç gönderilmez.

Sonuçları simetriktir ve açıkça söylenmeyi hak eder:

- Veritabanımıza erişebilen hiç kimse — biz, ileride devralacak biri, bir
  yüklenici, bir saldırgan ya da mahkeme kararı ibraz eden biri dâhil — kilitli
  bir notu okuyamaz.
- **Parolayı unutursanız not geri getirilemez.** Sıfırlayamayız. Arka kapı
  yoktur; çünkü bizim için açılan bir arka kapı herkes için açılmış olurdu.

Not başlıkları ve etiketleri şifrelenmez — arama ve ağ görünümü çalışmaya devam
etsin diye. Sırlarınızı başlığa yazmayın.

---

## 4. Bizim adımıza kim veri işliyor

Az sayıda veri işleyen kullanıyoruz. Her biri bir veri işleme sözleşmesiyle
bağlıdır ve yalnızca bizim talimatımızla hareket edebilir.

| Veri işleyen | Rolü | Nerede | Güvence |
| --- | --- | --- | --- |
| **Supabase** (Supabase Inc.) | Veritabanı, kimlik doğrulama, dosya depolama | Varsayılan olarak AB bölgesi (Frankfurt) | DPA; aktarım hâlinde AB SCC'leri |
| **Vercel** (Vercel Inc.) | Web barındırma ve CDN | Küresel uç ağı | DPA; AB SCC'leri |
| **Apple / Google** | Anlık bildirim iletimi (yalnızca açarsanız) | Küresel | Kendi şartları |

Anlık bildirimler, işe yarasın diye notun **başlığını** taşır. Bu sizin için
sorunsa ya bildirimleri açmayın ya da başlığı genel tutun.

### Yurt dışına aktarım

Vercel'in CDN'i küreseldir; istekler size en yakın uç konumdan karşılanır.
Kişisel veri AEA, BK veya Türkiye dışına çıktığında aktarım Standart Sözleşme
Hükümleri kapsamındadır. KVKK m.9 uyarınca yurt dışına aktarım **açık rızanıza**
dayanır; bu rıza kayıt sırasında ayrıca istenir ve Ayarlar'dan istediğiniz an
geri alınabilir.

---

## 5. Ne kadar saklıyoruz

| Veri | Saklama süresi |
| --- | --- |
| Notlar, panolar, bağlantılar | Siz silene kadar |
| Silinenler | Çöp kutusunda 30 gün, sonra kalıcı olarak imha |
| Hesap ve profil | Hesabı silene kadar |
| Silinen hesap | 30 gün bekleme, sonra kalıcı olarak imha |
| Güvenlik kayıtları | 90 gün |
| Bildirim jetonları | Bildirimleri kapatana veya cihaz kaydı düşene kadar |
| Yedekler | Dönen 30 gün, sonra üzerine yazılır |

30 günlük bekleme süresi, yanlışlıkla yapılan bir silmenin geri alınabilmesi
içindir. Derhâl imha istiyorsanız bize yazın, elle yapalım.

---

## 6. Haklarınız

KVKK m.11 ve GDPR m.15–22 uyarınca:

- Kişisel verinizin işlenip işlenmediğini **öğrenme** ve bir **kopyasını alma**;
- Yanlış veya eksik olanı **düzelttirme**;
- Verinizin **silinmesini** isteme;
- İşlemenin **kısıtlanmasını** isteme veya işlemeye **itiraz etme**;
- Verinizi makine tarafından okunabilir biçimde başka bir hizmete **taşıma**;
- Açık rızanızı istediğiniz an **geri alma** (önceki işlemlerin hukuka
  uygunluğunu etkilemeksizin);
- Yalnızca otomatik sistemlerle analiz edilerek aleyhinize bir sonuç doğmasına
  **itiraz etme** — böyle bir işlem yapmıyoruz;
- Kanuna aykırı işleme sebebiyle zarara uğramanız hâlinde **zararın
  giderilmesini** talep etme.

Bunların çoğu talep değil, düğmedir:

- **Her şeyi dışa aktar** — Ayarlar → Verileriniz → Her şeyi dışa aktar. Tüm
  panoları, notları, bağlantıları ve ekleri içeren, belgelenmiş, açık bir
  `.voynote` paketi üretir.
- **Hesabı sil** — Ayarlar → Verileriniz → Hesabı sil. 30 günlük imha sürecini
  başlatır.
- **Rızayı geri al** — Ayarlar → Gizlilik. Analitik ve pazarlama varsayılan
  olarak kapalıdır ve istediğiniz an yeniden kapatılabilir.

Uygulamanın kapsamadığı her şey için **kopukfad@gmail.com** adresine yazın.
KVKK m.13/2 uyarınca en geç **30 gün** içinde yanıt veriyoruz. Ücret almıyoruz.

### Şikâyet

Hatalı davrandığımızı düşünüyorsanız denetim makamına başvurabilirsiniz.
Türkiye'de bu makam **Kişisel Verileri Koruma Kurumu**'dur
([kvkk.gov.tr](https://www.kvkk.gov.tr)); KVKK m.14 uyarınca önce bize
başvurmanız, yanıtı takiben otuz gün içinde Kurul'a şikâyette bulunmanız
gerekir. AB'de ikamet ettiğiniz ülkenin denetim makamına, BK'de
[ICO](https://ico.org.uk)'ya başvurabilirsiniz.

---

## 7. Güvenlik

- Tüm trafik TLS 1.3 kullanır. HSTS preload ile etkindir.
- Parolalar kimlik sağlayıcımız tarafından bcrypt ile özetlenir; açık parolayı
  hiç almıyor, hiç saklamıyoruz.
- Her veritabanı tablosunda satır düzeyi güvenlik (RLS) zorunludur. Açıkça
  yetkilendirilmemiş bir sorgu hiçbir şey döndürmez — erişim sonradan
  süzülmez, baştan reddedilir.
- Kilitli notlar 3. bölümde anlatıldığı gibi uçtan uca şifrelidir.
- Dosya yüklemeleri boyut ve MIME türü bakımından sınırlıdır; özel bir kovada
  saklanır ve yalnızca kısa ömürlü imzalı bağlantılarla erişilir.
- Her yanıtta katı bir İçerik Güvenliği Politikası (CSP) gönderilir.

Hiçbir sistem kusursuz değildir. Bir açık bulursanız bildirim yolu için
[Güvenlik](/legal/security) sayfasına bakın. İyi niyetli araştırma sebebiyle
kimseyi hukuki takibe uğratmayız.

### İhlal bildirimi

Bir ihlalin haklarınız ve özgürlükleriniz bakımından risk doğurması muhtemelse
ilgili denetim makamına **72 saat** içinde (GDPR m.33), Kişisel Verileri Koruma
Kurulu'na **72 saat** içinde (Kurul'un 2019/271 sayılı kararı) bildirir ve
etkilenen kullanıcılara gecikmeksizin doğrudan haber veririz.

---

## 8. Çocuklar

Voynote 16 yaş altındaki çocuklara yönelik değildir ve onlardan bilerek veri
toplamayız. Bir çocuğun hesap açtığını düşünüyorsanız bize yazın, sileriz.

---

## 9. Çerezler

Asgari düzeyde çerez kullanıyoruz. Ayrıntılar [Çerez Politikası](/legal/cookies)
belgesinde. Kısası: oturumunuzu açık tutan bir oturum çerezi ve dilinizi
hatırlayan bir tercih çerezi. İsteğe bağlı hiçbir şey siz açmadan çalışmaz.

---

## 10. Bu metindeki değişiklikler

Esaslı bir değişiklik yaparsak yürürlüğe girmeden önce uygulama içinden ve
e-posta ile haber veririz; yukarıdaki sürüm numarası değişir. Geçmiş sürümler
[github.com/GhostFelina/Voynote](https://github.com/GhostFelina/Voynote/tree/main/legal)
adresindeki açık depoda tutulur; neyin ne zaman değiştiğini birebir
görebilirsiniz.

---

## 11. İletişim

**E-posta:** kopukfad@gmail.com
**Depo:** https://github.com/GhostFelina/Voynote

Bu adresi gerçek bir insan okuyor.
