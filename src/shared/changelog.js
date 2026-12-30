// What every version brought, newest first. The "Yenilikler" window shows
// it, and `npm run release` writes the newest entry into the GitHub release
// and the in-app update notes. A new version starts with a new entry here.
//
// kind: 'new' (a feature), 'better' (a change to one), 'fix' (a repair).

export const KINDS = { new: 'Yeni', better: 'İyileştirme', fix: 'Düzeltme' };

export const CHANGELOG = [
  {
    version: '1.25.2',
    date: '2026-12-29',
    title: 'Rapor düzeni',
    items: [
      ['better', 'Raporda eksen başlıkları testin adını da yazar (4.1.3.1 X-Ekseni Titreşim Test Verisi); şekiller her eksende baştan numaralanır'],
      ['better', 'Aynı adımın grafikleri yan yana gelir: önce pozitif sonra negatif yön, önce kontrol sonra izleme ivmeölçeri. Elle verilen sıra korunur'],
      ['new', 'Bir eksende yönün ya da ivmeölçerin öteki grafiği eksikse rapor hazırlanırken bildirilir'],
      ['better', 'Fotoğraflar bölümüne en fazla 4 fotoğraf konur: önce her test, sonra öncesi ve sonrası, sonra her eksen. Kaç fotoğrafın dışarıda kaldığı bildirilir'],
      ['better', 'Resimlerin çevresinde daha çok boşluk var, şekil yazıları italik'],
    ],
  },
  {
    version: '1.25.1',
    date: '2026-12-29',
    title: 'İş takibi, proje adını değiştirme, rapor düzeltmeleri',
    items: [
      ['new', 'Projeler’de “Takip”: her işin durumu, evrak tarama, sunucu ve M-Files işaretleri ve açıklaması tek tabloda; tıklayarak işaretlenir. Biten ama eksiği olan işler ayrıca süzülür'],
      ['new', 'Excel’de tutulan iş takip listesi “Excel’den al” ile Takip’e gelir. Klasörleri “Klasörden al” proje koduna göre bulur'],
      ['new', 'Açık projenin adı, başlığın yanındaki kalemle değiştirilir; bilgisayardaki klasörünün adı da onunla değişir'],
      ['fix', 'Data’ya klasör de sürüklenip bırakılabilir. Kutunun dışına bırakılan dosyalar tek test varsa doğrudan eklenir, yoksa nereye ekleneceği sorulur'],
      ['better', 'Foto’ya bırakılan klasörün içindeki fotoğraflar tek tek eklenir, böylece rapora girer'],
      ['fix', 'Kendiliğinden hazırlanan cihaz listesinin altında NOTLAR bölümü de bulunur'],
      ['better', 'Eklenemeyen dosyanın nedeni Türkçe yazılır'],
      ['better', 'Formların sırası her yerde aynı: çalışma takip formu, cihaz listesi, kontrol listesi, risk analizi, numune kabul. Tek PDF de bu sırayla hazırlanır'],
      ['better', 'Raporda test verisi grafikleri, açıklamalarında yazan eksene göre numaralı başlıklarla ayrılır (X-Ekseni, Y-Ekseni …)'],
      ['better', 'Raporda şekil ve fotoğraf yazıları büyük harfle başlar, resim tablolarından sonra boşluk kalır, grafiklerin geniş beyaz kenarları kırpılır, kısa cihaz tablosu iki sayfaya bölünmez'],
      ['fix', 'Grafikler sayfayı tam doldurduğunda rapora boş sayfa girmez'],
      ['better', 'İngilizce raporda eksik kalan yerler de İngilizce yazılır'],
      ['better', 'Yalnız servohidrolik sarsıcı seçiliyse prosedürdeki “elektrodinamik sarsıcı” ona göre yazılır'],
      ['better', 'Rapor hazırlanırken boş kalan alanlar, son test gününden önce kalibrasyonu bitmiş cihazlar ve hiçbir teste bağlı olmayan foto ve data dosyaları bildirilir'],
    ],
  },
  {
    version: '1.25.0',
    date: '2026-12-28',
    title: 'Alt projeler, proje panosu, Excel’e aktarma',
    items: [
      ['new', 'Faturalar’da “Excel’e aktar”: listede görünen ya da işaretli projeler Excel dosyası olur. İlk sayfada özet, ikincide test tabloları; dosya “Excel’den al” ile geri okunabilir'],
      ['new', 'Projeler’de “Klasörden al”: bilgisayardaki proje klasörleri yıllara göre listeye gelir. Raporları ve teklifleri açılabilir; data ve fotoğraflar alınmaz, dosyalar yerinde kalır'],
      ['new', 'Proje panosu: yıllara ve müşterilere göre proje sayısı, test türleri, raporu olan ve olmayanlar'],
      ['new', 'Projenin raporları listeden tek tıkla açılır; proje aramasında rapor adı da aranır'],
      ['new', 'Alt projeler: aynı projedeki her test grubunun kendi data, foto, cihaz, form ve rapor yeri olur. “Genel” sekmesi hepsinin durumunu tek tabloda gösterir'],
      ['new', 'Rapor her alt proje için ayrı ya da seçilen alt projeler için ortak hazırlanır; fatura tek kalır'],
      ['new', 'Test değerleri: ivme, süre, eksen, sıcaklık gibi değerler Data sekmesinde girilir ve raporun prosedürüne kendiliğinden yazılır. Eksik kalanlar gösterilir'],
      ['new', '“Test öncesi” bölümü: boş formlar bir kez yüklenir, her projede takip formu ve testlere uyan kontrol listeleri işaretlenir; proje bilgileri yazılmış hâlde yazdırılacak tek PDF çıkar'],
      ['new', 'Takip formunda test adı, prosedür ve kontrol parametreleri yazdırmadan önce düzenlenir; standart metin kendiliğinden gelir'],
      ['new', 'İş öncesi risk analizi bilgisayarda doldurulur: görev adımları, tehlike kontrol listesi ve gerekiyorsa çalışma izin formları'],
      ['new', 'Cihazlar seçilince cihaz listesi Excel’de kendiliğinden hazırlanıp Formlar’a eklenir'],
      ['new', 'Doldurulmuş formlar tek PDF yapılır; “M-Files’a aktar” raporu ve bu PDF’i projeye bağlı olarak yükler'],
      ['new', 'M-Files: yeni proje M-Files penceresinde doldurulmuş açılır, numarası alınıp klasörü burada oluşur. Var olan projenin bilgileri yüklenir, rapor M-Files’a gönderilir. Kendi M-Files oturumunuz kullanılır'],
      ['new', 'Sunucuya aktarırken yılın klasöründe proje koduyla açılmış klasör bulunur, yoksa açılır. Orada olan teklif ve farklı dosyalar için onay istenir; isterseniz data ve fotoğraflar bu bilgisayardan kaldırılır'],
      ['new', 'M-Files’a ve sunucuya yüklenen projeler yeşil işaretle gösterilir'],
      ['better', 'Alt proje klasörleri RAPOR’un içinde açılır; projenin kendi sekmesine ad verilebilir'],
      ['better', 'Telefon karekodu bir kez okutulur. Açık projenin belge başlıkları telefona gelir, başlığa dokununca kamera açılır'],
    ],
  },
  {
    version: '1.24.0',
    date: '2026-12-28',
    title: 'Yeni tasarım; Projeler, Cihazlar ve taslak rapor',
    items: [
      ['new', 'Yeni görünüm: lacivert cam tasarım, koyu ve açık temasıyla; ekranlar arasında hafif geçişler. Eski renk temalarının yerini aldı'],
      ['new', 'Projeler bölümü: yeni proje açınca klasörleri (teklif, fikstür, test, formlar, rapor) seçtiğiniz konumda oluşur. Dosyaları sekmelere sürükleyip bırakın; hepsi kendi bilgisayarınızda kalır'],
      ['new', 'Projeler yıla, müşteriye ve duruma göre süzülür. Müşteri proje adından okunur, yanlışsa elle düzeltilir; açıklaması olan projeler işaretlidir'],
      ['new', 'Projeler kart ya da liste halinde gösterilir'],
      ['better', 'Projeler, Cihazlar ve Faturalar tam sayfa açılır; Faturalar’ın simgesi Cihazlar’ın altında'],
      ['better', 'Güncellemeden sonraki ilk açılışta önceki verilerinizin bir kopyası yedekler klasörüne alınır'],
      ['new', 'Cihazlar bölümü: cihaz listesi, kategoriler ve kalibrasyon tarihleri. Projede kullanılan cihazlar listeden işaretlenir'],
      ['new', 'Rapor taslağı: Word şablonunuz test bilgileri, fotoğraflar ve cihazlarla doldurulur, arkasında DRAFT yazar. Word’de düzenleyip “PDF’e bas” ile PDF alın (Word kurulu olmalı)'],
      ['new', 'Test takip formları: kâğıt formun resmini çekin, düzleştirilip PDF olarak projeye kaydedilsin. Aynı ağdaki telefon karekodla kamera olarak kullanılabilir'],
      ['new', 'Projeden “Fatura oluştur”: testler, cihazlar, tarihler ve müşteri Faturalar’a geçer'],
      ['new', '“Aktar”: proje klasörü, Ayarlar’da seçilen sunucu klasörüne kopyalanır; oradaki dosyalar silinmez'],
    ],
  },
  {
    version: '1.23.0',
    date: '2026-11-16',
    title: 'FastShot 1.3.3: ayarlar korunur, kaydırmalı yakalama, çeviri',
    items: [
      ['fix', 'FastShot’ın kısayolları ve ayarları Windows yeniden başlayınca artık varsayılana dönmüyor: Xloer’in içindeki FastShot açılışta ayarları okuyamayıp varsayılanları üstlerine yazıyordu. Ayarlarınızı bir kez yeniden yapmanız gerekebilir'],
      ['fix', 'Ekran kaydı hemen durmuyor ("Specified cast is not valid"); sistem sesi ve mikrofonla da kaydediyor'],
      ['new', 'Kaydırmalı ekran görüntüsü: sayfayı kaydırdıkça görüntü canlı önizlemede birleşir, Bitir ile düzenleyicide açılır. Sistem tepsisi › FastShot ya da seçim sırasında Ctrl+J'],
      ['new', 'Yakalama kuyruğu: birkaç alanı peş peşe ekleyip sıralayın, çok sayfalı PDF veya tek PNG olarak kaydedin. Sistem tepsisi › FastShot ya da seçim sırasında Ctrl+Q'],
      ['new', 'Video kaydında Duraklat / Devam et; isteğe bağlı tıklama vurguları (FastShot ayarları › Video)'],
      ['new', 'Metni tanı ve çevir (Ctrl+Shift+T): çeviri imlecin yanında bir kartta açılır; çevrimdışı ya da kendi DeepL anahtarınızla'],
      ['better', 'Kısayol olarak tek bir tuş da atanabiliyor (ör. P, F8 veya Print Screen)'],
      ['better', 'Sistem tepsisi › FastShot menüsünde ayrı FastShot’ın bütün komutları var: FastShot projesi aç… da eklendi'],
      ['better', 'Dosya çarkı sürüklerken AltGr ile açılır (FastShot ayarları › Dosya çarkı’ndan Shift, Ctrl veya Alt yapılabilir); çizim kalınlıkları 1, 2, 3, 5 ve 8 pt'],
    ],
  },
  {
    version: '1.22.0',
    date: '2026-10-29',
    title: 'Ekran görüntüsü ve ekran kaydı (FastShot)',
    items: [
      ['new', 'Xloer açıkken Print Screen (ya da Ctrl+Shift+2) ekran görüntüsü alır: alan seç, üzerine çiz, kopyala veya kaydet'],
      ['new', 'Shift+Print Screen (ya da Ctrl+Shift+7) seçilen alanı videoya kaydeder; kayıt sırasında ekrana çizilebilir'],
      ['new', 'Yakalamalar çizimleriyle Geçmiş’te saklanır ve yeniden düzenlenebilir; sistem tepsisi menüsünde ekran görüntüsü, kayıt ve FastShot (Geçmiş, dosya çarkı, ayarlar) var'],
      ['better', 'Windows 11’de Print Screen’i Ekran Alıntısı Aracı kullanıyorsa ilk açılışta bir kez FastShot’a verilir; FastShot ayarları › Kısayollar › “Windows’a geri ver” ile geri alınır'],
    ],
  },
  {
    version: '1.21.0',
    date: '2026-10-29',
    title: 'Dosya çarkı',
    items: [
      ['new', 'Gezgin’de veya masaüstünde dosya sürüklerken Shift’e basınca imlecin etrafında dosya çarkı açılır: dönüştür (görüntü, video, ses, PDF, belge biçimleri), araçlar (kırp, arka plan, sıkıştır, meta veri sil, metni kopyala, sesi kaldır, PDF birleştir) ve işlemler (ZIP, paylaş, panoya kopyala, yolu kopyala, ekrana sabitle, terminal)'],
      ['new', 'Shift’e tekrar bastıkça çarklar arasında geçilir; sonuçlar yeni dosya olarak kaydedilir, orijinaller değişmez'],
      ['new', 'Xloer açık olduğu sürece çalışır; Ayarlar › Dosya çarkı’ndan kapatılabilir'],
    ],
  },
  {
    version: '1.20.0',
    date: '2026-10-27',
    title: 'Test sistemi adları: kapasite ayırt eder',
    items: [
      ['fix', '1.18.0’ın bütün birleştirmeleri geri alınır, “Sarsıcı” olanlar da: her satır yedekteki adına döner'],
      ['better', 'Bir test sistemini kapasitesi ve modeli ayırt eder (70kN, 49kN, 10kN Sarsıcı ayrı sistemlerdir); yalnız “Elektrodinamik” gibi tanım kelimeleri farklı olan adlar aynı sistemdir ve ana adında birleştirilir. 50kN sarsıcı 49kN Sarsıcı sayılır'],
      ['better', 'Hangi adların döndüğü ve birleştiği bir kez listelenir, “Geri al” ile geri alınabilir; Excel’den eski adlar gelince de ana ad yazılır. Bundan sonra yeni benzer adlar öneri olarak sorulur'],
    ],
  },
  {
    version: '1.19.0',
    date: '2026-10-27',
    title: 'Fatura açıklaması, geri bildirim, eski sürüme dönüş',
    items: [
      ['new', 'Fatura kartında “Açıklama”: proje ya da faturası hakkında serbest not; kartta görünür, Excel’den yeniden alınca da kalır ve aramada bulunur'],
      ['fix', '1.18.0’ın yanlışlıkla birleştirdiği test sistemleri (ör. “ASLI TH-1728”, “ASLI TH-1300-F” → “ASLI”) yedekteki adlarına döner; hangilerinin döndüğü gösterilir. Model numaraları artık boyut sayılmaz'],
      ['better', 'Test sistemleri artık kendiliğinden birleştirilmez: aynı olabilecekler “Aynı test sistemi olabilir” önerisi olarak sorulur; Test sistemi listesinden de açılır'],
      ['better', 'Müşteri adı değişince “kaydedildi” bildirimi çıkar; aynı müşteri adını taşıyan diğer projelerde de tek tıkla değiştirilebilir. Yayından önceki Windows denetimi müşteri yazmayı da sınar'],
      ['new', 'Geri bildirim: soldaki balon düğmesi (ya da Ayarlar’ın altı) hata, öneri veya soruyu GitHub’da doldurulmuş bir kayıt olarak açar'],
      ['new', 'Eski bir sürüme dönüş: Güncellemeler → “Eski bir sürüme dön”. Seçilen sürüm indirilip kurulur, öncesinde verilerin yedeklenir (portable’da indirme sayfası açılır)'],
    ],
  },
  {
    version: '1.18.0',
    date: '2026-10-27',
    title: 'Müşteri alanı, tek “Sarsıcı”, silme',
    items: [
      ['fix', 'Kartta “Müşteri” artık belirgin bir alan: başlıktan okunan ad yanlışsa üzerine yazıp düzelt; boş bırakılırsa yine başlıktan okunur'],
      ['better', 'Yalnız boyutu farklı test sistemleri bir kez tek ad altında birleştirilir (ör. 70kN, 49kN, 10kN Sarsıcı → Sarsıcı); hangilerinin birleştiği gösterilir, “Geri al” ile geri alınabilir. Excel’den eski adlar gelince de birleşik ad yazılır'],
      ['new', 'Test ve cihaz listelerinin sonunda “düzenle / sil…”: test türleri ve cihazlar oradan silinir (“Geri al” ile); onları kullanan satırlar olduğu gibi kalır'],
    ],
  },
  {
    version: '1.17.1',
    date: '2026-10-27',
    title: 'Biten raporlar her seviyede gizlenir',
    items: [
      ['fix', 'Bir görevin altındaki tamamlanmış rapor (kendi adımları olan görev) artık listede kalmaz, “Tamamlanan”a geçer; yalnız tamamlanmış adımlar yerinde üstü çizili görünür'],
    ],
  },
  {
    version: '1.17.0',
    date: '2026-10-27',
    title: 'Biten raporlar, widget metin kartı, tarih ve saat',
    items: [
      ['new', 'Son adımı tamamlanan rapor da kendiliğinden tamamlanır ve listeden “Tamamlanan”a geçer; “Geri al” ikisini birden geri açar. Rapor yeniden açılırsa adımları olduğu gibi kalır'],
      ['better', 'Tamamlanan adımlar, raporları açık oldukça yerlerinde üstü çizili görünür. “Tamamlananları göster” açıkken biten raporlar listenin sonunda “Tamamlanan” başlığı altında toplanır'],
      ['new', 'Widget’ta bir göreve çift tıklayınca küçük bir kart açılır: başlık ve açıklama kesilmeden okunur, uzunsa kaydırılır ve orada düzenlenir. Esc ya da dışarı tıklamak kapatır; widget’ın boyutu değişmez'],
      ['new', 'Tarih menüsünde “Tarih ve saat…”: takvimden gün, ay ve yıl; saat ve dakika ayrı ayrı. Geçmiş bir an seçilemez; kayıtlı tarih ve saat aynı yerden değiştirilir. Ayrıntı panelindeki tarih düğmesi de aynı seçiciyi açar'],
      ['new', 'Saati olan görev, zamanı gelince Windows bildirimiyle hatırlatılır (portable sürümde tepsi balonuyla); bildirime tıklamak görevi açar'],
    ],
  },
  {
    version: '1.16.1',
    date: '2026-10-26',
    title: 'Portable artık her açılışta hızlı',
    items: [
      ['fix', 'Portable sürüm açıldıktan sonraki her başlatmada da kurulum sürümü kadar hızlı açılır; 1.16.0’da her açılışta hâlâ tüm uygulamayı açıp bekletiyordu'],
      ['better', 'Portable sürümün her yeni sürümdeki ilk açılışı da birkaç kat kısaldı (dosya 40 MB kadar büyüdü)'],
      ['better', 'Yayından önceki Windows denetimi portable sürümün açılış süresini de ölçer; kurulum sürümünden belirgin yavaşsa sürüm yayınlanmaz'],
    ],
  },
  {
    version: '1.16.0',
    date: '2026-10-26',
    title: 'Hızlı portable, dışa açılan panel, etiket renkleri',
    items: [
      ['fix', 'Portable sürüm çok daha hızlı açılır: her açılışta tüm uygulamayı geçici klasöre yeniden çıkarmak yerine her sürümü bir kez açar (%LOCALAPPDATA%\\Xloer\\portable), sonraki açılışlar doğrudan oradan başlar; eski sürümlerin klasörü kendiliğinden silinir'],
      ['better', 'Her sürüm yayınlanmadan önce Windows’ta kurulum ve portable sürüm gerçekten açılıp denetlenir: pencere, sayfa, kayıt, widget, dosya yolları, güncelleme denetimi'],
      ['better', 'Ayrıntı paneli dışa doğru açılır: pencere sağa genişler, liste yerinde ve aynı genişlikte kalır, kapanınca pencere eski boyutuna döner. Ekranın sağında yer yoksa pencere sola kayar; ekranı kaplayan pencerede panel içeride açılır. Panel açıkken pencerenin sağ kenarını çekmek paneli büyütür'],
      ['new', 'Kenar çubuğu genişletilip daraltılabilir: liste ile arasındaki çizgiyi sürükle (çift tık: varsayılan); genişlik hatırlanır'],
      ['better', 'Etiket rengi etiketin kutusunun tamamını doldurur (kenar çubuğu, satırlar, ayrıntı paneli, widget); renk menüsünde seçenekler renkli kutular, “Renksiz” de eklendi'],
      ['better', 'Liste başlığına çift tıklamak artık düzenleme penceresini açmaz; ad ve simge kenar çubuğundaki sağ tık menüsünden değişir'],
      ['better', 'Sürümlerde .blockmap dosyası yok; güncelleme kurulum dosyasını bütün olarak indirir'],
    ],
  },
  {
    version: '1.15.0',
    date: '2026-10-26',
    title: 'Başlık çubuğu, aşamalar, ayrıntı paneli',
    items: [
      ['fix', 'Pencere yalnız en üstteki başlık çubuğundan taşınır; ikonlar, düğmeler ve başlıklar artık pencereyi sürüklemez'],
      ['fix', 'Pencere küçükken iletişim kutularının X düğmesi (ör. Yenilikler) tam üzerinden tıklanır; pencere düğmeleri başlık çubuğunda, her ölçeklendirmede yerinde'],
      ['better', 'Arama: yazarken dönen gösterge, ardından “N sonuç” ya da “Sonuç yok”; arama düğmesi kutuyu vurgular (widget’ta da)'],
      ['better', 'Daha hızlı açılış: ana pencere hemen görünür, widget, tepsi ve güncelleyici arkadan yüklenir; kurulum yalnız Türkçe ve İngilizce dil dosyalarıyla daha küçük'],
      ['new', 'Aşamalar düzenlenebilir: kenar çubuğunda “Aşama”nın yanındaki kalemle yeni aşama ekle, adını değiştir, sırala, sil (“Geri al” ile); raporlar aşamalarında kalır'],
      ['new', 'Ayrıntı paneli bir göreve tıklayınca kayarak açılır, kapatınca kapanır; liste ile panel arasındaki çizgiyle genişliği ayarlanır ve hatırlanır'],
    ],
  },
  {
    version: '1.14.0',
    date: '2026-10-26',
    title: 'Fatura yılı',
    items: [
      ['new', 'Her proje bir yıla atanabilir, test tarihinden bağımsız: kartta “Yıl” seçilir (Otomatik: son testin yılı). Tutarı seçilen yılın toplamına eklenir, Excel’deki yıllık tablolar gibi'],
      ['new', 'Faturalar’da “Yıl” seçimi: o yılın projeleri ve başlıkta o yılın toplamı. Seçili kartlar “Yıla taşı” ile tek seferde başka yıla alınır'],
      ['better', 'Pano yılları fatura yılına göre toplar; testi önceki yılda olup bu yıla yazılan projeler aylık grafikte “Devir” sütununda'],
      ['better', 'Excel’i içe aktarırken dosya adındaki yıl (ör. “fatura 2026.xlsx”) projelerin yılı olur'],
    ],
  },
  {
    version: '1.13.0',
    date: '2026-10-26',
    title: 'Tek başlık alanı',
    items: [
      ['better', 'Fatura kartında proje kodu, müşteri / test adı ve rapor no tek alanda, Excel’deki başlık gibi yazılır: “P26-0001-0001-MÜŞTERİ Test adı (TEST…)”; kaydederken parçalarına ayrılır'],
    ],
  },
  {
    version: '1.12.0',
    date: '2026-10-26',
    title: 'Aramada alt görevler, widget sabitleme',
    items: [
      ['better', 'Arama yapıldığında projelerin alt görevleri de gelir: eşleşen görevin altındaki her şey sonuçta görünür (widget’ta ve ana pencerede)'],
      ['better', 'Widget’taki iğne artık yalnız masaüstündeki yerini sabitler; widget diğer uygulamaların üstünde durmaz. İstenirse ⋯ → “Diğer pencerelerin üstünde dur”'],
      ['fix', 'Önceden iğneyle sabitlenmiş widget yerinde kalır ama artık her pencerenin üstüne çıkmaz'],
    ],
  },
  {
    version: '1.11.0',
    date: '2026-10-26',
    title: 'Yeni temalar',
    items: [
      ['new', 'Beş yeni renk teması: Gece (lacivert, camgöbeği), Orman (koyu yeşil, limon), Bakır (kahve, bakır), Mürdüm (mürdüm, gül pembesi) ve Kontrast (siyah-beyaz); Ayarlar → Görünüm'],
      ['new', 'Her tema koyu, açık ve sistem moduyla çalışır; ana pencere, widget ve pencere çerçevesi birlikte değişir'],
    ],
  },
  {
    version: '1.10.0',
    date: '2026-10-26',
    title: 'Tek depo',
    items: [
      ['better', 'Kaynak kod, kurulum dosyaları ve güncellemeler tek depoda: github.com/ati-space/xloer; güncellemeler artık oradan gelir'],
      ['better', 'Ayarlar’daki içe aktarma “CSV’den içe aktar” oldu: başka bir görev uygulamasından alınan .csv yedeği okunur'],
    ],
  },
  {
    version: '1.9.0',
    date: '2026-10-26',
    title: 'Yenilikler penceresi',
    items: [
      ['new', 'Yenilikler: soldaki ✦ düğmesi bu zamana kadar eklenen her şeyi sürüm sürüm gösterir; Ayarlar’ın altından da açılır'],
      ['new', 'Güncellemeden sonra düğmede bir nokta belirir, pencere açılınca kaybolur'],
    ],
  },
  {
    version: '1.8.0',
    date: '2026-10-25',
    title: 'Boşluksuz tarihler, veri kontrolü, müşteriler',
    items: [
      ['better', 'Excel’den gelen tek günlük testlerde iki tarih alanı da dolu; tek tarihli ama Gün / Vardiya’sı uzun testlerin bitişi hesaplanır'],
      ['new', 'Veri kontrolü: Gün / Vardiya uyuşmazlığı, düzeltilen yıl, başlıkla çelişen proje kodu, çok ileri tarih, tarihsiz satır ve eksik tutar kartta işaretlenir; tek tıkla düzeltme ve “Uyarılı” filtresi'],
      ['new', 'Cihaz adlarını birleştirme: aynı cihazın farklı yazılışları önerilir, birleştirilen ad sonraki Excel’lerde de uygulanır'],
      ['new', 'Müşteri alanı (başlıktan otomatik okunur) ve Pano’da “Müşteriler” kartı ile müşteri filtresi'],
    ],
  },
  {
    version: '1.7.0',
    date: '2026-10-25',
    title: 'Seçerek kaldırma, Türkçe takvim',
    note: 'Ayrı yayınlanmadı; 1.8.0 ile geldi.',
    items: [
      ['new', 'Faturalar’da seçerek kaldırma: kartları kutuyla seç (Shift ile aralık, üstteki kutuyla görünenlerin hepsi), “Seçilenleri kaldır (N)”'],
      ['new', 'Türkçe takvim: Pazartesi ile başlayan, Türkçe ay ve gün adlı; Windows İngilizce olsa da Türkçe açılır'],
      ['better', 'Tarihler gg.aa.yyyy yazılabilir (15.09.2026, 15092026, 15.9.26); hatalı tarih uyarıyla geri alınır'],
      ['better', 'Görevlerin bitiş tarihi de aynı Türkçe takvimi kullanır'],
    ],
  },
  {
    version: '1.6.0',
    date: '2026-10-25',
    title: 'Pano',
    items: [
      ['new', 'Faturalar’a “Pano”: aylık (yıl seçerek) ve yıllık kesilen tutar grafiği ve tablosu; proje, test günü, vardiya, tutar'],
      ['new', 'Cihaz kullanımı: her test sisteminin dönem içindeki süresi (gün ve vardiya), en çok kullanılan önce'],
      ['new', 'Bir aya veya yıla tıklayınca tüm sayılar o döneme göre süzülür'],
    ],
  },
  {
    version: '1.5.0',
    date: '2026-10-25',
    title: 'Excel düzeltmeleri, sıralama, hepsini kaldır',
    items: [
      ['fix', '“Toplam Kesilen Fatura (€)” satırındaki tutarlar okunuyor; toplam satırı test satırı sanılmıyor'],
      ['fix', 'İki parça kesilmiş faturalarda iki toplam toplanıyor; boş satırlardan sonraki toplam da bulunuyor'],
      ['fix', 'Proje kodu başlıktan alınıyor; “22.05.206” gibi yıl yazım hataları okunuyor'],
      ['fix', 'Ara başlık satırları atlanıyor; uzun cihaz adları kartı taşırmıyor'],
      ['new', 'Faturalar’da “Sırala”: No’ya veya son test tarihine göre'],
      ['new', '“Hepsini kaldır” (arama varken “Görünenleri kaldır”), “Geri al” ile'],
    ],
  },
  {
    version: '1.4.0',
    date: '2026-10-25',
    title: 'Excel’den içe aktarma',
    items: [
      ['new', 'Fatura Excel’ini (.xlsx) pencereye sürükle-bırak; projeler Faturalar’a kendiliğinden gelir'],
      ['new', 'Her blok bir kart olur: No, proje kodu, müşteri / test adı, rapor no, testler, tarihler ve tutar'],
      ['new', 'Aynı proje kodu varsa kart güncellenir; yeni cihaz ve test türleri listeye eklenir'],
      ['new', '“Excel’den al” düğmesi; bildirimdeki “Geri al” içe aktarmayı geri alır'],
    ],
  },
  {
    version: '1.3.0',
    date: '2026-10-25',
    title: 'Laboratuvar görünümü, rapor aşamaları',
    items: [
      ['new', 'Yeni görünüm “Laboratuvar”: grafit zemin, sarı vurgu, keskin köşeler, gömülü yazı tipleri'],
      ['new', 'Rapor aşamaları: Test → Veri → Rapor → Müşteri → Fatura; kenar çubuğundan aşamaya göre süzme'],
      ['new', 'Listenin üstünde sayaçlar: açık rapor, bekleyen adım, müşteride bekleyen, fatura toplamı'],
      ['new', 'Raporlara proje kodu; aynı kodlu faturanın testleri, tutarı ve “Tabloyu kopyala” rapor detayında'],
      ['better', 'Başlıkta her yerden arama; proje koduyla da bulur'],
    ],
  },
  {
    version: '1.2.0',
    date: '2026-10-25',
    title: 'Faturalar',
    items: [
      ['new', 'Faturalar: her proje için test satırları (cihaz + tarih), Gün / Vardiya kendiliğinden (gün × 3), tutar ve tüm projelerin toplamı'],
      ['new', 'Kopyalama simgesi: “Gerçekleştirilen testler ve tarihleri aşağıdaki gibidir;” tablosunu e-posta / Word için panoya koyar'],
      ['new', 'Cihaz ve test türü listesi düzenlenebilir'],
    ],
  },
  {
    version: '1.1.1',
    date: '2026-10-25',
    title: 'Otomatik yayın',
    items: [
      ['better', 'Sürümler GitHub Actions ile derlenip yayınlanıyor'],
      ['fix', 'Güncelleyicide kullanılmayan web kurulum desteği kapatıldı'],
    ],
  },
  {
    version: '1.1.0',
    date: '2026-10-25',
    title: 'Yeni logo, uygulama içi güncelleme',
    items: [
      ['new', 'Yeni Xloer logosu'],
      ['new', 'Güncelleme düğmesi: yeni sürüm çıkınca uygulama haber verir, tek tıkla indirip kurar'],
      ['new', 'Ayarlar → Güncellemeler: elle denetleme, otomatik denetimi açıp kapatma'],
      ['better', 'İlk açılıştaki örnek liste sadeleştirildi'],
    ],
  },
  {
    version: '1.0.0',
    date: '2026-10-25',
    title: 'İlk sürüm',
    items: [
      ['new', 'Listeler → bölümler → görevler → alt görevler (5 seviyeye kadar)'],
      ['new', 'Sürükle-bırak: rapor başlığını alt görevleriyle taşı, bölümleri taşı, başka listeye bırak; klavyeyle Alt+↑/↓, Tab, Shift+Tab'],
      ['new', 'Arama (Ctrl+F): Türkçe karakterlere duyarsız, etiket ve notlarda da arar'],
      ['new', 'Masaüstü widget’ı: aramalı, hızlı ekleme, her zaman üstte, kilit ve opaklık'],
      ['new', 'Bugün / Sonraki 7 Gün, etiketler, öncelik, bitiş tarihi, Tamamlanan ve Çöp Kutusu, “Geri al”'],
      ['new', 'CSV’den içe aktarma, JSON yedek ve günlük otomatik yedek'],
      ['new', 'Sistem tepsisinde çalışma, Windows açılışında başlatma'],
    ],
  },
];

// The GitHub release text for one version: a "- " line per item.
export function releaseNotes(version) {
  const entry = CHANGELOG.find((e) => e.version === version);
  return entry ? `${entry.items.map(([, text]) => `- ${text}`).join('\n')}\n` : null;
}
