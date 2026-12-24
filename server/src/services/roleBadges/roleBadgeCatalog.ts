export type RoleBadgeDefinition = {
  id: string;
  name: string;
  description: string;
  icon: string;
};

export const ROLE_BADGE_SEM_VIDA_SOCIAL_ID = 'sem-vida-social' as const;
export const ROLE_BADGE_BATERIA_SOCIAL_5_ID = 'bateria-social-5' as const;
export const ROLE_BADGE_CACADOR_0800_ID = 'cacador-0800' as const;
export const ROLE_BADGE_TO_DURO_NA_RUA_ID = 'to-duro-na-rua' as const;
export const ROLE_BADGE_SO_PELO_OPEN_BAR_ID = 'so-pelo-open-bar' as const;
export const ROLE_BADGE_PERTO_DE_CASA_ID = 'perto-de-casa' as const;

export const ROLE_BADGE_CATALOG: RoleBadgeDefinition[] = [
  {
    id: ROLE_BADGE_SEM_VIDA_SOCIAL_ID,
    name: 'Sem vida social',
    description: 'Cinco ou mais rolês em “Tô de olho” e nenhum “Eu vou” confirmado.',
    icon: '🫣',
  },
  {
    id: ROLE_BADGE_BATERIA_SOCIAL_5_ID,
    name: 'Bateria social',
    description: 'Confirmou presença em pelo menos cinco rolês.',
    icon: '🔋',
  },
  {
    id: ROLE_BADGE_CACADOR_0800_ID,
    name: 'Caçador do 08:00',
    description: 'Marcou “Eu vou” em rolê com início até às 08h59.',
    icon: '☀️',
  },
  {
    id: ROLE_BADGE_TO_DURO_NA_RUA_ID,
    name: 'Tô duro na rua',
    description: 'Terceiro “Eu vou” em eventos gratuitos.',
    icon: '🪙',
  },
  {
    id: ROLE_BADGE_SO_PELO_OPEN_BAR_ID,
    name: 'Só pelo open bar',
    description: 'Interesse ou presença em rolê que menciona open bar.',
    icon: '🍹',
  },
  {
    id: ROLE_BADGE_PERTO_DE_CASA_ID,
    name: 'Perto de casa',
    description: 'Confirmou rolê no mesmo bairro cadastrado no seu perfil.',
    icon: '🏠',
  },
];

const catalogById = new Map(ROLE_BADGE_CATALOG.map((badge) => [badge.id, badge]));

export function getRoleBadgeDefinition(badgeId: string): RoleBadgeDefinition | undefined {
  return catalogById.get(badgeId);
}

export function mapUnlockedRoleBadgesForApi(unlockedIds: string[]) {
  const unique = [...new Set(unlockedIds)];
  return unique
    .map((id) => {
      const def = getRoleBadgeDefinition(id);
      if (!def) return null;
      return {
        id: def.id,
        name: def.name,
        description: def.description,
        icon: def.icon,
        unlocked: true as const,
      };
    })
    .filter((row): row is NonNullable<typeof row> => row != null);
}