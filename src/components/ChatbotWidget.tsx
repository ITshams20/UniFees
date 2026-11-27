import { Bot, ExternalLink, Headphones, MessageSquare, Send, ThumbsDown, ThumbsUp, X } from 'lucide-react';
import React, { useState } from 'react';
import { apiFetch } from '../api';
import type { Language, SupportDepartment } from '../types';

interface ChatMessage {
  id: string;
  sender: 'student' | 'bot';
  text: string;
  sources?: Array<{ title: string; reference: string; url: string }>;
  suggestHumanHandoff?: boolean;
  mode?: 'ai' | 'knowledge_fallback';
  feedbackGiven?: 'up' | 'down';
  questionAsked?: string;
}

interface ChatbotWidgetProps {
  lang: Language;
  departments: SupportDepartment[];
  onTicketCreated: (ticketId: number) => void;
}

export function ChatbotWidget({ lang, departments, onTicketCreated }: ChatbotWidgetProps) {
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [sessionId] = useState(() => `chat-${Date.now()}`);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      sender: 'bot',
      text:
        lang === 'ar'
          ? 'مرحباً بك في مساعد UniFees لجامعة وارث الأنبياء (عليه السلام). يمكنك سؤالي عن ضوابط التخفيض، المستمسكات المطلوبة، حالة طلبك، أو الرصيد المالي — كما يمكنك التحدث مع موظف مباشر في أي وقت.'
          : 'Welcome to UniFees Assistant for University of Warith Al-Anbiyaa. Ask me about discount guidelines, required documents, your application status, or tuition balance — or request to talk to an employee anytime.',
    },
  ]);

  // Human handoff modal state
  const [handoffOpen, setHandoffOpen] = useState(false);
  const [handoffDept, setHandoffDept] = useState('registration');
  const [handoffSubject, setHandoffSubject] = useState('');
  const [handoffDesc, setHandoffDesc] = useState('');
  const [handoffAppRef, setHandoffAppRef] = useState('');
  const [handoffBusy, setHandoffBusy] = useState(false);
  const [handoffError, setHandoffError] = useState('');

  const quickPrompts = lang === 'ar'
    ? [
        'ما هي أنواع التخفيضات المتاحة؟',
        'كم رصيدي المتبقي من القسط؟',
        'ما هي حالة طلبي الحالي؟',
        'ما هي صيغ المستمسكات المطلوبة؟',
      ]
    : [
        'What tuition discounts are available?',
        'What is my remaining tuition balance?',
        'What is my application status?',
        'What document formats are accepted?',
      ];

  const sendQuestion = async (qText: string) => {
    const trimmed = qText.trim();
    if (!trimmed || loading) return;
    setInput('');
    const userMsg: ChatMessage = { id: `u-${Date.now()}`, sender: 'student', text: trimmed };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setLoading(true);

    try {
      const res = await apiFetch<{
        answer: string;
        sources: Array<{ title: string; reference: string; url: string }>;
        suggestHumanHandoff: boolean;
        mode: 'ai' | 'knowledge_fallback';
      }>('/api/chatbot/ask', {
        method: 'POST',
        body: JSON.stringify({
          question: trimmed,
          history: nextHistory.slice(-6).map((m) => ({ sender: m.sender, text: m.text })),
        }),
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          sender: 'bot',
          text: res.answer,
          sources: res.sources,
          suggestHumanHandoff: res.suggestHumanHandoff,
          mode: res.mode,
          questionAsked: trimmed,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `b-err-${Date.now()}`,
          sender: 'bot',
          text:
            lang === 'ar'
              ? 'تعذر الوصول للخدمة حالياً. يمكنك فتح تذكرة مباشرة للتحدث مع موظف القسم المختص.'
              : 'Service temporarily unavailable. You can still talk directly to an employee by opening a support ticket.',
          suggestHumanHandoff: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const sendFeedback = async (msgId: string, helpful: boolean) => {
    const target = messages.find((m) => m.id === msgId);
    if (!target) return;
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, feedbackGiven: helpful ? 'up' : 'down' } : m))
    );
    await apiFetch('/api/chatbot/feedback', {
      method: 'POST',
      body: JSON.stringify({
        session_id: sessionId,
        question_text: target.questionAsked || '',
        answer_text: target.text,
        helpful,
      }),
    }).catch(() => {});
  };

  const openHandoff = () => {
    const lastUserMsg = [...messages].reverse().find((m) => m.sender === 'student');
    setHandoffSubject(
      lang === 'ar' ? 'استفسار محول من مساعد UniFees' : 'Inquiry escalated from UniFees Assistant'
    );
    setHandoffDesc(lastUserMsg?.text || '');
    setHandoffError('');
    setHandoffOpen(true);
  };

  const submitHandoff = async (e: React.FormEvent) => {
    e.preventDefault();
    setHandoffError('');
    setHandoffBusy(true);
    try {
      const form = new FormData();
      form.append('department_code', handoffDept);
      form.append('subject', handoffSubject);
      form.append('description', handoffDesc);
      if (handoffAppRef.trim()) form.append('related_application_ref', handoffAppRef.trim());
      form.append(
        'chatbot_transcript_json',
        JSON.stringify(messages.map((m) => ({ sender: m.sender, text: m.text })))
      );

      const res = await apiFetch<{ ticketId: number; ticketNumber: string }>('/api/tickets', {
        method: 'POST',
        body: form,
      });

      setHandoffOpen(false);
      setOpen(false);
      onTicketCreated(res.ticketId);
    } catch (err: any) {
      setHandoffError(err?.message || 'Failed to create ticket');
    } finally {
      setHandoffBusy(false);
    }
  };

  return (
    <div className="no-print">
      {/* Floating Launcher */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-5 end-5 z-40 inline-flex items-center gap-2.5 px-4 py-3 bg-[#0F2744] hover:bg-[#173861] text-white rounded-lg shadow-lg border border-slate-700 transition-colors"
        >
          <MessageSquare className="w-5 h-5 shrink-0" />
          <span className="text-sm font-semibold whitespace-nowrap">
            {lang === 'ar' ? 'مساعد UniFees' : 'UniFees Assistant'}
          </span>
        </button>
      )}

      {/* Chatbot Drawer */}
      {open && (
        <div className="fixed bottom-5 end-5 z-50 w-[94vw] max-w-md h-[78vh] max-h-[620px] bg-white border border-slate-300 rounded-lg shadow-2xl flex flex-col overflow-hidden">
          {/* Header */}
          <div className="bg-[#0F2744] text-white px-4 py-3 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Bot className="w-5 h-5 shrink-0 text-amber-400" />
              <div className="min-w-0">
                <div className="text-sm font-bold truncate">UniFees Assistant</div>
                <div className="text-[11px] text-slate-300 truncate">
                  {lang === 'ar' ? 'المساعد الذكي لجامعة وارث الأنبياء (عليه السلام)' : 'University of Warith Al-Anbiyaa'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close"
              className="p-1.5 text-slate-300 hover:text-white rounded-md"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Human Handoff Banner */}
          <div className="bg-slate-50 border-b border-slate-200 px-4 py-2 flex items-center justify-between gap-2">
            <span className="text-xs text-slate-600 truncate">
              {lang === 'ar' ? 'هل تحتاج مساعدة مباشرة من موظف؟' : 'Need direct staff assistance?'}
            </span>
            <button
              type="button"
              onClick={openHandoff}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white rounded-md whitespace-nowrap shrink-0 transition-colors"
            >
              <Headphones className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'التحدث مع موظف' : 'Talk to an Employee'}</span>
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-white">
            {messages.map((m) => (
              <div key={m.id} className={`flex flex-col ${m.sender === 'student' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`max-w-[88%] px-3.5 py-2.5 rounded-lg text-sm whitespace-pre-line leading-relaxed ${
                    m.sender === 'student'
                      ? 'bg-[#0F2744] text-white'
                      : 'bg-slate-100 text-slate-800 border border-slate-200'
                  }`}
                >
                  {m.text}
                </div>

                {m.sender === 'bot' && m.sources && m.sources.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-2">
                    {m.sources.map((s, idx) => (
                      <a
                        key={idx}
                        href={s.url.startsWith('http') ? s.url : undefined}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-[#0F2744] underline hover:text-amber-700"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>{s.title}</span>
                      </a>
                    ))}
                  </div>
                )}

                {m.sender === 'bot' && m.suggestHumanHandoff && (
                  <button
                    type="button"
                    onClick={openHandoff}
                    className="mt-1.5 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F2744] bg-amber-50 border border-amber-300 hover:bg-amber-100 rounded-md"
                  >
                    <Headphones className="w-3.5 h-3.5" />
                    <span>{lang === 'ar' ? 'فتح تذكرة مع موظف الآن' : 'Open Ticket with Employee'}</span>
                  </button>
                )}

                {m.sender === 'bot' && m.id !== 'welcome' && (
                  <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400">
                    <button
                      type="button"
                      onClick={() => void sendFeedback(m.id, true)}
                      disabled={Boolean(m.feedbackGiven)}
                      className={`p-1 rounded hover:text-emerald-700 ${m.feedbackGiven === 'up' ? 'text-emerald-700' : ''}`}
                      title="Helpful"
                    >
                      <ThumbsUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void sendFeedback(m.id, false)}
                      disabled={Boolean(m.feedbackGiven)}
                      className={`p-1 rounded hover:text-red-700 ${m.feedbackGiven === 'down' ? 'text-red-700' : ''}`}
                      title="Not helpful"
                    >
                      <ThumbsDown className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
            {loading && (
              <div className="text-xs text-slate-500">
                {lang === 'ar' ? 'جارٍ البحث في الضوابط المعتمدة...' : 'Checking approved guidelines...'}
              </div>
            )}
          </div>

          {/* Quick Prompts */}
          <div className="px-3 py-2 border-t border-slate-100 bg-slate-50 flex gap-1.5 overflow-x-auto">
            {quickPrompts.map((qp) => (
              <button
                key={qp}
                type="button"
                onClick={() => void sendQuestion(qp)}
                className="px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-white border border-slate-200 hover:border-[#0F2744] rounded-md whitespace-nowrap shrink-0"
              >
                {qp}
              </button>
            ))}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion(input);
            }}
            className="p-3 border-t border-slate-200 bg-white flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={lang === 'ar' ? 'اكتب سؤالك هنا...' : 'Ask your question...'}
              className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F2744]"
            />
            <button
              type="submit"
              disabled={!input.trim() || loading}
              className="p-2.5 bg-[#0F2744] hover:bg-[#173861] disabled:opacity-50 text-white rounded-md shrink-0"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>

          {/* Human Handoff Modal Overlay */}
          {handoffOpen && (
            <div className="absolute inset-0 bg-white z-20 flex flex-col">
              <div className="bg-[#0F2744] text-white px-4 py-3 flex items-center justify-between">
                <span className="text-sm font-bold">
                  {lang === 'ar' ? 'تحويل المحادثة إلى موظف مختص' : 'Escalate to University Employee'}
                </span>
                <button type="button" onClick={() => setHandoffOpen(false)} className="p-1 text-slate-300 hover:text-white">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <form onSubmit={submitHandoff} className="p-4 space-y-3 overflow-y-auto flex-1">
                <p className="text-xs text-slate-600">
                  {lang === 'ar'
                    ? 'سيتم إرفاق سجل محادثتك الحالية مع المساعد تلقائياً ليطلع الموظف على تفاصيل استفسارك.'
                    : 'Your current assistant transcript will be attached automatically for the assigned employee.'}
                </p>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'القسم المختص' : 'Department'}
                  </label>
                  <select
                    value={handoffDept}
                    onChange={(e) => setHandoffDept(e.target.value)}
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
                    {lang === 'ar' ? 'عنوان الموضوع' : 'Subject'}
                  </label>
                  <input
                    type="text"
                    required
                    value={handoffSubject}
                    onChange={(e) => setHandoffSubject(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'الرقم المرجعي للطلب (اختياري)' : 'Related Application Ref (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={handoffAppRef}
                    onChange={(e) => setHandoffAppRef(e.target.value)}
                    placeholder="UOWA-DF-2026-..."
                    className="w-full px-3 py-2 text-sm font-mono-num border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    {lang === 'ar' ? 'تفاصيل الاستفسار' : 'Issue Description'}
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={handoffDesc}
                    onChange={(e) => setHandoffDesc(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-md"
                  />
                </div>
                {handoffError && <p className="text-xs text-red-700">{handoffError}</p>}
                <div className="flex items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setHandoffOpen(false)}
                    className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-md"
                  >
                    {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                  </button>
                  <button
                    type="submit"
                    disabled={handoffBusy}
                    className="px-4 py-2 text-xs font-semibold text-white bg-[#0F2744] hover:bg-[#173861] rounded-md"
                  >
                    {handoffBusy
                      ? (lang === 'ar' ? 'جارٍ الإرسال...' : 'Submitting...')
                      : (lang === 'ar' ? 'إرسال التذكرة للموظف' : 'Send Ticket to Staff')}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
