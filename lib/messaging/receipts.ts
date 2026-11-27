import type { MessageDeliveryStatus, MessageReceiptItem } from '@/types/messaging';

export function computeMessageDeliveryStatus(
  senderId: string,
  receipts: Pick<MessageReceiptItem, 'userId' | 'deliveredAt' | 'readAt'>[],
  recipientCount: number,
  isOptimisticPending = false,
  isOptimisticFailed = false
): MessageDeliveryStatus {
  if (isOptimisticFailed) return 'failed';
  if (isOptimisticPending) return 'sending';

  const otherReceipts = receipts.filter((r) => r.userId !== senderId);
  if (recipientCount <= 0 || otherReceipts.length === 0) {
    return 'sent';
  }

  const readCount = otherReceipts.filter((r) => Boolean(r.readAt)).length;
  if (readCount >= recipientCount) {
    return 'read';
  }

  const deliveredCount = otherReceipts.filter((r) => Boolean(r.deliveredAt) || Boolean(r.readAt)).length;
  if (deliveredCount > 0) {
    return 'delivered';
  }

  return 'sent';
}
