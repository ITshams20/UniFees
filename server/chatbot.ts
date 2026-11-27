import { GoogleGenAI } from '@google/genai';
import type { AuthUser } from './auth.ts';
import { db } from './db.ts';

export interface ChatbotResponse {
  answer: string;
  language: 'ar' | 'en';
  sources: Array<{ title: string; reference: string; url: string }>;
  suggestHumanHandoff: boolean;
  mode: 'ai' | 'knowledge_fallback';
}

function detectLanguage(text: string): 'ar' | 'en' {
  const arabicChars = (text.match(/[\u0600-\u06FF]/g) || []).length;
  const latinChars = (text.match(/[a-zA-Z]/g) || []).length;
  return arabicChars >= latinChars ? 'ar' : 'en';
}

function getScopedStudentContext(user?: AuthUser) {
  if (!user || user.role !== 'student') return null;

  const profile = db.prepare(`
    SELECT sp.university_student_id, sp.academic_stage, sp.study_type,
           sp.base_tuition_iqd, sp.approved_discount_iqd, sp.paid_amount_iqd,
           c.name_ar as college_ar, c.name_en as college_en,
           ay.code as academic_year_code
    FROM student_profiles sp
    JOIN colleges c ON c.id = sp.college_id
    JOIN academic_years ay ON ay.id = sp.academic_year_id
    WHERE sp.user_id = ?
  `).get(user.id) as Record<string, any> | undefined;

  const apps = db.prepare(`
    SELECT sa.reference_number, sa.status, sa.approved_discount_iqd, sa.rejection_reason,
           p.category_ar, p.category_en, ay.code as year_code
    FROM student_applications sa
    LEFT JOIN discount_policies p ON p.id = sa.policy_id
    JOIN academic_years ay ON ay.id = sa.academic_year_id
    WHERE sa.student_user_id = ?
    ORDER BY sa.updated_at DESC LIMIT 5
  `).all(user.id) as Array<Record<string, any>>;

  const tickets = db.prepare(`
    SELECT ticket_number, subject, status, department_code
    FROM support_tickets
    WHERE student_user_id = ?
    ORDER BY updated_at DESC LIMIT 3
  `).all(user.id) as Array<Record<string, any>>;

  return { profile, apps, tickets };
}

function getActivePoliciesAndKnowledge() {
  const currentYear = db.prepare(`SELECT id, code, label_ar, label_en FROM academic_years WHERE is_current = 1 LIMIT 1`).get() as
    | { id: number; code: string; label_ar: string; label_en: string }
    | undefined;

  const policies = currentYear
    ? (db.prepare(`
        SELECT p.code, p.category_ar, p.category_en,
               pv.discount_type, pv.discount_value, pv.max_discount_iqd,
               pv.study_type_restriction, pv.open_date, pv.close_date,
               pv.eligibility_conditions_ar, pv.eligibility_conditions_en,
               pv.policy_reference_ar, pv.policy_reference_en, pv.source_document_url
        FROM discount_policy_versions pv
        JOIN discount_policies p ON p.id = pv.policy_id
        WHERE pv.academic_year_id = ? AND pv.is_published = 1 AND p.is_active = 1
      `).all(currentYear.id) as Array<Record<string, any>>)
    : [];

  const kb = db.prepare(`
    SELECT slug, category, title_ar, title_en, content_ar, content_en, keywords_ar, keywords_en, policy_reference, source_url
    FROM chatbot_knowledge WHERE is_active = 1
  `).all() as Array<Record<string, any>>;

  return { currentYear, policies, kb };
}

function runRuleBasedFallback(
  question: string,
  lang: 'ar' | 'en',
  user?: AuthUser
): ChatbotResponse {
  const q = question.toLowerCase();
  const { currentYear, policies, kb } = getActivePoliciesAndKnowledge();
  const studentCtx = getScopedStudentContext(user);
  const sources: Array<{ title: string; reference: string; url: string }> = [];

  // Check if user explicitly asks for human employee
  const wantsHuman = /(موظف|بشري|تحدث مع|دعم|شكوى|مشكلة|human|agent|employee|staff|talk to|support)/i.test(q);

  // Check if student asks about personal status or balance/payments
  const asksStatus = /(حالة طلب|طلبي|متابعة|الرقم المرجعي|status|application|my request|ref)/i.test(q);
  const asksBalance = /(قسط|أقساط|رصيد|متبقي|مدفوع|حسابي|دفع|balance|tuition|paid|remaining|payment|fee)/i.test(q);

  if (studentCtx && asksBalance && studentCtx.profile) {
    const p = studentCtx.profile;
    const net = Math.max(0, p.base_tuition_iqd - p.approved_discount_iqd);
    const remaining = Math.max(0, net - p.paid_amount_iqd);
    const fmt = (n: number) => n.toLocaleString('en-US');
    const answer = lang === 'ar'
      ? `ملخص حسابك المالي للعام الدراسي (${p.academic_year_code}) — ${p.college_ar}:\n• القسط الأساسي: ${fmt(p.base_tuition_iqd)} د.ع\n• التخفيض المعتمد: ${fmt(p.approved_discount_iqd)} د.ع\n• الصافي المطلوب: ${fmt(net)} د.ع\n• المدفوع حتى الآن: ${fmt(p.paid_amount_iqd)} د.ع\n• الرصيد المتبقي: ${fmt(remaining)} د.ع\n\nلأي تعديل مالي أو استفسار عن الدفعات، يمكنك التحدث مع موظف قسم الحسابات والمالية مباشرة.`
      : `Your tuition summary for (${p.academic_year_code}) — ${p.college_en}:\n• Base Tuition: ${fmt(p.base_tuition_iqd)} IQD\n• Approved Discount: ${fmt(p.approved_discount_iqd)} IQD\n• Net Tuition: ${fmt(net)} IQD\n• Paid Amount: ${fmt(p.paid_amount_iqd)} IQD\n• Remaining Balance: ${fmt(remaining)} IQD\n\nFor payment arrangements or ledger inquiries, you may connect with a Finance employee.`;
    return {
      answer,
      language: lang,
      sources: [{ title: lang === 'ar' ? 'الحساب المالي للطالب' : 'Student Tuition Ledger', reference: p.university_student_id, url: '#dashboard' }],
      suggestHumanHandoff: wantsHuman,
      mode: 'knowledge_fallback',
    };
  }

  if (studentCtx && asksStatus) {
    if (studentCtx.apps.length === 0) {
      return {
        answer: lang === 'ar'
          ? 'لا توجد لديك طلبات تخفيض مسجلة حالياً في حسابك. يمكنك بدء استمارة تقديم جديدة من قائمة "استمارة التخفيض".'
          : 'You currently have no discount applications on file. You can start a new electronic application from the "Discount Form" tab.',
        language: lang,
        sources: [],
        suggestHumanHandoff: false,
        mode: 'knowledge_fallback',
      };
    }
    const statusLabelsAr: Record<string, string> = {
      draft: 'مسودة غير مرسلة',
      submitted: 'مُقدّم بانتظار التدقيق',
      under_review: 'قيد المراجعة',
      needs_documents: 'بحاجة لاستكمال مستمسكات',
      forwarded_approval: 'محال للموافقة',
      approved: 'موافق عليه',
      rejected: 'مرفوض',
    };
    const lines = studentCtx.apps.map((a) =>
      lang === 'ar'
        ? `• ${a.reference_number || 'مسودة'} (${a.year_code}) — ${a.category_ar || 'غير محدد'}: ${statusLabelsAr[a.status] || a.status}`
        : `• ${a.reference_number || 'Draft'} (${a.year_code}) — ${a.category_en || 'Unspecified'}: ${a.status}`
    );
    return {
      answer: (lang === 'ar' ? 'حالة طلباتك المسجلة في حسابك:\n' : 'Status of your recorded applications:\n') + lines.join('\n'),
      language: lang,
      sources: [{ title: lang === 'ar' ? 'متابعة الطلبات' : 'Application Tracking', reference: 'UniFees Portal', url: '#applications' }],
      suggestHumanHandoff: wantsHuman,
      mode: 'knowledge_fallback',
    };
  }

  // Match specific discount policy if mentioned
  const matchedPolicy = policies.find((p) => {
    const haystack = `${p.category_ar} ${p.category_en} ${p.eligibility_conditions_ar} ${p.eligibility_conditions_en}`.toLowerCase();
    const tokens = q.split(/\s+/).filter((t) => t.length >= 3);
    return tokens.some((tok) => haystack.includes(tok));
  });

  if (matchedPolicy) {
    const valStr = matchedPolicy.discount_type === 'percentage'
      ? `${matchedPolicy.discount_value}%`
      : `${Number(matchedPolicy.discount_value).toLocaleString('en-US')} IQD`;
    const answer = lang === 'ar'
      ? `سياسة "${matchedPolicy.category_ar}" للعام الدراسي (${currentYear?.code || ''}):\n• مقدار التخفيض المعتمد: ${valStr} (بحد أقصى ${Number(matchedPolicy.max_discount_iqd).toLocaleString('en-US')} د.ع)\n• الشروط: ${matchedPolicy.eligibility_conditions_ar}\n• فترة التقديم: من ${matchedPolicy.open_date} إلى ${matchedPolicy.close_date}\n\nتنويه: هذه المعلومات وفق الضوابط المعلنة حالياً والقرار النهائي يتم بعد تدقيق الوثائق من اللجان المختصة.`
      : `Policy "${matchedPolicy.category_en}" (${currentYear?.code || ''}):\n• Configured Discount: ${valStr} (max ${Number(matchedPolicy.max_discount_iqd).toLocaleString('en-US')} IQD)\n• Conditions: ${matchedPolicy.eligibility_conditions_en}\n• Window: ${matchedPolicy.open_date} to ${matchedPolicy.close_date}\n\nNote: Final approval is issued only by authorized university committees after document verification.`;
    return {
      answer,
      language: lang,
      sources: [{
        title: lang === 'ar' ? matchedPolicy.category_ar : matchedPolicy.category_en,
        reference: lang === 'ar' ? matchedPolicy.policy_reference_ar : matchedPolicy.policy_reference_en,
        url: matchedPolicy.source_document_url || 'https://uowa.edu.iq/arabic/discount-guidelines',
      }],
      suggestHumanHandoff: wantsHuman,
      mode: 'knowledge_fallback',
    };
  }

  // Match Knowledge Base articles by keyword overlap
  let bestArticle: Record<string, any> | null = null;
  let bestScore = 0;
  const queryWords = q.split(/[\s،؟?!.,]+/).filter((w) => w.length >= 2);

  for (const art of kb) {
    const textPool = `${art.title_ar} ${art.title_en} ${art.keywords_ar} ${art.keywords_en} ${art.content_ar} ${art.content_en}`.toLowerCase();
    let score = 0;
    for (const w of queryWords) {
      if (textPool.includes(w)) score += 1;
    }
    if (score > bestScore) {
      bestScore = score;
      bestArticle = art;
    }
  }

  if (bestArticle && bestScore > 0) {
    sources.push({
      title: lang === 'ar' ? bestArticle.title_ar : bestArticle.title_en,
      reference: bestArticle.policy_reference || 'UniFees Knowledge Base',
      url: bestArticle.source_url || 'https://uowa.edu.iq/faq/',
    });
    return {
      answer: lang === 'ar' ? bestArticle.content_ar : bestArticle.content_en,
      language: lang,
      sources,
      suggestHumanHandoff: wantsHuman || bestArticle.category === 'support',
      mode: 'knowledge_fallback',
    };
  }

  // Uncertain -> Honest fallback + recommend human handoff
  return {
    answer: lang === 'ar'
      ? 'لا تتوفر لدي إجابة مؤكدة ومحددة لهذا الاستفسار في قاعدة المعرفة المعتمدة حالياً، ولا يمكنني تخمين نسب أو شروط غير موثقة. يمكنك الضغط على زر "التحدث مع موظف" للتواصل المباشر مع القسم المختص في جامعة وارث الأنبياء (عليه السلام).'
      : 'I do not have a verified answer for that specific inquiry in the approved university knowledge base, and I cannot invent policy terms or figures. Please click "Talk to an Employee" to connect directly with the appropriate university department.',
    language: lang,
    sources: [],
    suggestHumanHandoff: true,
    mode: 'knowledge_fallback',
  };
}

export async function askUniFeesAssistant(
  question: string,
  history: Array<{ sender: 'student' | 'bot'; text: string }>,
  user?: AuthUser
): Promise<ChatbotResponse> {
  const lang = detectLanguage(question);
  const apiKey = process.env.GEMINI_API_KEY;

  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return runRuleBasedFallback(question, lang, user);
  }

  try {
    const { currentYear, policies, kb } = getActivePoliciesAndKnowledge();
    const studentCtx = getScopedStudentContext(user);

    const policyDigest = policies.map((p) => ({
      category_ar: p.category_ar,
      category_en: p.category_en,
      discount: p.discount_type === 'percentage' ? `${p.discount_value}%` : `${p.discount_value} IQD`,
      max_discount_iqd: p.max_discount_iqd,
      study_type_restriction: p.study_type_restriction,
      window: `${p.open_date} to ${p.close_date}`,
      conditions_ar: p.eligibility_conditions_ar,
      conditions_en: p.eligibility_conditions_en,
      reference_ar: p.policy_reference_ar,
      url: p.source_document_url,
    }));

    const kbDigest = kb.map((k) => ({
      title_ar: k.title_ar,
      title_en: k.title_en,
      content_ar: k.content_ar,
      content_en: k.content_en,
      reference: k.policy_reference,
      url: k.source_url,
    }));

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: { 'User-Agent': 'aistudio-build' },
      },
    });

    const systemInstruction = `You are "UniFees Assistant", the official bilingual student support assistant for University of Warith Al-Anbiyaa (جامعة وارث الأنبياء عليه السلام) in Iraq.
STRICT RULES:
1. Respond in clear Iraqi-friendly/formal Arabic if the user asks in Arabic, or clear English if the user asks in English.
2. NEVER invent discount percentages, deadlines, amounts, or requirements. Rely EXCLUSIVELY on the provided active policies (${currentYear?.code || ''}) and approved knowledge base articles.
3. NEVER make final approval or rejection decisions—always state that authorized university staff/committees issue final approvals.
4. NEVER reveal or speculate about any other student's personal or financial data. Only use the authenticated student's own scoped summary if provided below.
5. If the answer is not in the knowledge base or policies, clearly state that you do not know and recommend clicking "التحدث مع موظف" (Talk to an Employee).
6. Keep answers concise, accurate, structured, and cite the relevant policy reference or URL when applicable.

ACTIVE POLICIES FOR ${currentYear?.code || 'CURRENT YEAR'}:
${JSON.stringify(policyDigest)}

APPROVED KNOWLEDGE BASE:
${JSON.stringify(kbDigest)}

AUTHENTICATED STUDENT OWN CONTEXT (PRIVATE TO THIS USER ONLY):
${studentCtx ? JSON.stringify(studentCtx) : 'Guest / Not signed in as a student'}`;

    const recentHistory = history.slice(-6).map((h) => `${h.sender === 'student' ? 'Student' : 'Assistant'}: ${h.text}`).join('\n');
    const prompt = `${recentHistory ? recentHistory + '\n' : ''}Student: ${question}`;

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: prompt,
      config: { systemInstruction },
    });

    const text = response.text?.trim();
    if (!text) {
      return runRuleBasedFallback(question, lang, user);
    }

    const suggestsHuman = /(موظف|التحدث مع|لا أعلم|لا تتوفر|human|employee|staff|talk to)/i.test(text);
    const matchedSources = kb
      .filter((k) => text.includes(k.title_ar) || text.includes(k.title_en) || (k.policy_reference && text.includes(k.policy_reference)))
      .slice(0, 2)
      .map((k) => ({
        title: lang === 'ar' ? k.title_ar : k.title_en,
        reference: k.policy_reference || 'UniFees KB',
        url: k.source_url || 'https://uowa.edu.iq/arabic/discount-guidelines',
      }));

    return {
      answer: text,
      language: lang,
      sources: matchedSources,
      suggestHumanHandoff: suggestsHuman,
      mode: 'ai',
    };
  } catch (err) {
    console.warn('Gemini chatbot fallback triggered:', err instanceof Error ? err.message : err);
    return runRuleBasedFallback(question, lang, user);
  }
}
