import type { FilterQuery } from 'mongoose';

/** Usuários “ativos” no admin — contas legadas sem `isActive` contam como ativas. */
export const ADMIN_ACTIVE_USERS_FILTER: FilterQuery<Record<string, unknown>> = {
  $or: [{ isActive: true }, { isActive: { $exists: false } }],
};