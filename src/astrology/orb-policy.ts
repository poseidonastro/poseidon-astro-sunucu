import type { Body } from '../ephemeris/swiss.ts';

/**
 * Günlük Astroloji orb politikası (günlük astroloji geliştirme talimatı §6, 25.11.2026). Merkezi, sürümlü ve tek kaynak:
 * motor, yorum katmanı, denetim ve mobil gösterim bu tabloyu kullanır. Değer değişirse `surum` artırılır; önbellek ve
 * test referansları sürüme bağlıdır.
 *
 * - Hassas etki: 1° (eski tek ölçüt korunur; Transit Analizi ve Açı Takvimi de 1° kullanır, §22).
 * - Arka plan etkisi: gezegene göre üst sınır (Jüpiter ve Satürn 2,5°, öteki gezegenler 2°). Bu sınır içindeki ama 1°
 *   dışındaki transitler "arka plan" olarak ayrıca işaretlenir; Transit Analizi'nin 1° listesinde görünmezler (filtre farkı
 *   gizlenmez, yanıtta ve ekranda açıkça yazılır).
 * - Lunasyon (Yeni Ay, Dolunay, tutulma) noktasının natal noktalara açısı: ışıkların arka plan sınırı (2°).
 * - Yalnız ana açılar (kavuşum, sekstil, kare, üçgen, karşıt). Minör açılar günlük yorumda kullanılmaz.
 * Bu değerler POSEIDON ASTRO'nun kontrollü ürün politikasıdır; evrensel astroloji kuralı olarak sunulmaz. `aciklama` kullanıcıya
 * gösterilir: iç sürüm kodu (`surum`) içermez (burç denetimi 06.12.2026).
 */
export const DAILY_ORB_POLICY = {
  surum: 'gunluk-orb-1',
  hassas: 1,
  arkaPlan: {
    moon: 2, sun: 2, mercury: 2, venus: 2, mars: 2, jupiter: 2.5, saturn: 2.5, uranus: 2, neptune: 2, pluto: 2,
  } as Readonly<Partial<Record<Body, number>>>,
  lunasyon: 2,
  acilar: ['conjunction', 'sextile', 'square', 'trine', 'opposition'] as const,
  aciklama:
    'Günlük yorumda 1° içindeki açılar hassas etki; 1° dışında, Jüpiter ve Satürn için 2,5°, öteki gezegenler için 2° içindeki açılar arka plan etkisi olarak değerlendirilir. Bu bir ürün yöntemidir, evrensel kural değildir; orb değerleri gerçekleşme ihtimali değildir.',
} as const;

/** Transit gezegenin arka plan orb üst sınırı. */
export const backgroundOrb = (body: Body): number => DAILY_ORB_POLICY.arkaPlan[body] ?? DAILY_ORB_POLICY.hassas;
