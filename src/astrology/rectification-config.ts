/**
 * Rektifikasyon motoru yapılandırması (talimat §21, §22, §24, §25, §26). Değerler deneysel başlangıçtır, bilimsel sabit değildir.
 * Yönetici panelinden düzenlenir; veritabanında sürümüyle saklanır (rectification_settings.engine_config) ve motora parametre
 * olarak verilir. Panel kaydetmeden önce validateRectConfig çağırır. Motor veritabanı okumaz.
 */

export const TECHNIQUES = ['solarArc', 'secondary', 'transit', 'primaryDirections', 'solarReturn', 'profection'] as const;
export type Technique = (typeof TECHNIQUES)[number];

export const ASPECT_KEYS = ['conjunction', 'opposition', 'square', 'trine', 'sextile', 'semiSquare', 'sesquiquadrate', 'quincunx'] as const;
export type AspectKey = (typeof ASPECT_KEYS)[number];
export const ASPECT_ANGLE: Readonly<Record<AspectKey, number>> = {
  conjunction: 0, opposition: 180, square: 90, trine: 120, sextile: 60, semiSquare: 45, sesquiquadrate: 135, quincunx: 150,
};
export const MINOR: ReadonlySet<AspectKey> = new Set(['semiSquare', 'sesquiquadrate', 'quincunx']);

export type RectConfig = {
  readonly version: string;
  /** §21 teknik ağırlıkları (toplam 1 olmak zorunda değil; uygulanan tekniklere normalize edilir). */
  readonly techniqueWeights: Readonly<Record<Technique, number>>;
  /** Etkin teknikler. primaryDirections, matematiği doğrulanana kadar kapalı (K61); açılsa da motor uygulamaz. */
  readonly enabled: Readonly<Record<Technique, boolean>>;
  /** §22 orb'lar, derece. */
  readonly orbs: { readonly solarArc: number; readonly secondary: number; readonly progressedMoon: number; readonly transit: number; readonly primaryDirections: number; readonly solarReturn: number };
  /** Açı ağırlıkları (0 = kullanılmaz). Küçük açılar includeMinor false ise kullanılmaz. */
  readonly aspectWeights: Readonly<Record<AspectKey, number>>;
  readonly includeMinor: boolean;
  /** Gösterge uygunluğu çarpanları: hedef eksen ucu ya da hareketli gezegen olayın göstergesi ise. */
  readonly affinity: { readonly angle: number; readonly planet: number };
  /** Ev yöneticisi hedefli temasların çarpanı: yönetici gezegenin konumu doğum saatiyle neredeyse değişmez (§24: düşük ayırt edicilik). */
  readonly rulerTargetFactor: number;
  /** Transitte Jüpiter'in çarpanı (hızlı ve sık temas). */
  readonly jupiterTransitFactor: number;
  /** Çıktıda olay ve teknik başına gösterilen en güçlü temas sayısı (puanı etkilemez; §30.8 için artırılabilir). */
  readonly contactsPerTechnique: number;
  /** Bir tekniğin bir olaydaki temas toplamı bu değerde 1'e doyar (en yüksek katkı sınırı, §24). */
  readonly techniqueSaturation: number;
  /** Profeksiyon: etkinleşen ev gösterge evi ise ve yıl yöneticisi gösterge gezegeni ise verilen puanlar (en çok 1). */
  readonly profection: { readonly house: number; readonly lord: number };
  /** §24 tarih güvenilirliği katsayıları. */
  readonly reliability: { readonly belge: number; readonly kesin: number; readonly yaklasik: number };
  /** Olay durumu eşikleri (olay katkısı 0–1). */
  readonly status: { readonly uyumlu: number; readonly zayif: number };
  readonly minEvents: number;
  /** §25 kademeli tarama. */
  readonly scan: {
    readonly coarseSeconds: number; readonly fineSeconds: number; readonly finestSeconds: number;
    readonly fineHalfWindowMinutes: number; readonly finestHalfWindowSeconds: number;
    readonly clusters: number; readonly clusterSeparationMinutes: number;
    /** Güven aralığı: tepedeki uyumun bu oranını koruyan bitişik bölge. */
    readonly intervalFraction: number;
    /** true ise genel tarama baştan 1 dakika adımla yapılır. */
    readonly fullMinute: boolean;
  };
  /** §24 karşılaştırma, §26 bağımsız doğrulama. */
  readonly validation: {
    /** Permütasyon sayısı (rastgele tarihli olay kümeleri). */
    readonly permutations: number;
    /** Her gerçek olay için üretilen rastgele tarih sayısı (permütasyonlar bu havuzdan çekilir). */
    readonly decoysPerEvent: number;
    readonly holdoutMinEvents: number;
    readonly holdoutFraction: number;
    readonly stabilityMinutes: number;
    readonly agreementMinutes: number;
    /**
     * Bu anlamlılığın altında "ayrım yapılamadı" ya da "ek olay gerekli". 95: rastgele olaylarla kör testte (24.11.2026)
     * 80 eşiğiyle 12 denemenin 1–2'si "aday var" çıktı.
     */
    readonly minSignificance: number;
    /** İkinci kümenin uyumu birincinin bu oranını geçerse "birden fazla güçlü aday". */
    readonly secondCloseFraction: number;
  };
};

export const DEFAULT_RECT_CONFIG: RectConfig = {
  version: 'rek-ayar-2',
  techniqueWeights: { solarArc: 0.3, secondary: 0.25, transit: 0.25, primaryDirections: 0.1, solarReturn: 0.05, profection: 0.05 },
  enabled: { solarArc: true, secondary: true, transit: true, primaryDirections: false, solarReturn: true, profection: true },
  orbs: { solarArc: 0.5, secondary: 0.5, progressedMoon: 1, transit: 1, primaryDirections: 0.25, solarReturn: 2 },
  aspectWeights: { conjunction: 1, opposition: 1, square: 0.8, trine: 0.6, sextile: 0.5, semiSquare: 0.4, sesquiquadrate: 0.4, quincunx: 0.3 },
  includeMinor: false,
  affinity: { angle: 1.5, planet: 1.5 },
  rulerTargetFactor: 0.5,
  jupiterTransitFactor: 0.5,
  contactsPerTechnique: 3,
  techniqueSaturation: 2.25,
  profection: { house: 0.7, lord: 0.3 },
  reliability: { belge: 1, kesin: 0.85, yaklasik: 0.4 },
  status: { uyumlu: 0.5, zayif: 0.2 },
  minEvents: 5,
  scan: {
    coarseSeconds: 300, fineSeconds: 60, finestSeconds: 15,
    fineHalfWindowMinutes: 10, finestHalfWindowSeconds: 60,
    clusters: 5, clusterSeparationMinutes: 10, intervalFraction: 0.9, fullMinute: false,
  },
  validation: {
    permutations: 100, decoysPerEvent: 20, holdoutMinEvents: 10, holdoutFraction: 0.2,
    stabilityMinutes: 15, agreementMinutes: 15, minSignificance: 95, secondCloseFraction: 0.95,
  },
};

type Issue = string;
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

function num(errors: Issue[], path: string, v: unknown, min: number, max: number, integer = false): void {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (integer && !Number.isInteger(v))) {
    errors.push(`${path}: ${min}–${max} arasında ${integer ? 'tam sayı' : 'sayı'} olmalı.`);
  }
}

/** Yapılandırmayı doğrular. Eksik alanlar varsayılandan tamamlanmaz: panel her zaman tam yapılandırma kaydeder. */
export function validateRectConfig(input: unknown): { ok: true; config: RectConfig } | { ok: false; errors: string[] } {
  const errors: Issue[] = [];
  if (!isObj(input)) return { ok: false, errors: ['Yapılandırma bir nesne olmalı.'] };
  const c = input as Record<string, unknown>;
  if (typeof c.version !== 'string' || !/^[a-z0-9.-]{1,40}$/.test(c.version)) errors.push('version: 1–40 karakter, küçük harf, rakam, nokta ya da tire.');

  const group = (name: string, keys: readonly string[], check: (path: string, v: unknown) => void) => {
    const g = c[name];
    if (!isObj(g)) return errors.push(`${name}: nesne olmalı.`);
    for (const k of keys) check(`${name}.${k}`, g[k]);
    for (const k of Object.keys(g)) if (!keys.includes(k)) errors.push(`${name}.${k}: bilinmeyen alan.`);
  };
  group('techniqueWeights', TECHNIQUES, (p, v) => num(errors, p, v, 0, 1));
  group('enabled', TECHNIQUES, (p, v) => { if (typeof v !== 'boolean') errors.push(`${p}: true/false olmalı.`); });
  group('orbs', ['solarArc', 'secondary', 'progressedMoon', 'transit', 'primaryDirections', 'solarReturn'], (p, v) => num(errors, p, v, 0.05, 5));
  group('aspectWeights', ASPECT_KEYS, (p, v) => num(errors, p, v, 0, 1));
  if (typeof c.includeMinor !== 'boolean') errors.push('includeMinor: true/false olmalı.');
  group('affinity', ['angle', 'planet'], (p, v) => num(errors, p, v, 1, 3));
  num(errors, 'rulerTargetFactor', c.rulerTargetFactor, 0, 1);
  num(errors, 'jupiterTransitFactor', c.jupiterTransitFactor, 0, 1);
  num(errors, 'contactsPerTechnique', c.contactsPerTechnique, 1, 50, true);
  num(errors, 'techniqueSaturation', c.techniqueSaturation, 0.5, 10);
  group('profection', ['house', 'lord'], (p, v) => num(errors, p, v, 0, 1));
  group('reliability', ['belge', 'kesin', 'yaklasik'], (p, v) => num(errors, p, v, 0, 1));
  group('status', ['uyumlu', 'zayif'], (p, v) => num(errors, p, v, 0, 1));
  num(errors, 'minEvents', c.minEvents, 5, 50, true);
  group('scan', ['coarseSeconds', 'fineSeconds', 'finestSeconds', 'fineHalfWindowMinutes', 'finestHalfWindowSeconds', 'clusters', 'clusterSeparationMinutes', 'intervalFraction', 'fullMinute'], (p, v) => {
    const k = p.slice(5);
    if (k === 'fullMinute') { if (typeof v !== 'boolean') errors.push(`${p}: true/false olmalı.`); return; }
    if (k === 'intervalFraction') return num(errors, p, v, 0.5, 0.99);
    if (k === 'coarseSeconds') return num(errors, p, v, 60, 900, true);
    if (k === 'fineSeconds') return num(errors, p, v, 15, 300, true);
    if (k === 'finestSeconds') return num(errors, p, v, 5, 60, true);
    if (k === 'clusters') return num(errors, p, v, 1, 10, true);
    return num(errors, p, v, 1, 120, true);
  });
  group('validation', ['permutations', 'decoysPerEvent', 'holdoutMinEvents', 'holdoutFraction', 'stabilityMinutes', 'agreementMinutes', 'minSignificance', 'secondCloseFraction'], (p, v) => {
    const k = p.slice(11);
    if (k === 'permutations') return num(errors, p, v, 20, 2000, true);
    if (k === 'decoysPerEvent') return num(errors, p, v, 5, 100, true);
    if (k === 'holdoutMinEvents') return num(errors, p, v, 6, 100, true);
    if (k === 'holdoutFraction') return num(errors, p, v, 0.1, 0.4);
    if (k === 'minSignificance') return num(errors, p, v, 50, 99);
    if (k === 'secondCloseFraction') return num(errors, p, v, 0.5, 1);
    return num(errors, p, v, 1, 120, true);
  });
  for (const k of Object.keys(c)) if (!(k in DEFAULT_RECT_CONFIG)) errors.push(`${k}: bilinmeyen alan.`);
  if (errors.length) return { ok: false, errors };

  const cfg = input as unknown as RectConfig;
  const s = cfg.scan;
  if (!(s.finestSeconds <= s.fineSeconds && s.fineSeconds <= s.coarseSeconds)) errors.push('scan: adımlar genel ≥ hassas ≥ ince olmalı.');
  if (cfg.status.zayif > cfg.status.uyumlu) errors.push('status: zayıf eşiği uyumlu eşiğinden büyük olamaz.');
  const active = TECHNIQUES.filter((t) => cfg.enabled[t] && t !== 'primaryDirections' && cfg.techniqueWeights[t] > 0);
  if (!active.length) errors.push('En az bir teknik etkin ve ağırlığı sıfırdan büyük olmalı.');
  return errors.length ? { ok: false, errors } : { ok: true, config: cfg };
}
