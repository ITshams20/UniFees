import {
  ArrowLeftRight,
  CheckCircle2,
  Download,
  Headphones,
  Lock,
  Paperclip,
  Plus,
  RotateCcw,
  Search,
  Send,
  Star,
  UserPlus,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import { apiFetch, downloadAuthenticatedFile } from '../api';
import type {
  AuthUser,
  Language,
  SupportDepartment,
  SupportMessage,
  SupportTicket,
} from '../types';
import { StatusText } from './PortalEmblem';

interface SupportCenterProps {
  lang: Language;
  user: AuthUser;
  departments: SupportDepartment[];
  initialTicketId?: number | null;
  onRefreshCounts: () => void;
}

export function SupportCenter({
  lang,
  user,
  departments,
  initialTicketId,
  onRefreshCounts,
}: SupportCenterProps) {
  const isStudent = user.role === 'student';
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(initialTicketId || null);
  const [detail, setDetail] = useState<{
    ticket: SupportTicket;
    messages: SupportMessage[];
    staffList: Array<{ id: number; full_name_ar: string; full_name_en: string; role: string; department_code: string | null }>;
  } | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [deptFilter, setDeptFilter] = useState('all');

  // New Ticket Form (Student)
  const [showNewForm, setShowNewForm] = useState(false);
  const [newDept, setNewDept] = useState('registration');
  const [newPriority, setNewPriority] = useState('normal');
  const [newAppRef, setNewAppRef] = useState('');
  const [newSubject, setNewSubject] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newFile, setNewFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);

  // Reply state
  const [replyText, setReplyText] = useState('');
  const [replyFile, setReplyFile] = useState<File | null>(null);
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [sending, setSending] = useState(false);

  // Transfer & Rating
  const [transferDept, setTransferDept] = useState('finance');
  const [transferNote, setTransferNote] = useState('');
  const [showTransfer, setShowTransfer] = useState(false);
  const [ratingVal, setRatingVal] = useState(5);
  const [ratingComment, setRatingComment] = useState('');
  const [error, setError] = useState('');

  const loadTickets = () => {
    const qs = new URLSearchParams();
    if (statusFilter !== 'all') qs.set('status', statusFilter);
    if (deptFilter !== 'all') qs.set('department', deptFilter);
    if (search.trim()) qs.set('search', search.trim());

    apiFetch<{ tickets: SupportTicket[] }>(`/api/tickets?${qs.toString()}`)
      .then((res) => {
        setTickets(res.tickets);
        if (!selectedId && res.tickets.length > 0 && !showNewForm) {
          setSelectedId(res.tickets[0].id);
        }
      })
      .catch(() => {});
  };

  const loadDetail = (id: number) => {
    apiFetch<{
      ticket: SupportTicket;
      messages: SupportMessage[];
      staffList: Array<{ id: number; full_name_ar: string; full_name_en: string; role: string; department_code: string | null }>;
    }>(`/api/tickets/${id}`)
      .then((res) => {
        setDetail(res);
        onRefreshCounts();
      })
      .catch((err) => setError(err.message));
  };

  useEffect(() => {
    loadTickets();
  }, [statusFilter, deptFilter, search]);

  useEffect(() => {
    if (initialTicketId) {
      setSelectedId(initialTicketId);
      setShowNewForm(false);
    }
  }, [initialTicketId]);

  useEffect(() => {
    if (selectedId) loadDetail(selectedId);
  }, [selectedId]);

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setCreating(true);
    try {
      const form = new FormData();
      form.append('department_code', newDept);
      form.append('priority', newPriority);
      form.append('subject', newSubject);
      form.append('description', newDesc);
      if (newAppRef.trim()) form.append('related_application_ref', newAppRef.trim());
      if (newFile) form.append('attachment', newFile);

      const res = await apiFetch<{ ticketId: number }>('/api/tickets', {
        method: 'POST',
        body: form,
      });

      setShowNewForm(false);
      setNewSubject('');
      setNewDesc('');
      setNewAppRef('');
      setNewFile(null);
      loadTickets();
      setSelectedId(res.ticketId);
      onRefreshCounts();
    } catch (err: any) {
      setError(err.message || 'Failed to create ticket');
    } finally {
      setCreating(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId || (!replyText.trim() && !replyFile)) return;
    setError('');
    setSending(true);
    try {
      const form = new FormData();
      form.append('message_text', replyText);
      if (isInternalNote && !isStudent) form.append('is_internal_note', 'true');
      if (replyFile) form.append('attachment', replyFile);

      await apiFetch(`/api/tickets/${selectedId}/messages`, {
        method: 'POST',
        body: form,
      });

      setReplyText('');
      setReplyFile(null);
      setIsInternalNote(false);
      loadDetail(selectedId);
      loadTickets();
    } catch (err: any) {
      setError(err.message || 'Failed to send message');
    } finally {
      setSending(false);
    }
  };

  const handleAssignSelf = async () => {
    if (!selectedId) return;
    await apiFetch(`/api/tickets/${selectedId}/assign`, { method: 'POST', body: JSON.stringify({}) });
    loadDetail(selectedId);
    loadTickets();
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    await apiFetch(`/api/tickets/${selectedId}/transfer`, {
      method: 'POST',
      body: JSON.stringify({ to_department: transferDept, note: transferNote }),
    });
    setShowTransfer(false);
    setTransferNote('');
    loadDetail(selectedId);
    loadTickets();
  };

  const handleStatusChange = async (status: 'resolved' | 'in_progress') => {
    if (!selectedId) return;
    await apiFetch(`/api/tickets/${selectedId}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    loadDetail(selectedId);
    loadTickets();
  };

  const handleRateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedId) return;
    await apiFetch(`/api/tickets/${selectedId}/rate`, {
      method: 'POST',
      body: JSON.stringify({ rating: ratingVal, comment: ratingComment }),
    });
    setRatingComment('');
    loadDetail(selectedId);
    loadTickets();
  };

  const transcript = (() => {
    if (!detail?.ticket.chatbot_transcript_json) return [];
    try {
      return JSON.parse(detail.ticket.chatbot_transcript_json) as Array<{ sender: string; text: string }>;
    } catch {
      return [];
    }
  })();

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold text-[#0F2744]">
            {isStudent
              ? (lang === 'ar' ? 'التواصل الرسمي مع موظفي الجامعة' : 'Official Employee Support Center')
              : (lang === 'ar' ? 'صندوق الوارد لدعم الطلبة' : 'Employee Support Inbox')}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {lang === 'ar'
              ? 'مراسلات داخلية رسمية ومؤرشفة عبر حسابات UniFees دون استخدام تطبيقات شخصية خارجية.'
              : 'Official internal portal messaging without personal phone or external social apps.'}
          </p>
        </div>

        {isStudent && (
          <button
            type="button"
            onClick={() => {
              setShowNewForm(true);
              setError('');
            }}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#0F2744] hover:bg-[#173861] rounded-md whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'ar' ? 'التحدث مع موظف (تذكرة جديدة)' : 'Talk to an Employee (New Ticket)'}</span>
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-3 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-slate-400 absolute top-2.5 start-3" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={lang === 'ar' ? 'بحث برقم التذكرة، الموضوع، أو اسم الطالب...' : 'Search ticket #, subject, student...'}
            className="w-full ps-9 pe-3 py-1.5 text-xs border border-slate-300 rounded-md"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-1.5 text-xs border border-slate-300 rounded-md"
        >
          <option value="all">{lang === 'ar' ? 'كل الحالات' : 'All Statuses'}</option>
          <option value="waiting">{lang === 'ar' ? 'بانتظار الرد' : 'Waiting'}</option>
          <option value="assigned">{lang === 'ar' ? 'مُسندة' : 'Assigned'}</option>
          <option value="in_progress">{lang === 'ar' ? 'قيد المعالجة' : 'In Progress'}</option>
          <option value="resolved">{lang === 'ar' ? 'محلولة / مغلقة' : 'Resolved'}</option>
        </select>
        {!isStudent && (
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-3 py-1.5 text-xs border border-slate-300 rounded-md"
          >
            <option value="all">{lang === 'ar' ? 'كل الأقسام' : 'All Departments'}</option>
            {departments.map((d) => (
              <option key={d.code} value={d.code}>
                {lang === 'ar' ? d.name_ar : d.name_en}
              </option>
            ))}
          </select>
        )}
      </div>

      {/* Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Conversation List */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg divide-y divide-slate-200 max-h-[640px] overflow-y-auto">
          {tickets.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              <Headphones className="w-7 h-7 text-slate-300 mx-auto mb-2" />
              {lang === 'ar' ? 'لا توجد محادثات مطابقة.' : 'No conversations found.'}
            </div>
          ) : (
            tickets.map((t) => {
              const unread = isStudent ? t.unread_for_student : t.unread_for_staff;
              const active = selectedId === t.id && !showNewForm;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(t.id);
                    setShowNewForm(false);
                  }}
                  className={`w-full text-start p-4 transition-colors ${
                    active ? 'bg-slate-100' : 'bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <span className="font-mono-num font-semibold text-[#0F2744]">{t.ticket_number}</span>
                    <StatusText status={t.status} lang={lang} />
                  </div>
                  <div className="text-sm font-bold text-slate-900 mt-1 line-clamp-1">
                    {t.subject}
                  </div>
                  <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="truncate">
                      {isStudent
                        ? (lang === 'ar' ? t.dept_name_ar : t.dept_name_en)
                        : (lang === 'ar' ? t.student_name_ar : t.student_name_en)}
                    </span>
                    {unread === 1 && (
                      <span className="text-[11px] font-bold text-amber-700 shrink-0">
                        {lang === 'ar' ? 'رسالة جديدة' : 'Unread'}
                      </span>
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Main Detail / New Ticket Area */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg overflow-hidden">
          {showNewForm && isStudent ? (
            <form onSubmit={handleCreateTicket} className="p-6 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <h3 className="text-base font-bold text-[#0F2744]">
                  {lang === 'ar' ? 'فتح محادثة دعم جديدة مع موظف' : 'Start New Employee Support Conversation'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowNewForm(false)}
                  className="text-xs text-slate-500 hover:text-slate-900"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'اختر القسم المختص *' : 'Department *'}
                  </label>
                  <select
                    value={newDept}
                    onChange={(e) => setNewDept(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  >
                    {departments.map((d) => (
                      <option key={d.code} value={d.code}>
                        {lang === 'ar' ? d.name_ar : d.name_en}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'درجة الأهمية' : 'Priority'}
                  </label>
                  <select
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  >
                    <option value="normal">{lang === 'ar' ? 'عادي' : 'Normal'}</option>
                    <option value="high">{lang === 'ar' ? 'عاجل' : 'High'}</option>
                    <option value="urgent">{lang === 'ar' ? 'طارئ' : 'Urgent'}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'موضوع التذكرة *' : 'Subject *'}
                  </label>
                  <input
                    type="text"
                    required
                    value={newSubject}
                    onChange={(e) => setNewSubject(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'الرقم المرجعي للطلب (إن وجد)' : 'Related Application Ref (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={newAppRef}
                    onChange={(e) => setNewAppRef(e.target.value)}
                    placeholder="UOWA-DF-2026-..."
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'وصف المشكلة أو الاستفسار *' : 'Issue Description *'}
                </label>
                <textarea
                  rows={4}
                  required
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {lang === 'ar' ? 'إرفاق مستمسك داعم (PDF / JPG / PNG - اختياري)' : 'Attach Supporting Document (Optional)'}
                </label>
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png"
                  onChange={(e) => setNewFile(e.target.files?.[0] || null)}
                  className="text-xs text-slate-600"
                />
              </div>
              {error && <p className="text-xs text-red-700">{error}</p>}
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={creating}
                  className="px-5 py-2 text-xs font-semibold text-white bg-[#0F2744] hover:bg-[#173861] rounded-md"
                >
                  {creating ? (lang === 'ar' ? 'جارٍ الإرسال...' : 'Sending...') : (lang === 'ar' ? 'إرسال التذكرة' : 'Submit Ticket')}
                </button>
              </div>
            </form>
          ) : detail ? (
            <div className="flex flex-col h-[640px]">
              {/* Ticket Header */}
              <div className="px-5 py-4 border-b border-slate-200 bg-slate-50 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono-num font-bold text-[#0F2744]">{detail.ticket.ticket_number}</span>
                      <span aria-hidden="true">·</span>
                      <span>{lang === 'ar' ? detail.ticket.dept_name_ar : detail.ticket.dept_name_en}</span>
                      {detail.ticket.related_application_ref && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono-num">{detail.ticket.related_application_ref}</span>
                        </>
                      )}
                    </div>
                    <h3 className="text-base font-bold text-slate-900 mt-0.5">{detail.ticket.subject}</h3>
                  </div>
                  <StatusText status={detail.ticket.status} lang={lang} />
                </div>

                {/* Staff Controls & Student Context */}
                {!isStudent && (
                  <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="text-slate-600">
                      <span>{lang === 'ar' ? detail.ticket.student_name_ar : detail.ticket.student_name_en}</span>
                      <span className="mx-1.5">·</span>
                      <span className="font-mono-num">{detail.ticket.university_student_id || '-'}</span>
                      <span className="mx-1.5">·</span>
                      <span>{lang === 'ar' ? detail.ticket.college_ar : detail.ticket.college_en}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {!detail.ticket.assigned_to && (
                        <button
                          type="button"
                          onClick={() => void handleAssignSelf()}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#0F2744] text-white rounded-md font-semibold"
                        >
                          <UserPlus className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'استلام التذكرة' : 'Accept Ticket'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowTransfer(!showTransfer)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-slate-300 text-slate-700 rounded-md font-semibold"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'تحويل لقسم' : 'Transfer'}</span>
                      </button>
                      {detail.ticket.status !== 'resolved' ? (
                        <button
                          type="button"
                          onClick={() => void handleStatusChange('resolved')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 text-white rounded-md font-semibold"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'تم الحل' : 'Resolve'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleStatusChange('in_progress')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-600 text-white rounded-md font-semibold"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>{lang === 'ar' ? 'إعادة فتح' : 'Reopen'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {showTransfer && !isStudent && (
                  <form onSubmit={handleTransfer} className="pt-2 flex flex-wrap items-center gap-2">
                    <select
                      value={transferDept}
                      onChange={(e) => setTransferDept(e.target.value)}
                      className="px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                    >
                      {departments.map((d) => (
                        <option key={d.code} value={d.code}>
                          {lang === 'ar' ? d.name_ar : d.name_en}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={transferNote}
                      onChange={(e) => setTransferNote(e.target.value)}
                      placeholder={lang === 'ar' ? 'سبب التحويل...' : 'Transfer reason...'}
                      className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-slate-300 rounded-md"
                    />
                    <button type="submit" className="px-3 py-1.5 text-xs font-semibold text-white bg-[#0F2744] rounded-md">
                      {lang === 'ar' ? 'تأكيد التحويل' : 'Confirm'}
                    </button>
                  </form>
                )}
              </div>

              {/* Messages Thread */}
              <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-white">
                {transcript.length > 0 && (
                  <div className="p-3 bg-slate-50 border border-slate-200 rounded-md text-xs space-y-1">
                    <div className="font-bold text-[#0F2744]">
                      {lang === 'ar' ? 'سجل المحادثة المرفق من المساعد الذكي:' : 'Attached Chatbot Transcript:'}
                    </div>
                    {transcript.slice(-4).map((t, idx) => (
                      <div key={idx} className="text-slate-600">
                        <strong>{t.sender === 'student' ? (lang === 'ar' ? 'الطالب:' : 'Student:') : 'UniFees:'}</strong> {t.text}
                      </div>
                    ))}
                  </div>
                )}

                {detail.messages.map((m) => {
                  const mine = m.sender_user_id === user.id;
                  const internal = m.is_internal_note === 1;
                  return (
                    <div key={m.id} className={`flex flex-col ${mine && !internal ? 'items-end' : 'items-start'}`}>
                      <div
                        className={`max-w-[85%] px-4 py-2.5 rounded-lg text-sm border ${
                          internal
                            ? 'bg-amber-50 border-amber-300 text-amber-950'
                            : mine
                            ? 'bg-[#0F2744] border-[#0F2744] text-white'
                            : 'bg-slate-50 border-slate-200 text-slate-900'
                        }`}
                      >
                        <div className={`text-[11px] mb-1 flex items-center gap-2 ${mine && !internal ? 'text-slate-300' : 'text-slate-500'}`}>
                          <span className="font-semibold">{lang === 'ar' ? m.sender_name_ar : m.sender_name_en}</span>
                          {internal && (
                            <span className="inline-flex items-center gap-1 font-bold text-amber-800">
                              <Lock className="w-3 h-3" />
                              {lang === 'ar' ? 'ملاحظة داخلية (مخفية عن الطالب)' : 'Internal Note (Hidden from Student)'}
                            </span>
                          )}
                          <span className="font-mono-num">{m.created_at}</span>
                        </div>
                        <div className="whitespace-pre-line">{m.message_text}</div>
                        {m.attachment_filename && (
                          <button
                            type="button"
                            onClick={() =>
                              void downloadAuthenticatedFile(
                                `/api/tickets/attachments/${m.id}`,
                                m.attachment_filename || 'attachment'
                              )
                            }
                            className={`mt-2 inline-flex items-center gap-1.5 text-xs underline ${
                              mine && !internal ? 'text-amber-300' : 'text-[#0F2744]'
                            }`}
                          >
                            <Download className="w-3.5 h-3.5" />
                            <span>{m.attachment_filename}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Student Close & Rating Bar */}
              {isStudent && detail.ticket.rating === null && (
                <form onSubmit={handleRateSubmit} className="px-5 py-2.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-700">
                      {lang === 'ar' ? 'إغلاق وتقييم الخدمة:' : 'Close & Rate Service:'}
                    </span>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRatingVal(star)}
                        className={star <= ratingVal ? 'text-amber-500' : 'text-slate-300'}
                      >
                        <Star className="w-4 h-4 fill-current" />
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={ratingComment}
                      onChange={(e) => setRatingComment(e.target.value)}
                      placeholder={lang === 'ar' ? 'ملاحظة اختيارية...' : 'Optional comment...'}
                      className="px-2.5 py-1 bg-white border border-slate-300 rounded-md"
                    />
                    <button type="submit" className="px-3 py-1 bg-emerald-700 text-white font-semibold rounded-md">
                      {lang === 'ar' ? 'إغلاق وتقييم' : 'Close & Rate'}
                    </button>
                  </div>
                </form>
              )}

              {/* Reply Box */}
              <form onSubmit={handleSendMessage} className="p-4 border-t border-slate-200 bg-white space-y-2.5">
                {!isStudent && (
                  <label className="inline-flex items-center gap-2 text-xs font-semibold text-amber-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isInternalNote}
                      onChange={(e) => setIsInternalNote(e.target.checked)}
                    />
                    <Lock className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'ar'
                        ? 'إرسال كملاحظة داخلية بين الموظفين فقط (لا تظهر للطالب)'
                        : 'Send as private internal employee note (never visible to student)'}
                    </span>
                  </label>
                )}
                {error && <p className="text-xs text-red-700">{error}</p>}
                <div className="flex items-center gap-2">
                  <label className="p-2.5 text-slate-600 hover:text-[#0F2744] bg-slate-100 rounded-md cursor-pointer shrink-0">
                    <Paperclip className="w-4 h-4" />
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      className="hidden"
                      onChange={(e) => setReplyFile(e.target.files?.[0] || null)}
                    />
                  </label>
                  <input
                    type="text"
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={
                      isInternalNote
                        ? (lang === 'ar' ? 'اكتب ملاحظة داخلية...' : 'Write private internal note...')
                        : (lang === 'ar' ? 'اكتب ردك هنا...' : 'Write your message...')
                    }
                    className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                  <button
                    type="submit"
                    disabled={sending || (!replyText.trim() && !replyFile)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#0F2744] hover:bg-[#173861] disabled:opacity-50 rounded-md shrink-0"
                  >
                    <Send className="w-4 h-4" />
                    <span>{lang === 'ar' ? 'إرسال' : 'Send'}</span>
                  </button>
                </div>
                {replyFile && (
                  <div className="text-xs text-slate-600">
                    {lang === 'ar' ? 'مرفق محدد:' : 'Selected attachment:'} {replyFile.name}
                  </div>
                )}
              </form>
            </div>
          ) : (
            <div className="p-12 text-center text-sm text-slate-500">
              {lang === 'ar' ? 'اختر محادثة من القائمة لعرض التفاصيل.' : 'Select a conversation to view details.'}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
