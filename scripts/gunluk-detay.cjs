/**
 * Günlük Astroloji ayrıntılı yorum içeriği (kullanıcı isteği 22.11.2026: "nokta atışlı, daha uzun yorumlar").
 * node scripts/gunluk-detay.cjs → content/astro/gunluk.json içindeki "detay" bölümünü yazar.
 * Her madde: gezegenin menüdeki anlamı + natal noktanın anlamı + açının niteliği + somut farkındalık önerisi.
 * Sembolik dil; kesin tahmin, sağlık/finans/hukuk hükmü yok; hitap "siz".
 */
const { readFileSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');

const gezegen = {
  genel: {
    sun: 'Transit Güneş, dikkatin ve yaşam enerjisinin hangi konuya yöneldiğini simgeler.',
    mercury: 'Transit Merkür, düşüncelerin, konuşmaların ve günlük planların hızını ve tonunu simgeler.',
    venus: 'Transit Venüs, keyif aldığınız şeyleri, ilişkilerdeki sıcaklığı ve değer verdiklerinizi simgeler.',
    mars: 'Transit Mars, harekete geçme isteğini, enerjiyi ve sınırlarınızı savunma biçiminizi simgeler.',
    jupiter: 'Transit Jüpiter, büyüme, öğrenme ve iyimserlik temalarını simgeler; dokunduğu alanı genişletme eğilimiyle bilinir.',
    saturn: 'Transit Satürn, sorumluluk, sınırlar ve kalıcı yapılar kurma temalarını simgeler; sabır ve olgunluk ister.',
    uranus: 'Transit Uranüs, beklenmedik fikirleri, değişim isteğini ve özgürleşme ihtiyacını simgeler.',
    neptune: 'Transit Neptün, sezgiyi, hayal gücünü ve ideallerin netlik kazanma sürecini simgeler.',
    pluto: 'Transit Plüton, derin dönüşümü, alışkanlıkların kökünü görmeyi ve kişisel gücü simgeler.',
  },
  ask: {
    sun: 'İlişkiler açısından transit Güneş, kendinizi ilişkide ne kadar görünür ve değerli hissettiğinizi simgeler.',
    mercury: 'İlişkiler açısından transit Merkür, duyguları sözcüklere dökme ve birbirini anlama biçiminizi simgeler.',
    venus: 'İlişkiler açısından transit Venüs, yakınlık, beğenilme isteği ve uyum arayışının en doğal göstergesidir.',
    mars: 'İlişkiler açısından transit Mars, tutkuyu, isteklerinizi dile getirme cesaretini ve sürtüşmelere tepkinizi simgeler.',
    jupiter: 'İlişkiler açısından transit Jüpiter, cömertliği, birlikte büyümeyi ve ilişkiye anlam katan ortak hayalleri simgeler.',
    saturn: 'İlişkiler açısından transit Satürn, bağlılığı, sınırları ve ilişkide sorumluluk almayı simgeler.',
    uranus: 'İlişkiler açısından transit Uranüs, ilişkide özgürlük ve yenilik ihtiyacını, alışılmış kalıpları kırma isteğini simgeler.',
    neptune: 'İlişkiler açısından transit Neptün, romantik idealleri, empatiyi ve beklentilerin gerçekle buluşmasını simgeler.',
    pluto: 'İlişkiler açısından transit Plüton, bağların derinliğini, güven ve kontrol temalarını simgeler.',
  },
  kariyer: {
    sun: 'İş hayatı açısından transit Güneş, görünürlüğü ve emeğinizin fark edilmesi ihtiyacını simgeler.',
    mercury: 'İş hayatı açısından transit Merkür, yazışmaları, görüşmeleri, planlamayı ve bilgiye ulaşma biçiminizi simgeler.',
    venus: 'İş hayatı açısından transit Venüs, iş birliğini, ilişki yönetimini ve iş ortamındaki uyumu simgeler.',
    mars: 'İş hayatı açısından transit Mars, girişimi, rekabeti ve işleri hızlandırma isteğini simgeler.',
    jupiter: 'İş hayatı açısından transit Jüpiter, büyüme fırsatlarını, öğrenmeyi ve ufkunuzu genişletmeyi simgeler.',
    saturn: 'İş hayatı açısından transit Satürn, sorumlulukları, disiplini ve uzun vadeli yapılar kurmayı simgeler.',
    uranus: 'İş hayatı açısından transit Uranüs, yenilikçi fikirleri, ani değişikliklere uyum sağlamayı ve bağımsızlık isteğini simgeler.',
    neptune: 'İş hayatı açısından transit Neptün, yaratıcılığı, vizyonu ve belirsiz konuları netleştirme ihtiyacını simgeler.',
    pluto: 'İş hayatı açısından transit Plüton, güç dengelerini, köklü yeniden yapılanmayı ve kararlılığı simgeler.',
  },
  para: {
    sun: 'Maddi konular açısından transit Güneş, kaynaklarınıza ve neye değer verdiğinize dikkatin yönelmesini simgeler.',
    mercury: 'Maddi konular açısından transit Merkür, bütçeyi gözden geçirmeyi, hesap yapmayı ve bilgi toplamayı simgeler.',
    venus: 'Maddi konular açısından transit Venüs, harcama alışkanlıklarını, keyif ile ihtiyaç arasındaki dengeyi simgeler.',
    mars: 'Maddi konular açısından transit Mars, hızlı kararları ve kaynakları harekete geçirme isteğini simgeler.',
    jupiter: 'Maddi konular açısından transit Jüpiter, bolluk duygusunu ve büyüme isteğini simgeler; ölçülülükle dengelenmesi önerilir.',
    saturn: 'Maddi konular açısından transit Satürn, planlamayı, tasarrufu ve sağlam temeller kurmayı simgeler.',
    uranus: 'Maddi konular açısından transit Uranüs, alışılmamış fikirleri ve beklenmedik değişikliklere esneklikle yaklaşmayı simgeler.',
    neptune: 'Maddi konular açısından transit Neptün, belirsiz konularda ayrıntıları netleştirme ihtiyacını simgeler.',
    pluto: 'Maddi konular açısından transit Plüton, kaynaklarla ilişkinizi kökten gözden geçirmeyi simgeler.',
  },
  duygu: {
    moon: 'Transit Ay, günün duygusal ritmini ve o an en çok neye ihtiyaç duyduğunuzu simgeler; birkaç saat içinde tonu değişebilir.',
    sun: 'Duygusal açıdan transit Güneş, iç dünyanıza ışık tutmayı ve neye ihtiyaç duyduğunuzu fark etmeyi simgeler.',
    mercury: 'Duygusal açıdan transit Merkür, duyguları anlamlandırma ve dile getirme ihtiyacını simgeler.',
    venus: 'Duygusal açıdan transit Venüs, şefkat, rahatlama ve kendinize iyi bakma ihtiyacını simgeler.',
    mars: 'Duygusal açıdan transit Mars, duyguların yoğunluğunu ve tepkilerin hızını simgeler.',
    jupiter: 'Duygusal açıdan transit Jüpiter, iyimserliği ve duygusal genişlemeyi simgeler.',
    saturn: 'Duygusal açıdan transit Satürn, duygusal olgunluğu ve sınır koyma ihtiyacını simgeler.',
    uranus: 'Duygusal açıdan transit Uranüs, ani duygu değişimlerini ve özgürleşme isteğini simgeler.',
    neptune: 'Duygusal açıdan transit Neptün, hassasiyeti, empatiyi ve hayallerle gerçek arasındaki ince çizgiyi simgeler.',
    pluto: 'Duygusal açıdan transit Plüton, derinden gelen duyguları ve iç dönüşümü simgeler.',
  },
};

const hedef = {
  sun: 'Doğum haritanızdaki Güneş, temel kimliğinizi, iradenizi ve kendinizi gerçekleştirme isteğinizi gösterir.',
  moon: 'Doğum haritanızdaki Ay, duygusal güven ihtiyacınızı ve kendinizi nerede rahat hissettiğinizi gösterir.',
  mercury: 'Doğum haritanızdaki Merkür, düşünme, öğrenme ve iletişim kurma biçiminizi gösterir.',
  venus: 'Doğum haritanızdaki Venüs, sevme ve sevilme biçiminizi, değer verdiklerinizi gösterir.',
  mars: 'Doğum haritanızdaki Mars, enerjinizi, cesaretinizi ve isteklerinizi nasıl ortaya koyduğunuzu gösterir.',
  jupiter: 'Doğum haritanızdaki Jüpiter, büyüme, inanç ve fırsatları değerlendirme biçiminizi gösterir.',
  saturn: 'Doğum haritanızdaki Satürn, sorumluluk anlayışınızı, sınırlarınızı ve uzun vadeli hedeflerinizi gösterir.',
  uranus: 'Doğum haritanızdaki Uranüs, özgürlük ihtiyacınızı ve farklı olma isteğinizi gösterir.',
  neptune: 'Doğum haritanızdaki Neptün, hayal gücünüzü, sezgilerinizi ve ideallerinizi gösterir.',
  pluto: 'Doğum haritanızdaki Plüton, dönüşüm gücünüzü ve derinlerdeki motivasyonlarınızı gösterir.',
  ascendant: 'Doğum haritanızdaki Yükselen, dünyaya kendinizi nasıl gösterdiğinizi ve yeni durumlara yaklaşımınızı gösterir.',
  midheaven: 'Doğum haritanızdaki Tepe Noktası, kariyer hedeflerinizi ve toplum içindeki yerinizi gösterir.',
};

const sinif = {
  genel: {
    kavusum: 'Kavuşum, bu iki temanın iç içe geçtiğini ve konunun gündemin merkezine yerleştiğini düşündürür.',
    uyumlu: 'Uyumlu açı, bu temaların birbirini desteklediği, işlerin daha akıcı ilerleyebileceği bir görünüm olarak okunur.',
    zorlayici: 'Zorlayıcı açı, bu temalar arasında bir gerilimi ve dengeleme ihtiyacını düşündürür.',
  },
  ask: {
    kavusum: 'Kavuşum, ilişki temalarının yoğunlaştığı, duyguların daha görünür olduğu bir zamanı düşündürür.',
    uyumlu: 'Uyumlu açı, ilişkide yumuşaklık ve karşılıklı anlayış için elverişli bir hava olarak okunur.',
    zorlayici: 'Zorlayıcı açı, beklentiler arasındaki farkların hissedilebileceği bir gerilimi düşündürür.',
  },
  kariyer: {
    kavusum: 'Kavuşum, bu konunun iş gündeminizin merkezine yerleştiğini düşündürür.',
    uyumlu: 'Uyumlu açı, iş birliği ve ilerleme için destekleyici bir görünüm olarak okunur.',
    zorlayici: 'Zorlayıcı açı, öncelikler ve sorumluluklar arasında bir gerilimi düşündürür.',
  },
  para: {
    kavusum: 'Kavuşum, maddi konuların ve değerlerin gündemin merkezine geldiğini düşündürür.',
    uyumlu: 'Uyumlu açı, planlı ve dengeli adımlar için destekleyici bir görünüm olarak okunur.',
    zorlayici: 'Zorlayıcı açı, istekler ile kaynaklar arasında bir gerilimi düşündürür.',
  },
  duygu: {
    kavusum: 'Kavuşum, duyguların yoğunlaştığı ve iç ihtiyaçların daha net hissedildiği bir anı düşündürür.',
    uyumlu: 'Uyumlu açı, duygusal dengenin ve rahatlamanın daha kolay kurulabileceği bir hava olarak okunur.',
    zorlayici: 'Zorlayıcı açı, duygusal tepkilerin daha hızlı yükselebileceği bir gerilimi düşündürür.',
  },
};

const oneri = {
  genel: {
    kavusum: 'Bu konuya bilinçli olarak zaman ayırmak ve niyetinizi netleştirmek iyi gelebilir.',
    uyumlu: 'Bu desteği somut bir adımla değerlendirmek, örneğin ertelediğiniz bir işi başlatmak için uygun bir zaman olabilir.',
    zorlayici: 'Tepki vermeden önce durup önceliklerinizi gözden geçirmek, gerilimi yapıcı bir enerjiye dönüştürebilir.',
  },
  ask: {
    kavusum: 'Hissettiklerinizi açık ve sakin bir dille paylaşmak, yakınlığı derinleştirmek için iyi bir fırsat olabilir.',
    uyumlu: 'Küçük bir jest, içten bir sohbet ya da birlikte keyifli bir zaman geçirmek bu uyumu güçlendirebilir.',
    zorlayici: 'Karşı tarafın davranışını yorumlamadan önce kendi beklentinizi netleştirmek, gereksiz kırgınlıkları önleyebilir.',
  },
  kariyer: {
    kavusum: 'Önceliklerinizi yazıya dökmek ve tek bir hedefe odaklanmak, bu enerjiyi verimli kullanmanıza yardımcı olabilir.',
    uyumlu: 'Bir fikri paylaşmak, iş birliği önermek ya da yarım kalan bir işi bitirmek için elverişli bir zaman olabilir.',
    zorlayici: 'Aceleyle karar vermek yerine sorumlulukları sıraya koymak ve gerekirse destek istemek iyi gelebilir.',
  },
  para: {
    kavusum: 'Harcamalarınızı ve önceliklerinizi gözden geçirmek, neye gerçekten değer verdiğinizi netleştirebilir.',
    uyumlu: 'Küçük ama düzenli adımlar planlamak, bu destekleyici görünümü değerlendirmenin sağlıklı bir yolu olabilir.',
    zorlayici: 'Ani kararlar yerine beklemek ve bilgileri netleştirmek daha rahat hissettirebilir.',
  },
  duygu: {
    kavusum: 'Duygularınızı bastırmak yerine adını koymak ve kendinize kısa bir mola vermek iyi gelebilir.',
    uyumlu: 'Sizi dinlendiren bir şeye zaman ayırmak, bu dengeyi gün boyunca korumanıza yardımcı olabilir.',
    zorlayici: 'Tepkilerinizi fark edip bir nefes almak, duyguların sizi değil sizin duyguları yönlendirmenize yardımcı olabilir.',
  },
};

const ayBurc = {
  aries: 'Koç burcundaki Ay, duygulara hızlı ve doğrudan tepki verme isteğini simgeler. Sabırsızlık ya da ani çıkışlar daha kolay yükselebilir; enerjinizi bir hareket, yürüyüş ya da yeni bir başlangıçla dışa vurmak iyi gelebilir.',
  taurus: 'Boğa burcundaki Ay, güven, huzur ve bedensel rahatlık ihtiyacını öne çıkarır. Tanıdık ortamlar, sakin bir tempo ve küçük keyifler duygusal dengeyi destekleyebilir.',
  gemini: 'İkizler burcundaki Ay, duyguları konuşarak ve düşünerek anlamlandırma isteğini simgeler. Zihin hareketli olabilir; hislerinizi yazmak ya da güvendiğiniz biriyle paylaşmak iyi gelebilir.',
  cancer: 'Yengeç burcundaki Ay, aidiyet, korunma ve şefkat ihtiyacını belirgin hâle getirir. Ev, aile ve sizi kabul eden ilişkiler daha önemli hissettirebilir; kendinize nazik davranmak iyi gelebilir.',
  leo: 'Aslan burcundaki Ay, görülme, takdir edilme ve kendini ifade etme ihtiyacını öne çıkarır. Yaratıcı bir uğraş ya da sevdiklerinizle sıcak anlar duygusal olarak besleyici olabilir.',
  virgo: 'Başak burcundaki Ay, düzen kurarak ve işe yarar olarak rahatlama eğilimini simgeler. Ayrıntılara takılmak kolaylaşabilir; küçük işleri tamamlamak zihni sakinleştirebilir.',
  libra: 'Terazi burcundaki Ay, uyum, denge ve paylaşım ihtiyacını öne çıkarır. Gerginliklerden kaçınma eğilimi artabilir; kendi ihtiyacınızı da hesaba katmak dengeyi güçlendirebilir.',
  scorpio: 'Akrep burcundaki Ay, duyguların derin ve yoğun yaşandığı bir tonu simgeler. Güven meselesi daha hassas olabilir; duygularınızı yargılamadan izlemek iyi gelebilir.',
  sagittarius: 'Yay burcundaki Ay, özgürlük, keşif ve anlam arama isteğini öne çıkarır. Yeni bir fikir, kitap ya da açık havada zaman geçirmek ruh hâlini canlandırabilir.',
  capricorn: 'Oğlak burcundaki Ay, duyguları kontrol altında tutma ve sorumluluklara odaklanma eğilimini simgeler. Kendinizden fazla şey beklemek kolaylaşabilir; küçük başarıları fark etmek iyi gelebilir.',
  aquarius: 'Kova burcundaki Ay, duygulara biraz mesafeden bakma ve bağımsızlık ihtiyacını öne çıkarır. Arkadaşlarla paylaşım ya da farklı bir bakış açısı rahatlatıcı olabilir.',
  pisces: 'Balık burcundaki Ay, hassasiyetin, empatinin ve hayal gücünün arttığı bir tonu simgeler. Başkalarının duygularını kolayca üstlenebilirsiniz; dinlenmek ve sınırlarınızı korumak iyi gelebilir.',
};

const ayEv = {
  1: 'duyguların dışa daha kolay yansıdığı, kendinize odaklanma ihtiyacının arttığı bir alan',
  2: 'güven duygusunun maddi ve somut şeylerle beslendiği bir alan',
  3: 'duyguları konuşma, yazma ve yakın çevreyle paylaşma ihtiyacının öne çıktığı bir alan',
  4: 'ev, aile ve köklerle ilgili duyguların belirginleştiği bir alan',
  5: 'keyif, yaratıcılık ve sevgiyi ifade etme ihtiyacının öne çıktığı bir alan',
  6: 'günlük düzen ve küçük işler üzerinden duygusal denge arayışının öne çıktığı bir alan',
  7: 'ilişkilerde yansıma ve karşılıklılık ihtiyacının belirginleştiği bir alan',
  8: 'derin duyguların, güven ve paylaşım konularının öne çıktığı bir alan',
  9: 'anlam arayışı, öğrenme ve ufuk açma isteğinin duygusal bir ihtiyaca dönüştüğü bir alan',
  10: 'hedefler ve sorumluluklar üzerinden duygusal tatmin arayışının öne çıktığı bir alan',
  11: 'arkadaşlık, topluluk ve aidiyet duygusunun belirginleştiği bir alan',
  12: 'iç dünyaya çekilme, dinlenme ve yalnız kalma ihtiyacının arttığı bir alan',
};

const f = join(__dirname, '..', 'content', 'astro', 'gunluk.json');
const c = JSON.parse(readFileSync(f, 'utf8'));
c.detay = { gezegen, hedef, sinif, oneri, ayBurc, ayEv };
writeFileSync(f, JSON.stringify(c, null, 2) + '\n');
console.log('detay yazıldı');
