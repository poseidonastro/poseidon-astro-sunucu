import type { Db } from '../db/types.ts';
import { HOUSE_SYSTEMS, type HouseSystem } from '../ephemeris/swiss.ts';
import type { RulerSystem } from './dignities.ts';
import type { NodeType } from './natal.ts';

/**
 * Hesaplama ayarları (K39-A, 22.11.2026): ev sistemi ve Ay düğümü hesap düzeyinde saklanır ve bütün astroloji
 * modüllerine aynı uygulanır. K41-3: yöneticilik sistemi (modern/geleneksel) de aynı yerde saklanır ve her yerde aynı uygulanır
 * (ücretsiz; varsayılan modern). Placidus dışı ev sistemleri Premium (K11): Premium yoksa kayıt korunur ama Placidus kullanılır.
 */
export type CalcSettings = { readonly houseSystem: HouseSystem; readonly node: NodeType; readonly rulerSystem: RulerSystem };
export type EffectiveSettings = CalcSettings & { readonly saved: CalcSettings; readonly houseLocked: boolean };

export const DEFAULT_SETTINGS: CalcSettings = { houseSystem: 'placidus', node: 'true', rulerSystem: 'modern' };

export async function savedSettings(db: Db, userId: string): Promise<CalcSettings> {
  const { rows } = await db.query<{ house_system: string; node_type: string; ruler_system: string }>('select house_system, node_type, ruler_system from users where id = $1', [userId]);
  const r = rows[0];
  if (!r) return DEFAULT_SETTINGS;
  return {
    houseSystem: r.house_system in HOUSE_SYSTEMS ? (r.house_system as HouseSystem) : 'placidus',
    node: r.node_type === 'mean' ? 'mean' : 'true',
    rulerSystem: r.ruler_system === 'traditional' ? 'traditional' : 'modern',
  };
}

export function effectiveSettings(saved: CalcSettings, premium: boolean): EffectiveSettings {
  const houseLocked = saved.houseSystem !== 'placidus' && !premium;
  return { houseSystem: houseLocked ? 'placidus' : saved.houseSystem, node: saved.node, rulerSystem: saved.rulerSystem, saved, houseLocked };
}

export async function saveSettings(db: Db, userId: string, s: Partial<CalcSettings>): Promise<void> {
  await db.query(
    `update users set house_system = coalesce($2, house_system), node_type = coalesce($3, node_type), ruler_system = coalesce($4, ruler_system), updated_at = now() where id = $1`,
    [userId, s.houseSystem ?? null, s.node ?? null, s.rulerSystem ?? null],
  );
}
