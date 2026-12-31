# game-perf

**Daha çok kare, aynı görüntü.** Bir oyunun ya da gerçek zamanlı bir uygulamanın neden yavaş çalıştığını ya da takıldığını bulan ve görünüşünü değiştirmeden hızlandıran bir ajan skill'i.

Bir yöntem ve dört küçük araçtan oluşur. Asıl değer yöntemdedir: boşa giden performans çalışmalarının çoğu, kimsenin ölçmediği bir şeyi düzeltmekten, yanlış koşullarda alınmış sayılardan ya da kaliteyi sessizce düşüren "optimizasyonlardan" çıkar.

[English](README.md)

## Sizi neye bağlar

1. **Oyuncunun gördüğü esastır.** Oyuncu 25 fps diyor, araç 70 ölçüyorsa araç yanlış şeyi ölçüyordur. Hiçbir şey değiştirilmeden önce şikâyet yeniden üretilir.
2. **Görüntü hız için feda edilmez.** Varsayılan olarak yalnız kayıpsız değişiklikler uygulanır ve her biri kanıtlanır: görüntü, değişmemiş derlemeyle karşılaştırılır ve o derlemenin kendi gürültüsünün içinde kalmak zorundadır. Görüntüyü değiştiren her şey (düşük çözünürlük, zayıf gölge, daha az efekt) ölçülmüş kazancı ve yan yana görüntüleriyle birlikte bir tekliftir; sessizce uygulanmaz.
3. **Her sayı nasıl alındığını söyler.** Gerçek GPU mu yazılım çizimi mi, hangi derleme, hangi sahne, soğuk mu sıcak mı, kaç koşu, makine o sırada başka ne yapıyordu.
4. **Tek değişiklik, tek anahtar, tek kanıt.** Her optimizasyon bir anahtarın arkasındadır; kapalı ve açık hâli ölçülür, görüntüsü denetlenir, tutulur ya da geri alınır.

## İçinde ne var

| Yol | Ne |
|---|---|
| `skills/game-perf/SKILL.md` | İş akışı: yeniden üret, koşulları denetle, taban ölçüm al, sınıflandır, sırala, tek tek düzelt, koru ve raporla |
| `skills/game-perf/references/` | Ölçüm ve kanıt protokolü, belirtiye göre karar ağaçları, sınıflarıyla düzeltme aileleri (kayıpsız, kayba yakın, kayıplı) ve platform başına bir sayfa |
| `skills/game-perf/scripts/env.mjs` | Bu makinede şu an alınan süreler güvenilir mi? |
| `skills/game-perf/scripts/probe.mjs` | Senaryoyu gerçek bir Chromium tarayıcıda DevTools Protocol üzerinden koşar: kare süreleri, duruşlar ve her birinin içinde ne olduğu, WebGL sayaçları, görüntüler, sahnenin tek tek parçalarının maliyeti |
| `skills/game-perf/scripts/waits.mjs` | Tarayıcı izini okur: ana iş parçacığı kare geri çağrılarının içinde hesap mı yaptı yoksa işlemciden uzak mı kaldı, tarayıcının GPU süreci sayfanın komutlarına ne kadar işlemci süresi harcadı |
| `skills/game-perf/scripts/compare.mjs` | Her kaynaktan (tarayıcı, motor CSV'si, cihaz dökümü) kare süresi istatistiği, gürültüyü kazanç saymayan A/B kararı, CI için sayı bütçeleri |
| `skills/game-perf/scripts/parity.mjs` | Görüntülerin değişmediğini, değişmemiş derlemenin gürültüsüne karşı kanıtlar |

Betikler bağımlılığı olmayan düz Node.js dosyalarıdır. Kurulacak bir şey yoktur.

## Kurulum

**Claude Code, eklenti olarak**

```
/plugin marketplace add batuhansaygin/game-perf
/plugin install game-perf@game-perf
```

**Skill okuyan her ajan** (Claude Code, Claude.ai, diğerleri): `skills/game-perf` klasörünü skill dizininize kopyalayın; örneğin kendiniz için `~/.claude/skills/game-perf`, bir proje için `.claude/skills/game-perf`.

Betikler için gerekenler: Node.js 22 ya da üstü ve Chromium tabanlı bir tarayıcı (Chrome, Edge ya da Electron'un içindeki Chromium).

## Kullanım

Belirtiyi anlatmanız yeter; skill kendiliğinden devreye girer:

- "Oyun şehir sahnesinde 20 fps'e düşüyor. Nedenini bul."
- "Her yeni düşman türü göründüğünde bir saniye takılıyor."
- "Görünüşe dokunmadan bunu bir ofis dizüstünde çalışır hâle getir."
- "Bir performans bütçesi koy ve CI'da denetle."

Üç mod vardır: **audit** (ölç ve sırala, kaynak kod değişmez), **fix** (audit, ardından her seferinde kanıtlanmış tek değişiklik), **guard** (gerilediğinde derlemeyi durduran bir sayı bütçesi).

Araçlar tek başına da çalışır:

```
node skills/game-perf/scripts/env.mjs --headed
node skills/game-perf/scripts/probe.mjs --headed --url http://localhost:5173/ --duration 20 --raw --out base.json
node skills/game-perf/scripts/compare.mjs ab --a off1.json off2.json --b on1.json on2.json
node skills/game-perf/scripts/parity.mjs check --a before/ --a2 before-again/ --b after/
```

Bütün bayraklar ve çıktı alanları `skills/game-perf/references/tools.md` dosyasında anlatılır.

## Ne kadarı kanıtlandı

Sürüm 0.1.1. Bir sayfaya güvenmeden önce bu tabloyu okuyun.

| Hedef | Durum |
|---|---|
| Web, Chrome'da three.js (macOS, Apple GPU) | Büyük bir three.js uygulamasının gerçek denetiminde kullanıldı. Protokol ve ölçüm hataları listesi o çalışmadan gelir. |
| Web, ham WebGL2 | Test sayfalarıyla kapsanır: çizim çağrısı, program ve yükleme sayısı ile duruşu önceden bilinen sayfalar. |
| Web, WebGPU | Kare süreleri ve duruşlar kaydedilir. GPU sayaçları şimdilik yalnız WebGL içindir. |
| Babylon.js, PlayCanvas, PixiJS, Phaser, Unity ve Godot web çıktıları | Başvuru sayfası motorların belgelerinden yazıldı. Araç her sayfada çalışır; motora özel öneriler henüz gerçek bir projede kullanılmadı. |
| Electron, WebView2, Android Chrome | `--attach` ile ulaşılır. Bağlanma yalnız masaüstü Chrome'da test edildi. |
| Unity, Unreal, Godot (yerel), Android ve iOS uygulamaları | Başvuru sayfaları resmi belgelerden yazıldı; kaynaklar `docs/sources/` içinde. Araç yok: motorun kendi profilleyicisi `compare.mjs` ve `parity.mjs` için kare süresi ve ekran görüntüsü dışa aktarır. Sahada denenmedi. |
| iOS Safari | DevTools Protocol konuşmaz. Mobil sayfası diğer yolu anlatır. |
| Skill'in bütünü | `evals/` klasöründe bir değerlendirme seti var: 16 tetikleme vakası ve her birine tek bir neden yerleştirilmiş 14 sonuç vakası. Şimdiye kadar vaka başına bir kez koşuldu: tetikleme vakalarının hepsi beklendiği gibi davrandı; sonuç vakalarında skill'i kullanan ajan ağırlıklı ölçütlerin 0,91'ini, kullanmayan 0,74'ünü geçti ve skill metnindeki iki düzeltmeden sonra en zayıf beş vaka tam puan aldı. Vaka başına üç koşuluk tur henüz yapılmadı ve hiçbir vaka canlı tarayıcı sürmüyor: set teşhisi ve planı sınar, ölçülmüş bir hızlanmayı değil (`evals/README.md`). |

CI'da süreler yazılım çizicide ölçülür; bu yüzden testler orada milisaniyeyi değil sayıları denetler. Bu, skill'in kendi kuralıdır.

## Sınırlar

- Zayıf bir GPU'yu güçlü yapamaz. Kayıpsız değişiklikler yetmediğinde bunu açıkça söyler ve ayrı bir düşük kalite kademesi önerir.
- Güçlü makinedeki öykünme (CPU kısma, cihaz boyutları) öykünme olarak etiketlenir. Gerçek bir zayıf cihazdan alınan tek kayıt ondan daha değerlidir.
- Kazancını kimsenin ölçmediği bir değişikliği yayına sokmaz.

## Geliştirme

```
npm test
```

Node 22 ya da üstü. Tarayıcı gerektiren testler tarayıcı bulunamazsa atlanır; bunu hata saymak için CI'daki gibi `GAMEPERF_REQUIRE_BROWSER=1` verin.

## Lisans

MIT. Bkz. [LICENSE](LICENSE). Güvenlik bildirimleri: [SECURITY.md](SECURITY.md).
