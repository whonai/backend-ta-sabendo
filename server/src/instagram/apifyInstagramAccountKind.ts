function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
}

function readOwnerFromRows(
  rawRows: Record<string, unknown>[],
  username: string
): Record<string, unknown> | null {
  for (const row of rawRows) {
    const owner = asRecord(row.owner) ?? asRecord(row.parent) ?? row;
    const rowUser = String(owner.username ?? owner.ownerUsername ?? row.ownerUsername ?? '')
      .replace(/^@/, '')
      .toLowerCase();
    if (rowUser && rowUser !== username) continue;
    return owner;
  }
  return null;
}

/** Conta do próprio bar/casa (cadastro de @ faz sentido). Agregador/divulgador → false. */
export function isLikelyEstablishmentInstagramAccount(
  rawRows: Record<string, unknown>[],
  username: string
): boolean {
  const owner = readOwnerFromRows(rawRows, username.replace(/^@/, '').toLowerCase());
  if (!owner) return false;

  if (owner.isBusinessAccount === true || owner.isBusiness === true) return true;

  const category = String(owner.categoryName ?? owner.businessCategoryName ?? '').toLowerCase();
  if (category.includes('business') || category.includes('restaurant') || category.includes('bar')) {
    return true;
  }

  const hasBusinessAddress = Boolean(
    owner.businessAddress ||
      owner.businessAddressJson ||
      owner.businessAddressStreet ||
      asRecord(owner.businessAddress)
  );
  if (hasBusinessAddress) return true;

  return false;
}