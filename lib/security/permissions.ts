import type { MemberRole } from '@/types/messaging';

export function canManageGroupMembers(actorRole: MemberRole | null | undefined): boolean {
  return actorRole === 'owner' || actorRole === 'admin';
}

export function canRemoveMember(
  actorId: string,
  actorRole: MemberRole | null | undefined,
  targetId: string,
  targetRole: MemberRole
): boolean {
  if (actorId === targetId) return true; // Leaving group
  if (!canManageGroupMembers(actorRole)) return false;
  if (targetRole === 'owner') return false;
  if (actorRole === 'admin' && targetRole === 'admin') return false;
  return true;
}

export function canChangeMemberRole(
  actorRole: MemberRole | null | undefined,
  targetRole: MemberRole,
  nextRole: MemberRole
): boolean {
  if (actorRole !== 'owner') return false;
  if (targetRole === 'owner' || nextRole === 'owner') return false;
  return true;
}

export function canEditMessage(actorId: string, senderId: string, deletedAt: string | null): boolean {
  return actorId === senderId && !deletedAt;
}

export function canDeleteMessage(actorId: string, senderId: string, deletedAt: string | null): boolean {
  return actorId === senderId && !deletedAt;
}

export function canSendMessageToDirectConversation(isBlockedEitherWay: boolean): boolean {
  return !isBlockedEitherWay;
}
