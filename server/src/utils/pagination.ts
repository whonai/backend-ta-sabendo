export type PaginationParams = {
  page: number;
  limit: number;
  skip: number;
};

export type PaginatedResult<T> = {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export function parsePaginationQuery(
  query: Record<string, unknown>,
  defaults: { limit?: number; maxLimit?: number } = {}
): PaginationParams {
  const maxLimit = defaults.maxLimit ?? 100;
  const defaultLimit = defaults.limit ?? 20;
  const page = Math.max(1, Math.floor(Number(query.page) || 1));
  const limit = Math.min(maxLimit, Math.max(1, Math.floor(Number(query.limit) || defaultLimit)));
  const skip = (page - 1) * limit;
  return { page, limit, skip };
}

export function paginateArray<T>(all: T[], params: PaginationParams): PaginatedResult<T> {
  const total = all.length;
  const items = all.slice(params.skip, params.skip + params.limit);
  return {
    items,
    page: params.page,
    limit: params.limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / params.limit)),
  };
}