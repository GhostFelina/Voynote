---
title: Çerez Politikası
version: 1.0.0
effective: 2026-07-27
lastUpdated: 2026-07-27
locale: tr
authoritative: false
translationOf: en/cookies.md
---

# Çerez Politikası

**Yürürlük: 27 Temmuz 2026 · Sürüm 1.0.0**

Voynote üç çerez kullanır. İkisi hizmetin hiç çalışabilmesi için zorunludur,
biri dilinizi hatırlar. Bunun dışında hiçbir şey siz açmadan çalışmaz.

Çerez duvarı yoktur; çünkü zorunlu iki çerez hakkında pazarlık edilecek bir şey
yoktur. KVKK ve Kurul'un çerez uygulamalarına ilişkin rehberi ile AB ePrivacy
Direktifi m.5(3) uyarınca **zorunlu çerezler açık rıza gerektirmez**.

---

## Kullandıklarımız

| Ad | Amaç | Tür | Ömür | Rıza gerekir mi |
| --- | --- | --- | --- | --- |
| `sb-<proje>-auth-token` | Oturumunuzu açık tutar. Supabase Auth tarafından `HttpOnly` ve `Secure` olarak ayarlanır | Zorunlu | 1 saat, etkin oldukça yenilenir | Hayır |
| `sb-<proje>-auth-token-code-verifier` | Giriş sırasındaki PKCE doğrulayıcısı. Hemen sonrasında silinir | Zorunlu | Birkaç dakika | Hayır |
| `voynote_locale` | On dilden hangisini seçtiğinizi hatırlar | Tercih | 1 yıl | Hayır — yalnızca sizin seçtiğiniz dil kodunu tutar |

Liste bundan ibarettir. Analitik, reklam veya parmak izi çerezi kullanmıyoruz;
kendi çerezini bırakan üçüncü taraf betiği gömmüyoruz.

---

## İsteğe bağlı, varsayılan olarak kapalı

| Özellik | Ne saklar | Nerede | Varsayılan |
| --- | --- | --- | --- |
| Anonim kullanım istatistikleri | Hangi özelliğin kaç kez kullanıldığı. Not içeriği asla, sizi takip eden bir kimlik asla | Kendi sunucularımız | **Kapalı** |
| Çevrimdışı önbellek | Panolarınız ve notlarınız — bağlantı olmadan da çalışsın diye | Cihazınızdaki `IndexedDB`; hiçbir yere gönderilmez | Açık, Ayarlar'dan temizlenebilir |

Kullanım istatistikleri açık rızaya tabidir ve **Ayarlar → Gizlilik**
bölümünden istediğiniz an kapatılabilir. Kapattığınız anda toplama durur.

---

## Yerel depolama ile çerez farkı

Çevrimdışı önbellek çerez değil `IndexedDB` kullanır. Bize iletilmez; metroda
bir panoyu açabilmeniz içindir. Tarayıcınızdan site verilerini temizlemek veya
**Ayarlar → Verileriniz** bölümünü kullanmak onu kaldırır.

---

## Çerezleri yönetmek

Tarayıcı ayarlarınızdan çerezleri engelleyebilir veya silebilirsiniz. Kimlik
doğrulama çerezlerini engellerseniz oturumunuz açık kalamaz — uygulama çalışır
ama sizi hatırlamaz.

- [Chrome](https://support.google.com/chrome/answer/95647)
- [Safari](https://support.apple.com/tr-tr/guide/safari/sfri11471/mac)
- [Firefox](https://support.mozilla.org/tr/kb/gelismis-izlenme-korumasi-masaustu)
- [Edge](https://support.microsoft.com/microsoft-edge)

---

## Do Not Track ve Global Privacy Control

**Global Privacy Control** (`Sec-GPC: 1`) sinyalini isteğe bağlı analitik için
geçerli bir vazgeçme beyanı olarak kabul ediyoruz. Analitik zaten varsayılan
olarak kapalı olduğu için pratikte bir şey değişmez — ama sinyal yok sayılmak
yerine gerçekten dikkate alınır.

---

## Değişiklikler

Yeni bir çerez eklersek önce bu sayfa değişir ve sürüm numarası güncellenir.
Geçmiş sürümler açık depoda tutulur.

**Sorularınız için:** kopukfad@gmail.com
