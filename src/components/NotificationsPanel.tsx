import { Bell, CheckCheck, ExternalLink } from 'lucide-react';
import { apiFetch } from '../api';
import type { Language, NotificationItem } from '../types';

interface NotificationsPanelProps {
  lang: Language;
  notifications: NotificationItem[];
  onRefresh: () => void;
  onNavigateEntity: (entityType: string | null, entityId: number | null) => void;
}

export function NotificationsPanel({ lang, notifications, onRefresh, onNavigateEntity }: NotificationsPanelProps) {
  const handleMarkRead = async (id: number) => {
    await apiFetch(`/api/notifications/${id}/read`, { method: 'PATCH' });
    onRefresh();
  };

  const handleMarkAllRead = async () => {
    await apiFetch(`/api/notifications/read-all`, { method: 'POST' });
    onRefresh();
  };

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <div className="bg-white border border-slate-200 rounded-lg">
      <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#0F2744]">
            {lang === 'ar' ? 'مركز الإشعارات الموحد' : 'Unified Notification Center'}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {lang === 'ar'
              ? `لديك ${unreadCount} إشعار(ات) غير مقروءة`
              : `${unreadCount} unread notification(s)`}
          </p>
        </div>
        {unreadCount > 0 && (
          <button
            type="button"
            onClick={handleMarkAllRead}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0F2744] bg-slate-100 hover:bg-slate-200 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <CheckCheck className="w-4 h-4" />
            <span>{lang === 'ar' ? 'تحديد الكل كمقروء' : 'Mark all as read'}</span>
          </button>
        )}
      </div>

      {notifications.length === 0 ? (
        <div className="p-12 text-center">
          <Bell className="w-8 h-8 text-slate-300 mx-auto mb-3" />
          <p className="text-sm font-medium text-slate-700">
            {lang === 'ar' ? 'لا توجد إشعارات حالياً' : 'No notifications yet'}
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-200">
          {notifications.map((n) => (
            <div
              key={n.id}
              className={`px-6 py-4 flex items-start justify-between gap-4 transition-colors ${
                n.is_read ? 'bg-white' : 'bg-slate-50/90'
              }`}
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono-num">{n.created_at}</span>
                  <span aria-hidden="true">·</span>
                  <span className={n.is_read ? 'text-slate-500' : 'text-amber-700 font-semibold'}>
                    {n.is_read
                      ? (lang === 'ar' ? 'مقروء' : 'Read')
                      : (lang === 'ar' ? 'جديد' : 'Unread')}
                  </span>
                </div>
                <h3 className="text-sm font-bold text-slate-900">
                  {lang === 'ar' ? n.title_ar : n.title_en}
                </h3>
                <p className="text-sm text-slate-600">
                  {lang === 'ar' ? n.body_ar : n.body_en}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {n.related_entity_type && n.related_entity_id && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!n.is_read) void handleMarkRead(n.id);
                      onNavigateEntity(n.related_entity_type, n.related_entity_id);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F2744] border border-slate-300 hover:bg-slate-100 rounded-md whitespace-nowrap"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'عرض' : 'Open'}</span>
                  </button>
                )}
                {!n.is_read && (
                  <button
                    type="button"
                    onClick={() => void handleMarkRead(n.id)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100 rounded-md whitespace-nowrap"
                  >
                    {lang === 'ar' ? 'تمت القراءة' : 'Mark read'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
