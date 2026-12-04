/**
 * Kullanıcıya gösterilen sürüm etiketi (denetçi gezinti bulgusu 3, 04.12.2026). Kayıt kimlikleri ("on-bilgi-taslak-4",
 * "taslak-5", "kosullar-2026-11-29-v3") onay kayıtlarında aynen kalır; ekranda "taslak" sözcüğü onaylı belge için yanlış
 * izlenim verdiğinden yalnız sürüm numarası gösterilir. Kopyası: mobile/src/legal/version-label.ts.
 */
export function versionLabel(id: string): string {
  const m = /(?:taslak-|-v)(\d+)$/u.exec(id);
  return m ? m[1]! : id;
}
