// 统一入口：接受 V1（地图内嵌）或 V2（实体引用），先迁移再校验 V2。
import type { ValidationResult } from './types';
import { migrateWorld } from './migrate';
import { validateWorldV2 } from './validateV2';

export function validateWorld(input: unknown): ValidationResult {
  const { world, migrated, warnings } = migrateWorld(input);
  const result = validateWorldV2(world);
  if (migrated) {
    result.warnings.unshift({
      path: 'version',
      msg: '数据已从 V1 迁移为 V2：怪物/物品/NPC 改为全局定义 + 地图引用，玩家数据移出地图',
      severity: 'warning',
    });
  }
  for (const w of warnings) {
    result.warnings.unshift({ path: 'migrate', msg: w, severity: 'warning' });
  }
  return result;
}
