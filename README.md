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
│  ├─ manifest.json        Hangi sınavın hangi gün paketleri olduğu + içerik sürümü
│  └─ days/
│     ├─ yds/day-01.json, day-02.json   YDS Gün 1-2 (her gün 10 kelime, 25 + 25 + 10 soru)
│     └─ ydt/day-01.json, day-02.json   YDT Gün 1-2 (her gün 10 kelime, 25 + 25 + 10 soru)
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

## Yeni gün eklemek

1. Paketi `data/days/<yds|ydt>/day-XX.json` olarak ekle (biçim `data/days/yds/day-01.json` ile aynı: `words`, `tests.test1` 25, `tests.test2` 25, `tests.reviewTest` en az 10). İçerik üreticisinin biçimindeki paketler (`turkish`, `exampleEn`, `tests.test3`, `options: [{key,text}]`, `targetWordId`) `node scripts/convert-pack.js <dosya.json> ...` ile otomatik çevrilir. Her sorunun `targetWordId` alanı, yanlış/boş bırakıldığında Zor Kelimelerim'e eklenen kelimeyi belirler.
2. `data/manifest.json` içinde ilgili sınavın `days` listesine `{ "day": X, "dailyTarget": 10, "file": "days/yds/day-XX.json" }` ekle ve `contentVersion` değerini artır.
3. `npm run check-data` ile doğrula. Hatalar paketi kullanılamaz yapar; uyarılar (çift boşluk, "closest in meaning", tek tip cevap dağılımı) YDS standardı içindir.

Kelime kimlikleri (`yds-d01-w01`) ve soru kimlikleri bir kez yayınlandıktan sonra değiştirilmemeli; Zor Kelimelerim ve yarım kalan testler bu kimliklere bağlıdır. Bir paket hatalıysa o gün ve sonrası yüklenmez, önceki günler çalışmaya devam eder.
