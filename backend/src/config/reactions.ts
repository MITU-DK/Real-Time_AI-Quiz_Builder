// The five emoji a player can send to the host screen.
export const ALLOWED_REACTIONS = ['👍', '😂', '😮', '🔥', '👏'] as const;
export type Reaction = typeof ALLOWED_REACTIONS[number];

export const isReaction = (value: unknown): value is Reaction =>
  typeof value === 'string' && (ALLOWED_REACTIONS as readonly string[]).includes(value);
