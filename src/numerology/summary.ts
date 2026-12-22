import { readFileSync } from 'node:fs';

import { z } from 'zod';

import { isEn, localized, runWithLocale } from '../i18n/locale.ts';
import { fitSummary, paragraphs, summaryWriter, type GenelOzet } from '../interpretation/astro/genel-ozet.ts';
import { reduce } from './calc.ts';
import { readEnOverlay, type NumerologyLibrary } from './content.ts';
import { entry, joinTr } from './reading.ts';

/**
 * Genel Özet · Numeroloji Merkezi (talimat: Tüm modüllerde Genel Özet standardı). Kurala dayalı, aynı istekte; ayrı yapay
 * zekâ isteği yok. Her menüde sayfadaki sayılar anlam düzeyinde bağlanır (sayının anahtar temaları, güçlü yanlar ve gelişim
 * eğilimi, katmanlar arası ilişki); sayfa cümleleri kopyalanmaz. Rakam serbesttir (sayı adları). Tek yorumlu sayfada özet
 * yazılmaz (ör. usta/karmik işaret bulunmayan Özel Sayılar). Yüzde, uyum puanı ve kesin hüküm yok.
 */
const File = z.object({ aciklama: z.string(), kaliplar: z.record(z.string().regex(/^[a-z0-9-]+$/), z.array(z.string().min(20)).min(1)) }).strict();
type Templates = Readonly<Record<string, readonly string[]>>;
/** İngilizce kalıplar content/en/numeroloji/genel-ozet.json'dan bindirilir (varyant sayıları aynı kalmalı: tohumlu seçim iki dilde aynı). */
export const loadNumerologySummaryTemplates = (file = new URL('../../content/numeroloji/genel-ozet.json', import.meta.url)): Templates => {
  const obj = JSON.parse(readFileSync(file, 'utf8')) as unknown;
  const tr = File.parse(obj).kaliplar;
  const en = readEnOverlay(file, obj);
  if (en === null) return tr;
  const e = File.parse(en).kaliplar;
  for (const [k, v] of Object.entries(tr)) if (e[k]?.length !== v.length) throw new Error(`İngilizce Genel Özet kalıbı ${k}: ${e[k]?.length} varyant, Türkçede ${v.length}`);
  return localized(tr, e);
};

const lower = (s: string) => s.charAt(0).toLocaleLowerCase(isEn() ? 'en-US' : 'tr-TR') + s.slice(1);
/** Tohum Türkçe değerden kurulur: İngilizcede aynı varyantlar seçilir. */
const trSeed = <T,>(fn: () => T): T => runWithLocale('tr', fn);

export function numerologySummaries(lib: NumerologyLibrary, T: Templates = loadNumerologySummaryTemplates()) {
  const writer = (seed: readonly string[]) => {
    const w = summaryWriter(['numeroloji', ...seed]);
    const used = new Map<string, Set<number>>();
    const say = (k: string, vars: Record<string, string | number> = {}) => {
      const v = T[k];
      if (!v) throw new Error(`Genel Özet kalıbı yok: ${k}`);
      const u = used.get(k) ?? new Set<number>();
      const start = v.indexOf(w.pick(v));
      let ix = start;
      for (let i = 0; i < v.length; i++) { const c = (start + i) % v.length; if (!u.has(c)) { ix = c; break; } }
      u.add(ix); used.set(k, u);
      return w.fill(v[ix]!, Object.fromEntries(Object.entries(vars).map(([a, b]) => [a, String(b)])));
    };
    const done = (groups: Array<Array<string | null>>): GenelOzet | null => {
      const ps = paragraphs(...fitSummary(groups, []));
      return ps.length >= 2 ? { paragraflar: ps } : null;
    };
    return { say, done };
  };
  /** Sayının ilk iki anahtar teması ("araştırma ve içe dönüş"). */
  const tema = (n: number) => joinTr(entry(lib, n).anahtar.slice(0, 2));
  const tema3 = (n: number) => entry(lib, n).anahtar[2] ?? entry(lib, n).anahtar.at(-1)!;
  const guclu = (n: number) => joinTr(entry(lib, n).guclu.slice(0, 2).map(lower));
  const gelisim = (n: number) => lower(entry(lib, n).gelisim[0]!);
  const same = (a: number, b: number) => reduce(a, false) === reduce(b, false);
  /** Karmik ad "13/4 · Disiplin ve emek" → düzyazıda etiket ("13/4") ve tema ("disiplin ve emek"); orta noktalı etiket metne gömülmez. */
  const karmikVars = (ad: string) => {
    const [etiket, konu] = ad.split(' · ');
    return { karmik: etiket!, karmikTema: lower(konu ?? etiket!) };
  };

  return {
    /** 1 · Yaşam Yolu Analizi. */
    yasamYolu(n: number, master: boolean, karmikAd: string | null, minor = false): GenelOzet | null {
      // Karmik ad tohuma girer: İngilizce adın Türkçesi bulunur (aynı varyant seçimi)
      const kSeed = karmikAd && isEn() ? (Object.entries(lib.karmic).find(([, k]) => k.ad === karmikAd)?.[0] ?? null) : null;
      const { say, done } = writer(['yy', String(n), (kSeed ? trSeed(() => lib.karmic[kSeed]!.ad) : karmikAd) ?? '']);
      return done([
        [say('yy-ana', { n, tema: tema(n) }), master ? say('yy-usta', { n }) : null, karmikAd ? say('yy-karmik', karmikVars(karmikAd)) : null],
        [say('yy-denge', { guclu: guclu(n), gelisim: gelisim(n) }),
          entry(lib, n).guclu[2] && entry(lib, n).gelisim[1] ? say('yy-ek', { n, guclu3: lower(entry(lib, n).guclu[2]!), gelisim2: lower(entry(lib, n).gelisim[1]!) }) : null,
          // 18 yaş altında iş yaşamı yerine okul ve oyun (denetim 06.12.2026-2, bulgu 2)
          minor ? say('yy-alanlar-cocuk', { n, iliski: entry(lib, n).iliskiTema, is: entry(lib, n).isTemaCocuk }) : say('yy-alanlar', { n, iliski: entry(lib, n).iliskiTema, is: entry(lib, n).isTema })],
        [say('yy-kapanis', { n, tema2: tema3(n) })],
      ]);
    },

    /** 2 · İsim ve Kader Analizi (doğum adı; güncel ad varsa ek katman). */
    isim(o: { readonly ifade: number; readonly ruh: number | null; readonly kisilik: number | null; readonly guncel: number | null }): GenelOzet | null {
      const { say, done } = writer(['isim', String(o.ifade), String(o.ruh), String(o.kisilik), String(o.guncel)]);
      const icDis = o.ruh !== null && o.kisilik !== null ? say('isim-ic-dis', { s: o.ruh, p: o.kisilik }) : null;
      const guncel = o.guncel === null ? null
        : o.guncel === o.ifade ? say('isim-guncel-ayni', { n: o.ifade })
          : say('isim-guncel-farkli', { g: o.guncel, temaG: tema(o.guncel) });
      return done([
        [say('isim-ana', { n: o.ifade, tema: tema(o.ifade) }), say('isim-denge', { guclu: guclu(o.ifade), gelisim: gelisim(o.ifade) })],
        [icDis, guncel],
        [say('isim-kapanis', { n: o.ifade })],
      ]);
    },

    /** 3 · Ruh Arzusu ve Kişilik ("Ruh ve kişilik dengesi" bölümünün yerine). */
    ruh(o: { readonly ruh: number; readonly kisilik: number; readonly ifade: number }): GenelOzet | null {
      const { say, done } = writer(['ruh', String(o.ruh), String(o.kisilik), String(o.ifade)]);
      const ifadeS = same(o.ifade, o.ruh) || same(o.ifade, o.kisilik) ? null : say('ruh-ifade', { e: o.ifade, temaE: tema(o.ifade) });
      return done([
        [say('ruh-ic', { s: o.ruh, temaS: tema(o.ruh) }), same(o.ruh, o.kisilik) ? null : say('ruh-dis', { p: o.kisilik, temaP: tema(o.kisilik) })],
        [say(same(o.ruh, o.kisilik) ? 'ruh-ayni' : 'ruh-farkli', { s: o.ruh, p: o.kisilik }), say('ruh-guclu', { gucluS: guclu(o.ruh), gelisimP: gelisim(o.kisilik) }), ifadeS],
        [say('ruh-kapanis', { s: o.ruh, p: o.kisilik })],
      ]);
    },

    /** 4 · Kişisel Yıl, Ay ve Gün. */
    donem(o: { readonly yil: number; readonly py: number; readonly pm: number; readonly pd: number; readonly next: number }): GenelOzet | null {
      const { say, done } = writer(['donem', String(o.yil), String(o.py), String(o.pm), String(o.pd)]);
      const adim = reduce(o.py, false);
      const dongu = adim === 1 ? say('donem-dongu-bas', { yil: o.yil }) : adim === 9 ? say('donem-dongu-son', { yil: o.yil }) : say('donem-dongu-orta', { adim });
      const ay = o.pm === o.py ? null : say('donem-ay', { pm: o.pm, temaM: tema(o.pm) });
      const gun = o.pd === o.py || o.pd === o.pm ? null : say('donem-gun', { pd: o.pd, temaD: tema(o.pd) });
      return done([
        [say('donem-yil', { yil: o.yil, py: o.py, tema: tema(o.py) }), ay, gun],
        [dongu, say('donem-sonraki', { yilSonraki: o.yil + 1, next: o.next, temaN: tema(o.next) })],
        [say('donem-kapanis', { py: o.py })],
      ]);
    },

    /** 5 · İlişki Numerolojisi. */
    /** turTr: tohum için Türkçe tür adı (İngilizcede tur cümle içi ifadedir: "a romantic relationship"). */
    iliski(o: { readonly e1: string; readonly e2: string; readonly a: number; readonly b: number; readonly tur: string; readonly turTr?: string }): GenelOzet | null {
      const { say, done } = writer(['iliski', String(o.a), String(o.b), o.turTr ?? o.tur]);
      const ayni = o.a === o.b;
      return done([
        ayni ? [say('iliski-ikisi', { e1: o.e1, e2: o.e2, a: o.a, temaA: tema(o.a) })] : [say('iliski-kisiler', { e1: o.e1, a: o.a, temaA: tema(o.a) }), say('iliski-kisi2', { e2: o.e2, b: o.b, temaB: tema(o.b) })],
        [say(ayni ? 'iliski-ayni' : 'iliski-farkli', { tur: o.tur, a: o.a, b: o.b }),
          say('iliski-guclu', { gA: lower(entry(lib, o.a).guclu[0]!), gB: lower(entry(lib, o.b).guclu[ayni ? 1 : 0]!) }),
          ayni ? say('iliski-ayni-gelisim', { gelA: gelisim(o.a) }) : say('iliski-gelisim', { a: o.a, b: o.b, gelA: gelisim(o.a), gelB: gelisim(o.b) })],
        [say('iliski-kapanis', { a: o.a, b: o.b })],
      ]);
    },

    /** 6 · Yaşam Döngüleri (dört zirve, dört zorluk): içinde bulunulan dönem, sıradaki dönem, zirvelerin yayı. */
    donguler(o: { readonly donemler: ReadonlyArray<{ readonly no: number; readonly yilBaslangic: number; readonly yilBitis: number | null; readonly zirve: number; readonly zorluk: number }>; readonly yil: number }): GenelOzet | null {
      const ds = o.donemler;
      if (ds.length < 2) return null;
      const cur = ds.find((d) => d.yilBaslangic <= o.yil && (d.yilBitis === null || o.yil <= d.yilBitis)) ?? ds[0]!;
      const next = ds.find((d) => d.no === cur.no + 1);
      const { say, done } = writer(['dongu', String(o.yil), ...ds.map((d) => `${d.zirve}/${d.zorluk}`)]);
      const sonraki = next ? say('dongu-sonraki', { yil: next.yilBaslangic, no2: next.no, z2: next.zirve, temaZ2: tema(next.zirve) }) : say('dongu-son', { z: cur.zirve });
      return done([
        [say('dongu-simdi', { no: cur.no, z: cur.zirve, temaZ: tema(cur.zirve) }), say('dongu-zorluk', { c: cur.zorluk })],
        [sonraki, say('dongu-yay', { z1: ds[0]!.zirve, z4: ds.at(-1)!.zirve })],
        [say('dongu-kapanis', { z: cur.zirve })],
      ]);
    },

    /** 7 · Doğum Sayı Matrisi: en sık rakam ve eksik rakamlar. */
    matris(o: { readonly sayilar: Readonly<Record<string, number>>; readonly eksik: readonly number[]; readonly seed: string }): GenelOzet | null {
      const { say, done } = writer(['matris', o.seed]);
      const reps = Object.entries(o.sayilar).map(([k, c]) => [Number(k), c] as const).filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1] || a[0] - b[0]);
      const t = reps[0]?.[0] ?? null;
      const t2 = reps[1]?.[0] ?? null;
      const cesit = Object.values(o.sayilar).filter((c) => c > 0).length;
      const e = o.eksik.find((x) => x !== t) ?? o.eksik[0];
      return done([
        [t !== null ? say('matris-tekrar', { t, temaT: tema(t) }) : say('matris-tekrar-yok'), t2 !== null ? say('matris-tekrar-iki', { t2, temaT2: tema(t2) }) : null, say(cesit <= 4 ? 'matris-dar' : 'matris-genis', { cesit: isEn() ? (cesit === 1 ? 'a single value' : `${cesit} different values`) : cesit })],
        [o.eksik.length && e !== undefined ? say('matris-eksik', { eksik: joinTr(o.eksik.map(String)), e, temaE: tema(e) }) : say('matris-eksik-yok')],
        [t !== null ? say('matris-kapanis', { t }) : say('matris-kapanis-genel')],
      ]);
    },

    /** 8 · Usta ve Karmik Sayılar: en az iki işaret varsa. */
    /** kaynakTr: tohum için Türkçe kaynak adı (İngilizcede kaynak İngilizcedir). */
    ozel(o: { readonly usta: ReadonlyArray<{ readonly kaynak: string; readonly kaynakTr?: string; readonly sayi: number }>; readonly karmik: ReadonlyArray<{ readonly kaynak: string; readonly kaynakTr?: string; readonly sayi: number; readonly ad: string }> }): GenelOzet | null {
      if (o.usta.length + o.karmik.length < 2) return null;
      const { say, done } = writer(['ozel', ...o.usta.map((u) => `${u.kaynakTr ?? u.kaynak}${u.sayi}`), ...o.karmik.map((k) => `${k.kaynakTr ?? k.kaynak}${k.sayi}`)]);
      return done([
        [...o.usta.map((u) => say('ozel-usta', { kaynak: u.kaynak, n: u.sayi, tema: tema(u.sayi) })), ...o.karmik.map((k) => say('ozel-karmik', { kaynak: k.kaynak, ...karmikVars(k.ad) }))],
        [o.usta.length && o.karmik.length ? say('ozel-bag') : null],
        [say('ozel-kapanis')],
      ]);
    },

    /** 9 · Özel Tarih Analizi: evrensel gün ile kişisel gün (Premium; ikisi birlikte). */
    /** tarih: tohum (GG.AA.YYYY); tarihYazi: metindeki tarih (İngilizcede "24 December 2026"; yoksa tarih). */
    tarih(o: { readonly tarih: string; readonly tarihYazi?: string; readonly u: number; readonly pd: number }): GenelOzet | null {
      const { say, done } = writer(['tarih', o.tarih, String(o.u), String(o.pd)]);
      const ayni = o.u === o.pd;
      return done([
        [say('tarih-evrensel', { tarih: o.tarihYazi ?? o.tarih, u: o.u, temaU: tema(o.u) }), ayni ? say('tarih-kisisel-ayni', { pd: o.pd }) : say('tarih-kisisel', { pd: o.pd, temaP: tema(o.pd) })],
        [say(ayni ? 'tarih-ayni' : 'tarih-farkli', { u: o.u, pd: o.pd })],
        [ayni ? say('tarih-kapanis-ayni', { pd: o.pd, tema3: tema3(o.pd) }) : say('tarih-kapanis', { u: o.u, pd: o.pd })],
      ]);
    },
  };
}
export type NumerologySummaries = ReturnType<typeof numerologySummaries>;
