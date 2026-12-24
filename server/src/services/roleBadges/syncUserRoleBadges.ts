import UserModel from '../../models/user';
import { mapUnlockedRoleBadgesForApi } from './roleBadgeCatalog';
import { evaluateUserBadges } from './evaluateUserBadges';
import { loadRoleBadgeEvaluationContext } from './roleBadgeEvaluationContext';

export type UnlockedRoleBadgeApiRow = ReturnType<typeof mapUnlockedRoleBadgesForApi>[number];

export async function syncUserRoleBadges(userId: string): Promise<UnlockedRoleBadgeApiRow[]> {
  const context = await loadRoleBadgeEvaluationContext(userId);
  const unlockedIds = evaluateUserBadges(context);

  await UserModel.updateOne(
    { id: userId },
    { $set: { unlockedRoleBadgeIds: unlockedIds } }
  );

  return mapUnlockedRoleBadgesForApi(unlockedIds);
}