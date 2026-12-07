/** Usuários “ativos” no admin — contas legadas sem `isActive` contam como ativas. */
export const ADMIN_ACTIVE_USERS_FILTER = {
  $or: [{ isActive: true }, { isActive: { $exists: false } }],
} as const;