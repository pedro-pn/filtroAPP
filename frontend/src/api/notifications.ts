import { apiClient } from './client';

export type NotificationKind = 'PROJECT_CREATED' | 'PROJECT_RECEIVED' | 'PROJECT_READY'
  | 'REPORT_PENDING' | 'REPORT_RETURNED' | 'PROPOSAL_RECEIVED' | 'EXECUTION_WITHOUT_REPORT_OPERATOR'
  | 'SYNC_FAILED' | 'BACKUP_FAILED' | 'ALLOCATION_REVIEW_ABSENCE_MISSING' | 'PROJECT_CRM_COMMERCIAL_STATUS'
  | 'MAINTENANCE_EDIT_PENDING' | 'MAINTENANCE_EDIT_DECIDED';

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  description: string;
  href: string;
  createdAt: string;
  readAt: string | null;
}

export interface NotificationPage {
  items: AppNotification[];
  criticalItems: AppNotification[];
  unreadCount: number;
  snapshotAt: string;
  nextCursor: string | null;
}

export async function listNotifications(filter: 'all' | 'unread', cursor?: string, signal?: AbortSignal) {
  return (await apiClient.get<NotificationPage>('/notifications', { params: { filter, cursor }, signal })).data;
}

export async function markNotificationRead(id: string) {
  await apiClient.post(`/notifications/${encodeURIComponent(id)}/read`);
}

export async function deleteNotification(id: string) {
  await apiClient.delete(`/notifications/${encodeURIComponent(id)}`);
}

export async function markAllNotificationsRead(before: string) {
  await apiClient.post('/notifications/read-all', { before });
}
