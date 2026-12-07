# Lexis App — V1

YDS / YDT için Windows masaüstü kelime ve sınav çalışma uygulaması (Electron).

## Lisans (Supabase)

Varsayılan mod `supabase` (`config.json -> activation`). Anahtarlar Supabase `licenses` tablosundadır; her anahtar ilk aktive edildiği cihaza (`device_id`) bağlanır.

| Durum | Sonuç |
|---|---|
| Anahtar tabloda yok | "Geçersiz lisans anahtarı." |
| Kullanılmış, başka cihaz | "Bu lisans anahtarı başka bir cihazda kullanılmış." |
| Kullanılmış, aynı cihaz | Giriş yapılır, yerel kayıt güncellenir |
| Kullanılmamış / `device_id` boş | Satır bu cihaza bağlanır, giriş yapılır |
| İlk aktivasyonda internet yok | "Aktivasyon için internet bağlantısı gerekli." |

- `device_id`, Windows MachineGuid'den türetilir ve `device.json` içinde saklanır; aynı bilgisayarda hep aynıdır.
- Bu cihazda bir kez aktive edildikten sonra uygulama internetsiz de açılır (`license.json`). Başka bilgisayara kopyalanan `license.json` kabul edilmez.
- Güvenlik: `supabase/secure-setup.sql` betiğini Supabase SQL Editor'da çalıştırın. Tabloyu anon erişimine kapatır ve aktivasyonu `activate_license` fonksiyonuna taşır; uygulama fonksiyonu otomatik algılar (`rpc: "auto"`). Betik çalıştırılmadan önce tablo, uygulamanın içindeki publishable anahtarla okunabilir durumdadır.
- Geliştirme için `mode: "mock"` hâlâ kullanılabilir (anahtarlar: `LEXIS-DEMO-2026-0001..0003`, kullanılmış örnek: `LEXIS-USED-2026-0000`).

## Klasör yapısı

```
lexisappv1/
├─ main.js                 Electron ana süreç: pencere, IPC, lisans ve ilerleme kaydı
├─ preload.js              Arayüze güvenli köprü (window.lexis)
├─ config.json             Aktivasyon modu, internet kontrol adresleri, günlük hedef (seçenekler: 10 / 20)
├─ src/
│  ├─ activation.js        İnternet kontrolü + tek kullanımlık anahtar doğrulama
│  ├─ content.js           Manifest + gün paketlerini doğrular ve arayüzün iç yapısına çevirir
│  ├─ progress.js          Kayıtlı ilerlemeyi içerik değişikliklerine uyarlar
│  └─ storage.js           %APPDATA%\Lexis App altında JSON dosyaları
├─ renderer/
│  ├─ index.html, styles.css
│  ├─ study.js             Çalışma mantığı (puanlama, zayıf kelime, tekrar testi seçimi)
│  └─ app.js               Ekranlar: aktivasyon, sınav seçimi, ana sayfa, kartlar, testler, analiz
├─ data/
│  ├─ manifest.json        İçerik dizini (schemaVersion 2): YDS üniteleri + tekrar dosyaları, YDT günleri
│  ├─ units/yds/           YDS 10 kelimelik atomik üniteler: yds_unit_001.json ... (25 + 25 + 10 soru)
│  ├─ reviews/yds/         Küratörlü haftalık/aylık kontrol testleri (2 x 25 soru)
│  └─ days/ydt/            YDT Gün 1-2 (gün paketi biçimi; YDT şimdilik bekletiliyor)
├─ activation-server/      İsteğe bağlı basit anahtar sunucusu (remote mod)
└─ scripts/                check-data.js, convert-pack.js, reset.js
```

## Yerel veri

`%APPDATA%\Lexis App\` klasöründe tutulur:
- `license.json`: aktivasyon bilgisi (sonraki açılışlarda internet gerekmez)
- `progress.json`: sınav seçimi, gün ilerlemesi, yarım kalan test, Zor Kelimelerim
- `mock-activation-registry.json`: mock modda "sunucu" tarafındaki kullanılmış anahtarlar

## Komutlar

```
npm start              Uygulamayı geliştirme modunda açar
npm run check-data     JSON veri dosyalarını doğrular
npm run dist           dist\ klasörüne taşınabilir .exe + lexis-update.json üretir
npm run server         Remote mod için anahtar sunucusunu başlatır (port 4600)
npm run reset:license  Sadece lisansı siler
npm run reset:all      Lisans + ilerleme + mock anahtar kayıtlarını siler
```

## Otomatik güncelleme (GitHub Releases)

Taşınabilir .exe açılışta `yigithanozsadic-weim/lexis-app` deposunun son yayınını kontrol eder (`config.json -> update`). Daha yeni sürüm varsa kenar çubuğunda (veya aktivasyon ekranında) "Güncelleme Var" butonu çıkar; hata, çevrimdışılık veya güncel sürümde hiçbir şey gösterilmez. Butona basılınca .exe indirilir, boyut + SHA-256 doğrulanır, uygulama kapanır, `src/update-helper.ps1` dosyayı değiştirip yeni sürümü açar. Yeni sürüm 2 dakika içinde açıldığını onaylamazsa önceki .exe geri yüklenir ve kullanıcıya bilgi verilir. `%APPDATA%\Lexis App` altındaki kullanıcı verilerine dokunulmaz; günlük `%APPDATA%\Lexis App\updates\update.log` dosyasındadır.

Yeni sürüm yayınlamak:

1. `package.json` içindeki `"version"` değerini artır (ör. `1.0.0` -> `1.0.1`), ya da `npm version 1.0.1 --no-git-tag-version`.
2. `npm run dist`
3. GitHub'da yeni Release oluştur: tag `v1.0.1` (sürümle aynı, başında `v`), "pre-release" ve "draft" işaretli olmasın.
4. `dist\` klasöründen şu iki dosyayı adlarını değiştirmeden yükle:
   - `LexisApp-Portable-1.0.1.exe`
   - `lexis-update.json`
5. Depo herkese açık (public) olmalı; gizli depoda uygulama yayına erişemez.

Güncelleme yalnızca paketlenmiş taşınabilir .exe'de çalışır (`npm start` ile kontrol yapılmaz). Uygulama, yazma izni olan bir klasörde (Masaüstü, Belgeler vb.) durmalıdır.

## Remote aktivasyon (isteğe bağlı)

1. `npm run server`
2. `config.json` içinde `"mode": "remote"` yap.
3. Kullanılmış anahtarlar `activation-server/keys.json` içinde işaretlenir.

Gerçek dağıtımda bu sunucu internette barındırılmalı ve `serverUrl` güncellenmelidir. Mock mod yalnızca geliştirme ve test içindir: anahtar listesi uygulamanın içinde durur.

## YDS: üniteler, 10 / 20 kelime modu, genel tekrarlar

- **Atomik ünite:** Her ünite 10 kelime + 60 soru (25 + 25 + 10). Veri tek kopyadır; günlük mod üniteleri birleştirir:
  - 10 kelime/gün: Gün N = Ünite N
  - 20 kelime/gün: Gün N = Ünite 2N-1 + 2N (20 kart; 1. test 13 + 12, 2. test 12 + 13 soru, her kelime en az bir kez; tekrar testi iki ünitenin 20 soruluk havuzundan 10 soru)
  - İlerleme tamamlanan ünite sayısıyla tutulur (`unitIndex`); mod değişince ünite atlanmaz. Hedef Ayarlar'dan değiştirilir; yarım kalan gün bitince geçerli olur.
- **Tembel yükleme:** Açılışta yalnızca `manifest.json` okunur; ünite dosyaları gerektiğinde (sıradaki gün, Zor Kelimelerim, tekrar) yüklenir. 500 ünitede de açılış hızı aynı kalır.
- **Kelime kartı:** `examples: [{ en, tr }]` dizisindeki tüm örnekler (yeni ünitelerde 3) numaralı liste olarak gösterilir; eski `example_en/example_tr` veya `exampleEn/exampleTr` alanlı kartlar tek örnekle çalışır.
- **Haftalık Genel Tekrar:** Son haftalık tekrardan bu yana 7 çalışma günü tamamlanınca açılır (içerik bittiyse daha erken). **Aylık Genel Tekrar:** 30 çalışma gününde bir, haftalıktan önceliklidir. Akış: kelimelerin genel tekrar ekranı (zor kelimeler önce, tür/zor filtresi) → Kontrol Testi 1 (25) → analiz → Kontrol Testi 2 (25) → analiz. Kontrol testinde yanlış/boş bırakılan soruların kelimeleri otomatik olarak Zor Kelimelerim'e eklenir. Tekrar atlanabilir.
- **Kontrol testi kaynağı:** `manifest.json -> reviews` içinde o tekrar için (`type` + `index`) dosya varsa o kullanılır (ör. `weekly` 1 = `yds_weekly_review_demo_u001_u004.json`). Yoksa kapsanan ünitelerin sorularından tekrar etmeyen 2 x 25 soru seçilir; Zor Kelimelerim ve o günlerde yanlış yapılan kelimeler önce ve daha sık seçilir.

## Yeni YDS ünitesi eklemek

1. Dosyayı `data/units/yds/yds_unit_XXX.json` olarak ekle. Üretici biçimi (`unitNumber`, `words[].turkish`, `examples`, `tests.test1/test2/test3`, `options: [{key,text}]`, `correctKey`, `targetWordId`) doğrudan okunur, dönüştürme gerekmez. Kelime kimlikleri `yds-uXXX-wYY` biçiminde olmalı (ünite numarası kimlikten okunur).
2. `data/manifest.json -> exams.YDS.units` listesine `{ "unit": X, "file": "units/yds/yds_unit_XXX.json", "title": "..." }` ekle ve `contentVersion` değerini artır. Küratörlü tekrar dosyası için `reviews` listesine `{ "type": "weekly" | "monthly", "index": N, "file": "reviews/yds/..." }`.
3. `npm run check-data` ile doğrula (ünite numaraları ardışık olmalı; aynı kelimenin başka ünitede tekrarı uyarı olarak gösterilir).

Adım 2-3'ü tek komutla yapmak için: `npm run add-unit -- <yds_unit_005.json> [...]` (dosyayı kopyalar, manifest'e ekler, `contentVersion`'ı artırır, doğrular; doğrulama başarısızsa her şeyi geri alır).

### Kelime sırası (sıklık planı)

`content/yds-word-plan.json`, `content/master_yds_5000.txt` listesinin kaynak PDF'lerdeki görünme sıklığına göre sıralanmış halidir (yöntem ve katmanlar dosyanın `method` alanında). Özel isimler/gürültü çıkarıldı; A1-B1 temel kelimeler kuyruğun sonuna alındı. Kaynak PDF'ler telif nedeniyle repoya konmaz; `content/kaynak-linkleri.txt` araştırma bağlantılarını tutar.

- `npm run next-units -- 2` → sıradaki 2 ünitenin kelimelerini gösterir (mevcut ünitelerdeki kelimeleri otomatik atlar).
- Ünite içeriği `content/units-src/yds_unit_XXX.js` kaynak dosyasında yazılır; `node scripts/build-unit.js content/units-src/yds_unit_XXX.js` bunu `data/units/yds/` altına derler (kimlikler, dengeli A-E cevap dağılımı ve önceki ünitelerden geri dönen kelimeler otomatik), ardından `npm run add-unit -- data/units/yds/yds_unit_XXX.json`.
- Üretim partisi: istek başına 1-2 ünite (ünite başına 10 kelime × 3 örnek cümle + 25/25/10 soru). Örnek cümleler ve sorular özgün yazılır; kaynak kitapların cümle ve soruları kopyalanmaz.
- D katmanı (kaynak sinyali zayıf kelimeler) eklenmeden önce akademik sıklığa göre partiler halinde yeniden sıralanır.

YDT gün paketleri için: `data/days/ydt/day-XX.json` + manifest `days` listesi; üretici biçimi `node scripts/convert-pack.js <dosya.json>` ile çevrilebilir.

Kelime kimlikleri (`yds-d1-w01`, `yds-u003-w01`) ve soru kimlikleri bir kez yayınlandıktan sonra değiştirilmemeli; Zor Kelimelerim, yarım kalan testler ve tekrar oturumları bu kimliklere bağlıdır. Ünite 1-2 eski `yds-d1-*` / `yds-d2-*` kimliklerini korur.
