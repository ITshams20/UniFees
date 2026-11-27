import {
  Bell,
  BookOpen,
  Download,
  FilePlus2,
  FileText,
  Globe,
  Headphones,
  LayoutDashboard,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { apiFetch, downloadAuthenticatedFile, setSessionCredentials } from './api';
import { ApplicationDetailModal } from './components/ApplicationDetailModal';
import { ChatbotWidget } from './components/ChatbotWidget';
import { Dashboards } from './components/Dashboards';
import { LoginScreen } from './components/LoginScreen';
import { NotificationsPanel } from './components/NotificationsPanel';
import { PortalEmblem, StatusText } from './components/PortalEmblem';
import { StudentApplicationForm } from './components/StudentApplicationForm';
import { SupportCenter } from './components/SupportCenter';
import { formatIQD, getRoleLabel } from './i18n';
import type {
  AcademicProgram,
  AcademicYear,
  AuthUser,
  College,
  Department,
  Language,
  NotificationItem,
  PolicyVersion,
  StudentApplication,
  StudentProfile,
  SupportDepartment,
} from './types';

type ActiveView = 'dashboard' | 'applications' | 'new-application' | 'policies' | 'support' | 'notifications';

export default function App() {
  const [lang, setLang] = useState<Language>('ar');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [studentProfile, setStudentProfile] = useState<StudentProfile | null>(null);

  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [colleges, setColleges] = useState<College[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [academicPrograms, setAcademicPrograms] = useState<AcademicProgram[]>([]);
  const [supportDepartments, setSupportDepartments] = useState<SupportDepartment[]>([]);

  const [view, setView] = useState<ActiveView>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [applications, setApplications] = useState<StudentApplication[]>([]);
  const [appStatusFilter, setAppStatusFilter] = useState('all');
  const [appSearch, setAppSearch] = useState('');
  const [selectedAppId, setSelectedAppId] = useState<number | null>(null);
  const [editingDraftId, setEditingDraftId] = useState<number | null>(null);

  const [policyYearFilter, setPolicyYearFilter] = useState<number>(0);
  const [policies, setPolicies] = useState<PolicyVersion[]>([]);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadTickets, setUnreadTickets] = useState(0);
  const [focusTicketId, setFocusTicketId] = useState<number | null>(null);

  // Sync HTML dir & lang attributes
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
    document.title =
      lang === 'ar'
        ? 'UniFees — جامعة وارث الأنبياء (عليه السلام)'
        : 'UniFees — University of Warith Al-Anbiyaa';
  }, [lang]);

  const loadMeta = () => {
    apiFetch<{
      academicYears: AcademicYear[];
      colleges: College[];
      departments: Department[];
      academicPrograms?: AcademicProgram[];
      supportDepartments: SupportDepartment[];
    }>('/api/meta')
      .then((res) => {
        setAcademicYears(res.academicYears);
        setColleges(res.colleges);
        setDepartments(res.departments);
        setAcademicPrograms(res.academicPrograms || []);
        setSupportDepartments(res.supportDepartments);
        const curr = res.academicYears.find((y) => y.is_current) || res.academicYears[0];
        if (curr && policyYearFilter === 0) {
          setPolicyYearFilter(curr.id);
        }
      })
      .catch(() => {});
  };

  const refreshCountsAndNotifications = () => {
    if (!user) return;
    apiFetch<{ unreadNotifications: number; unreadTickets: number }>('/api/auth/me')
      .then((res) => {
        setUnreadNotifications(res.unreadNotifications);
        setUnreadTickets(res.unreadTickets);
      })
      .catch(() => {});
    apiFetch<{ notifications: NotificationItem[] }>('/api/notifications')
      .then((res) => setNotifications(res.notifications))
      .catch(() => {});
  };

  const loadApplications = () => {
    if (!user) return;
    const qs = new URLSearchParams();
    if (appStatusFilter !== 'all') qs.set('status', appStatusFilter);
    if (appSearch.trim()) qs.set('search', appSearch.trim());
    apiFetch<{ applications: StudentApplication[] }>(`/api/applications?${qs.toString()}`)
      .then((res) => setApplications(res.applications))
      .catch(() => {});
  };

  const loadPolicies = (yearId: number) => {
    if (!yearId) return;
    apiFetch<{ policies: PolicyVersion[] }>(`/api/policies?academicYearId=${yearId}`)
      .then((res) => setPolicies(res.policies))
      .catch(() => {});
  };

  useEffect(() => {
    loadMeta();
  }, []);

  useEffect(() => {
    if (user) {
      refreshCountsAndNotifications();
      loadApplications();
    }
  }, [user]);

  useEffect(() => {
    if (user && view === 'applications') {
      loadApplications();
    }
  }, [view, appStatusFilter, appSearch]);

  useEffect(() => {
    if (policyYearFilter) {
      loadPolicies(policyYearFilter);
    }
  }, [policyYearFilter]);

  const handleLogout = () => {
    setSessionCredentials(null, null);
    setUser(null);
    setStudentProfile(null);
    setView('dashboard');
    setSelectedAppId(null);
    setEditingDraftId(null);
  };

  if (!user) {
    return (
      <LoginScreen
        lang={lang}
        onToggleLang={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
        onLoginSuccess={(u, prof) => {
          setUser(u);
          setStudentProfile(prof);
          setView('dashboard');
        }}
      />
    );
  }

  const navItems: Array<{ id: ActiveView; ar: string; en: string; icon: any; badge?: number; studentOnly?: boolean }> = [
    { id: 'dashboard', ar: 'لوحة التحكم', en: 'Dashboard', icon: LayoutDashboard },
    ...(user.role === 'student'
      ? [{ id: 'new-application' as ActiveView, ar: 'استمارة التخفيض', en: 'Discount Form', icon: FilePlus2 }]
      : []),
    {
      id: 'applications',
      ar: user.role === 'student' ? 'طلباتي ومتابعتها' : 'طلبات التخفيض',
      en: user.role === 'student' ? 'My Applications' : 'Applications',
      icon: FileText,
    },
    { id: 'policies', ar: 'ضوابط وسياسات التخفيض', en: 'Discount Guidelines', icon: BookOpen },
    {
      id: 'support',
      ar: user.role === 'student' ? 'التحدث مع موظف' : 'صندوق الدعم والرسائل',
      en: user.role === 'student' ? 'Employee Support' : 'Support Inbox',
      icon: Headphones,
      badge: unreadTickets,
    },
    {
      id: 'notifications',
      ar: 'الإشعارات',
      en: 'Notifications',
      icon: Bell,
      badge: unreadNotifications,
    },
  ];

  const currentViewLabel = navItems.find((n) => n.id === view);

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Sidebar (Desktop) */}
      <aside className="hidden lg:flex lg:flex-col w-64 bg-[#0F2744] text-white shrink-0 no-print">
        <div className="p-5 border-b border-slate-700/70 flex items-center gap-3">
          <PortalEmblem className="w-9 h-9 shrink-0" />
          <div className="min-w-0">
            <div className="text-sm font-bold truncate">UniFees Portal</div>
            <div className="text-[11px] text-slate-300 truncate">
              {lang === 'ar' ? 'جامعة وارث الأنبياء (عليه السلام)' : 'Warith Al-Anbiyaa Univ.'}
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'new-application') setEditingDraftId(null);
                  setView(item.id);
                }}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-md text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-white text-[#0F2744]'
                    : 'text-slate-200 hover:bg-[#173861]'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span className="truncate">{lang === 'ar' ? item.ar : item.en}</span>
                </span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span className={`font-mono-num text-[11px] px-1.5 py-0.5 rounded ${active ? 'bg-amber-100 text-amber-800' : 'bg-amber-600 text-white'}`}>
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-700/70 space-y-3">
          <div className="text-xs">
            <div className="font-bold text-white truncate">
              {lang === 'ar' ? user.full_name_ar : user.full_name_en}
            </div>
            <div className="text-slate-300 mt-0.5">{getRoleLabel(user.role, lang)}</div>
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-slate-200 bg-[#173861] hover:bg-slate-700 rounded-md"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}</span>
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-slate-900/50 flex no-print">
          <div className="w-72 bg-[#0F2744] text-white h-full flex flex-col p-4">
            <div className="flex items-center justify-between pb-4 border-b border-slate-700">
              <span className="font-bold text-sm">UniFees</span>
              <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 py-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setView(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-md text-xs font-semibold ${
                      view === item.id ? 'bg-white text-[#0F2744]' : 'text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      <span>{lang === 'ar' ? item.ar : item.en}</span>
                    </span>
                    {item.badge ? <span className="font-mono-num">{item.badge}</span> : null}
                  </button>
                );
              })}
            </nav>
            <button
              type="button"
              onClick={handleLogout}
              className="w-full py-2 text-xs font-semibold bg-[#173861] rounded-md"
            >
              {lang === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}
            </button>
          </div>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (3-zone contract) */}
        <header className="bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-6 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-700 hover:bg-slate-100 rounded-md"
              aria-label="Open menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-sm font-bold text-[#0F2744] truncate">
              {lang === 'ar'
                ? `جامعة وارث الأنبياء (عليه السلام) / ${currentViewLabel?.ar || ''}`
                : `University of Warith Al-Anbiyaa / ${currentViewLabel?.en || ''}`}
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setView('notifications')}
              className="relative p-2 text-slate-600 hover:text-[#0F2744] hover:bg-slate-100 rounded-md"
              title={lang === 'ar' ? 'الإشعارات' : 'Notifications'}
            >
              <Bell className="w-4 h-4" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-0.5 -end-0.5 px-1 text-[10px] font-bold font-mono-num bg-amber-600 text-white rounded">
                  {unreadNotifications}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setLang((l) => (l === 'ar' ? 'en' : 'ar'))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0F2744] bg-slate-100 hover:bg-slate-200 rounded-md whitespace-nowrap"
            >
              <Globe className="w-3.5 h-3.5" />
              <span>{lang === 'ar' ? 'English' : 'العربية'}</span>
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-6 max-w-7xl w-full mx-auto space-y-6">
          {view === 'dashboard' && (
            <Dashboards
              lang={lang}
              user={user}
              academicYears={academicYears}
              colleges={colleges}
              onRefreshMeta={loadMeta}
              onOpenApplication={(id) => setSelectedAppId(id)}
              onStartNewApplication={() => {
                setEditingDraftId(null);
                setView('new-application');
              }}
              onOpenSupport={(ticketId) => {
                if (ticketId) setFocusTicketId(ticketId);
                setView('support');
              }}
            />
          )}

          {view === 'new-application' && user.role === 'student' && (
            <StudentApplicationForm
              lang={lang}
              user={user}
              studentProfile={studentProfile}
              academicYears={academicYears}
              colleges={colleges}
              departments={departments}
              editingApplicationId={editingDraftId}
              onCompleted={(newAppId) => {
                setEditingDraftId(null);
                loadApplications();
                refreshCountsAndNotifications();
                setView('applications');
                setSelectedAppId(newAppId);
              }}
              onCancel={() => {
                setEditingDraftId(null);
                setView('applications');
              }}
            />
          )}

          {view === 'applications' && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-[#0F2744]">
                    {user.role === 'student'
                      ? (lang === 'ar' ? 'متابعة طلبات التخفيض والمسودات' : 'My Applications & Drafts')
                      : (lang === 'ar' ? 'سجل طلبات التخفيض الجامعية' : 'University Discount Applications')}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {lang === 'ar'
                      ? 'تحتفظ كل استمارة سابقة بقواعد ونسب نسخة السياسة المعتمدة وقت تقديمها.'
                      : 'Historical applications retain the exact policy version active at submission time.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={appSearch}
                    onChange={(e) => setAppSearch(e.target.value)}
                    placeholder={lang === 'ar' ? 'بحث بالرقم المرجعي أو الاسم...' : 'Search ref # or name...'}
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                  />
                  <select
                    value={appStatusFilter}
                    onChange={(e) => setAppStatusFilter(e.target.value)}
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-md"
                  >
                    <option value="all">{lang === 'ar' ? 'كل الحالات' : 'All Statuses'}</option>
                    <option value="draft">{lang === 'ar' ? 'مسودة' : 'Draft'}</option>
                    <option value="submitted">{lang === 'ar' ? 'مقدم' : 'Submitted'}</option>
                    <option value="under_review">{lang === 'ar' ? 'قيد المراجعة' : 'Under Review'}</option>
                    <option value="verified">{lang === 'ar' ? 'تم التحقق' : 'Verified'}</option>
                    <option value="needs_documents">{lang === 'ar' ? 'ناقص مستمسكات' : 'Needs Documents'}</option>
                    <option value="pending_approval">{lang === 'ar' ? 'بانتظار الاعتماد' : 'Pending Approval'}</option>
                    <option value="forwarded_approval">{lang === 'ar' ? 'محال للموافقة' : 'Forwarded'}</option>
                    <option value="approved">{lang === 'ar' ? 'موافق عليه' : 'Approved'}</option>
                    <option value="applied">{lang === 'ar' ? 'مطبّق مالياً' : 'Applied'}</option>
                    <option value="rejected">{lang === 'ar' ? 'مرفوض' : 'Rejected'}</option>
                    <option value="cancelled">{lang === 'ar' ? 'ملغى' : 'Cancelled'}</option>
                  </select>
                  {['registration', 'finance', 'manager', 'admin'].includes(user.role) && (
                    <button
                      type="button"
                      onClick={() => void downloadAuthenticatedFile('/api/reports/export.xlsx', 'UniFees-Applications-Report.xlsx')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-md"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'تصدير Excel (.xlsx)' : 'Export Excel (.xlsx)'}</span>
                    </button>
                  )}
                  {user.role === 'student' && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingDraftId(null);
                        setView('new-application');
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold text-white bg-[#0F2744] rounded-md"
                    >
                      <FilePlus2 className="w-4 h-4" />
                      <span>{lang === 'ar' ? 'طلب جديد' : 'New Form'}</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="bg-white border border-slate-200 rounded-lg overflow-x-auto">
                {applications.length === 0 ? (
                  <div className="p-10 text-center text-xs text-slate-500">
                    {lang === 'ar' ? 'لا توجد طلبات مطابقة للبحث.' : 'No matching applications found.'}
                  </div>
                ) : (
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الرقم المرجعي' : 'Reference #'}</th>
                        <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الطالب' : 'Student'}</th>
                        <th className="px-4 py-3 text-start">{lang === 'ar' ? 'العام الدراسي' : 'Academic Year'}</th>
                        <th className="px-4 py-3 text-start">{lang === 'ar' ? 'فئة التخفيض' : 'Category'}</th>
                        <th className="px-4 py-3 text-start">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                        <th className="px-4 py-3 text-end">{lang === 'ar' ? 'التخفيض المعتمد' : 'Approved'}</th>
                        <th className="px-4 py-3 text-end">{lang === 'ar' ? 'إجراء' : 'Action'}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {applications.map((a) => (
                        <tr key={a.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3 font-mono-num font-bold text-[#0F2744]">
                            {a.reference_number || (lang === 'ar' ? `مسودة #${a.id}` : `Draft #${a.id}`)}
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-900">{a.full_legal_name}</td>
                          <td className="px-4 py-3 font-mono-num text-slate-600">{a.academic_year_code}</td>
                          <td className="px-4 py-3 text-slate-700">{lang === 'ar' ? a.category_ar : a.category_en}</td>
                          <td className="px-4 py-3"><StatusText status={a.status} lang={lang} /></td>
                          <td className="px-4 py-3 text-end font-mono-num font-semibold text-emerald-700">
                            {a.approved_discount_iqd > 0 ? formatIQD(a.approved_discount_iqd, lang) : '-'}
                          </td>
                          <td className="px-4 py-3 text-end">
                            <div className="inline-flex items-center gap-2">
                              {user.role === 'student' && ['draft', 'needs_documents'].includes(a.status) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingDraftId(a.id);
                                    setView('new-application');
                                  }}
                                  className="px-2.5 py-1 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-md"
                                >
                                  {lang === 'ar' ? 'إكمال' : 'Resume'}
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setSelectedAppId(a.id)}
                                className="px-3 py-1 text-xs font-semibold text-[#0F2744] bg-slate-100 hover:bg-slate-200 rounded-md"
                              >
                                {lang === 'ar' ? 'التفاصيل' : 'View'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          )}

          {view === 'policies' && (
            <div className="space-y-4">
              <div className="bg-white border border-slate-200 rounded-lg px-5 py-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-bold text-[#0F2744]">
                    {lang === 'ar' ? 'ضوابط وشروط التخفيض المعتمدة' : 'Approved Discount Guidelines & Policies'}
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {lang === 'ar'
                      ? 'تُعرض الضوابط والمستمسكات المطلوبة ديناميكياً حسب العام الدراسي المختار.'
                      : 'Guidelines and required documents dynamically reflect the selected academic year.'}
                  </p>
                </div>
                <select
                  value={policyYearFilter}
                  onChange={(e) => setPolicyYearFilter(Number(e.target.value))}
                  className="px-3 py-2 text-xs font-semibold border border-slate-300 rounded-md bg-white"
                >
                  {academicYears.map((y) => (
                    <option key={y.id} value={y.id}>
                      {lang === 'ar' ? y.label_ar : y.label_en}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {policies.map((pv) => (
                  <article key={pv.id} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="text-base font-bold text-[#0F2744]">
                        {lang === 'ar' ? pv.category_ar : pv.category_en}
                      </h3>
                      <span className="font-mono-num text-sm font-bold text-emerald-700 shrink-0">
                        {pv.discount_type === 'percentage' ? `${pv.discount_value}%` : formatIQD(pv.discount_value, lang)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 flex flex-wrap gap-2">
                      <span>{lang === 'ar' ? `الحد الأقصى: ${formatIQD(pv.max_discount_iqd, lang)}` : `Max Cap: ${formatIQD(pv.max_discount_iqd, lang)}`}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">{pv.open_date} → {pv.close_date}</span>
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed">
                      {lang === 'ar' ? pv.eligibility_conditions_ar : pv.eligibility_conditions_en}
                    </p>
                    <div className="pt-2 border-t border-slate-100">
                      <div className="text-xs font-bold text-slate-800 mb-1.5">
                        {lang === 'ar' ? 'المستمسكات المطلوبة:' : 'Required Documents:'}
                      </div>
                      <ul className="space-y-1 text-xs text-slate-600 list-disc list-inside">
                        {pv.document_requirements.map((d) => (
                          <li key={d.id}>
                            {lang === 'ar' ? d.title_ar : d.title_en}{' '}
                            <span className="text-[11px] text-slate-400">
                              ({d.is_mandatory ? (lang === 'ar' ? 'إلزامي' : 'Mandatory') : (lang === 'ar' ? 'اختياري' : 'Optional')})
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="pt-2 text-[11px] text-slate-500 flex items-center justify-between gap-2">
                      <span>{lang === 'ar' ? pv.policy_reference_ar : pv.policy_reference_en}</span>
                      {user.role === 'student' && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingDraftId(null);
                            setView('new-application');
                          }}
                          className="text-xs font-semibold text-[#0F2744] underline shrink-0"
                        >
                          {lang === 'ar' ? 'التقديم الآن' : 'Apply Now'}
                        </button>
                      )}
                    </div>
                  </article>
                ))}
              </div>

              {academicPrograms.length > 0 && (
                <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                    <div>
                      <h3 className="text-sm font-bold text-[#0F2744]">
                        {lang === 'ar'
                          ? `دليل الكليات (${colleges.length}) والبرامج الأكاديمية (${academicPrograms.length})`
                          : `University Directory: ${colleges.length} Colleges & ${academicPrograms.length} Programs`}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5">
                        {lang === 'ar'
                          ? 'تنبيه: مبالغ الأقساط السنوية المعروضة تجريبية (DEMO DATA) لحين تثبيت الجدول المالي الرسمي المعتمد من الجامعة.'
                          : 'Note: Listed tuition amounts are DEMO DATA until officially confirmed by University Finance.'}
                      </p>
                    </div>
                  </div>
                  <div className="overflow-x-auto max-h-96">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                        <tr>
                          <th className="px-3 py-2 text-start">{lang === 'ar' ? 'الرمز' : 'Code'}</th>
                          <th className="px-3 py-2 text-start">{lang === 'ar' ? 'الكلية' : 'College'}</th>
                          <th className="px-3 py-2 text-start">{lang === 'ar' ? 'البرنامج الأكاديمي' : 'Program'}</th>
                          <th className="px-3 py-2 text-start">{lang === 'ar' ? 'الدراسة' : 'Study'}</th>
                          <th className="px-3 py-2 text-end">{lang === 'ar' ? 'القسط الصباحي (تجريبي)' : 'Morning (Demo)'}</th>
                          <th className="px-3 py-2 text-start">{lang === 'ar' ? 'التصنيف' : 'Classification'}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {academicPrograms.map((prog) => (
                          <tr key={prog.id} className="hover:bg-slate-50">
                            <td className="px-3 py-2 font-mono-num font-bold text-[#0F2744]">{prog.program_code}</td>
                            <td className="px-3 py-2 text-slate-700">{lang === 'ar' ? prog.college_name_ar : prog.college_name_en}</td>
                            <td className="px-3 py-2 font-semibold text-slate-900">
                              {lang === 'ar' ? prog.program_name_ar : prog.program_name_en}
                            </td>
                            <td className="px-3 py-2 text-slate-600">
                              {prog.study_type_availability === 'both'
                                ? (lang === 'ar' ? 'صباحي + مسائي' : 'Morning & Evening')
                                : prog.study_type_availability === 'evening'
                                ? (lang === 'ar' ? 'مسائي فقط' : 'Evening Only')
                                : (lang === 'ar' ? 'صباحي فقط' : 'Morning Only')}
                            </td>
                            <td className="px-3 py-2 text-end font-mono-num text-slate-800">
                              {formatIQD(prog.tuition_morning_iqd, lang)}
                            </td>
                            <td className="px-3 py-2 text-[11px] font-mono-num text-amber-700 font-semibold">
                              {prog.data_classification || 'DEMO DATA'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {view === 'support' && (
            <SupportCenter
              lang={lang}
              user={user}
              departments={supportDepartments}
              initialTicketId={focusTicketId}
              onRefreshCounts={refreshCountsAndNotifications}
            />
          )}

          {view === 'notifications' && (
            <NotificationsPanel
              lang={lang}
              notifications={notifications}
              onRefresh={refreshCountsAndNotifications}
              onNavigateEntity={(type, id) => {
                if (type === 'application' && id) {
                  setSelectedAppId(id);
                } else if (type === 'ticket' && id) {
                  setFocusTicketId(id);
                  setView('support');
                }
              }}
            />
          )}
        </main>
      </div>

      {/* Application Detail & Staff Review Modal */}
      {selectedAppId !== null && (
        <ApplicationDetailModal
          lang={lang}
          user={user}
          applicationId={selectedAppId}
          onClose={() => setSelectedAppId(null)}
          onUpdated={() => {
            loadApplications();
            refreshCountsAndNotifications();
          }}
          onEditDraft={(draftId) => {
            setSelectedAppId(null);
            setEditingDraftId(draftId);
            setView('new-application');
          }}
        />
      )}

      {/* Floating UniFees Chatbot (Available across student portal) */}
      {user.role === 'student' && (
        <ChatbotWidget
          lang={lang}
          departments={supportDepartments}
          onTicketCreated={(ticketId) => {
            setFocusTicketId(ticketId);
            setView('support');
            refreshCountsAndNotifications();
          }}
        />
      )}
    </div>
  );
}
