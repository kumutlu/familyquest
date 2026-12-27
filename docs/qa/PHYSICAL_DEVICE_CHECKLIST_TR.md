# Queki — Fiziksel Cihaz Kabul Kontrol Listesi (Phase 3 Release Candidate)

Bu kontrol listesi, emülatörlerde doğrulanamayan **gerçek fiziksel cihaz, kamera, mobil ağ, işletim sistemi push bildirimi ve Ana Ekran PWA** senaryolarını doğrulamak için hazırlanmıştır. Tüm testler **izole QA ailesi ve test çocuk profilleri** ile yapılmalıdır. Gerçek aile verisi kullanılmamalıdır.

- **Sürüm / Aday Branch:** `todo-theme` (yerel Phase 3 doğrulama adayı)
- **Gerekli Cihazlar:** Ebeveyn iPhone (Safari + Ana Ekran PWA), Çocuk iPhone (Safari + Ana Ekran PWA), Android Telefon (Chrome + Ana Ekran PWA — mevcutsa)

---

## 1. Test Tablosu

| # | Test | Cihaz | Adımlar | Beklenen Sonuç | Sonuç |
| --- | --- | --- | --- | --- | :---: |
| 1 | **Yeni Ebeveyn Kayıt & E-posta Doğrulama** | Ebeveyn iPhone (Safari) | Uygulamayı aç → *Set up your family* → 5 adımı tamamla → E-posta doğrulama linkine dokun → *I've verified my email* → 1–2 çocuk ekle | Doğrudan ana ekrana geçer, aile ve çocuk tekil oluşur, tekrar onboarding'e dönmez. | [ ] Geçti [ ] Kaldı |
| 2 | **Ana Ekran PWA Kurulumu** | Ebeveyn iPhone & Android | Safari: *Paylaş → Ana Ekrana Ekle* / Chrome: *Uygulamayı yükle* → Ana ekran simgesinden aç | Tam ekran (standalone) açılır, üst/alt güvenli alan (notch/home indicator) taşma yapmaz, beyaz ekran olmaz. | [ ] Geçti [ ] Kaldı |
| 3 | **Kamera İzni & Gerçek QR Tarama** | Çocuk iPhone (Safari / PWA) | *Join Family → Scan QR code* → Kamera izni ver → Ebeveyn telefonundaki QR kodu okut (normal ve düşük ışıkta) | Arka kamera açılır, QR kodu hızlı okur, okuma sonrası kamera göstergesi (yeşil nokta) hemen kapanır. | [ ] Geçti [ ] Kaldı |
| 4 | **Kamera İzni Reddedildi Yedeği** | Çocuk iPhone / Android | Kamera iznini reddet → Gösterilen alternatif akışı kullan (davet linki yapıştırma) | Çökmez, anlaşılır açıklama ve kullanılabilir bağlantı/kod girişi sunar. | [ ] Geçti [ ] Kaldı |
| 5 | **Canlı Ebeveyn Onayı & Otomatik Giriş** | Ebeveyn iPhone + Çocuk iPhone | Çocuk *Send Join Request* dokunur (isim girmeden) → İki cihazdaki doğrulama kodunu karşılaştır → Ebeveyn *Approve* dokunur | Onaydan önce çocuk oturum almaz. İki cihazda kod eşleşir. Onay sonrası çocuk otomatik olarak kendi mevcut profiline ve cüzdanına girer. | [ ] Geçti [ ] Kaldı |
| 6 | **Oturum Kalıcılığı (Arka Plan & Kapatma)** | Çocuk iPhone PWA | Uygulamayı tamamen kapat (swipe up), 2 dakika bekle, tekrar aç | Çocuk aynı profilde oturumlu kalır, onboarding veya giriş ekranına düşmez. | [ ] Geçti [ ] Kaldı |
| 7 | **Görev Tamamlama & Push Bildirimi** | Çocuk + Ebeveyn | Çocuk görevi basılı tutarak tamamlar → Ebeveyn telefonunu kilitle/arka plana al → Push bildirimi gelmesini bekle → Bildirime dokun | Kilit ekranında/bildirim merkezinde bildirim görünür; dokununca ilgili onay ekranı açılır. | [ ] Geçti [ ] Kaldı |
| 8 | **Bildirim İzni Reddi** | Ebeveyn veya Çocuk | İşletim sistemi bildirim iznini reddet → Uygulama içi bildirim çanını aç | Uygulama hata vermez; uygulama içi bildirim merkezi canlı çalışmaya devam eder. | [ ] Geçti [ ] Kaldı |
| 9 | **Kardeşler Arası Transfer & Cüzdan** | Çocuk 1 + Ebeveyn + Çocuk 2 | Çocuk 1 *Wallet → Send* ile Çocuk 2'ye tutar gönderir → Ebeveyn onaylar | İki çocuk ekranı da sayfa yenilemeden güncellenir; toplam aile cüzdan bakiyesi kuruşu kuruşuna korunur. | [ ] Geçti [ ] Kaldı |
| 10 | **Aile Duyuru Panosu (Family Bulletin)** | Ebeveyn + Çocuk | *Family → Create announcement* ile duyuru yayınla → Çocukta gör ve *Mark as read* yap → Ebeveynde düzenle/sil | Duyuru çocukta canlı görünür, çocukta düzenleme/silme butonu çıkmaz. | [ ] Geçti [ ] Kaldı |
| 11 | **Uygulama Güncelleme (Service Worker)** | iPhone PWA + Android PWA | Eski sürüm açıkken yeni sürüm yayınla → Uygulamayı yenile veya arka plandan geri getir | Çıkış yapmadan, beyaz ekran/sonsuz yükleme olmadan tek seferde yeni sürüme geçer. | [ ] Geçti [ ] Kaldı |
| 12 | **Mobil Veri & Wi-Fi ↔ Hücresel Geçişi** | Ebeveyn + Çocuk | Görev veya transfer onaylarken Wi-Fi kapatıp hücresel veriye geç (veya 10 sn uçak modu aç/kapat) | Çift işlem/çift puan oluşmaz; bağlantı dönünce durum otomatik senkronize olur, kalıcı *Retry* ekranında takılmaz. | [ ] Geçti [ ] Kaldı |
| 13 | **Küçük Ekran, Türkçe & Koyu Mod** | En küçük iPhone (SE/mini) | Dili **Türkçe**, görünümü **Koyu Mod** yap → Büyütülmüş sistem yazı tipiyle `/`, `/tasks`, `/wallet`, `/family`, `/settings` ekranlarını gez | Yatay kaydırma olmaz, cüzdan bakiyesi/butonlar okunur ve kesilmez, kontrast nettir. | [ ] Geçti [ ] Kaldı |
| 14 | **Android Chrome Doğrulaması** | Android Telefon (varsa) | Madde 3, 5, 7, 9, 11'i Android Chrome ve yüklü PWA'da tekrarla | Tüm akışlar iPhone ile tutarlı çalışır. | [ ] Geçti [ ] Kaldı [ ] N/A |

---

## 2. Sorun Halinde Kaydedilecek Kanıtlar

Bir madde **[x] Kaldı** olarak işaretlenirse lütfen şu bilgileri kaydedin (**şifre, QR linki veya gizli token paylaşmayın!**):

1. Cihaz modeli, işletim sistemi sürümü ve tarayıcı/PWA modu (ör. *iPhone 15, iOS 18.2, Ana Ekran PWA*).
2. Tarih/saat (dakika dahil) ve kullanılan QA rolü (Ebeveyn / Çocuk).
3. Ekran görüntüsü veya 10–15 sn ekran kaydı (kişisel veriler/QR kodları kapatılmış).
4. Tekrarlama adımları ve sayfa yenilendiğinde/uygulama kapatılıp açıldığında düzelip düzelmediği.
5. Ağ türü (Wi-Fi / 4G / 5G) ve varsa görülen kullanıcı hata mesajının tam metni.
