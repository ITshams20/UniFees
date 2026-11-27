# UniFees — جامعة وارث الأنبياء (عليه السلام)
# التقنيات المعتمدة وهيكلة قاعدة البيانات (وفق ملف المشرف المرفق)

## 1. الالتزام الصارم بلغات وتقنيات الملف المرفق فقط
ضمن مجلد `flask_unifees/` تم بناء النسخة المطابقة تماماً لتقرير المشرف بدون إضافة أي لغات أو أطر خارجية (بدون TypeScript أو React أو Node أو JSON APIs):
- **الواجهة الأمامية (Frontend):** HTML5 + CSS3 (`static/css/unifees.css`) + JavaScript خالص (`static/js/unifees.js`) + **Bootstrap 5 RTL** (`templates/*.html`).
- **الواجهة الخلفية (Backend):** **Python + Flask Framework + Flask-Session + Route Decorators RBAC** (`app.py`).
- **قاعدة البيانات (Database):** **SQLite** (`db.py` ← `unifees_flask.db`) مع إمكانية الترقية لـ PostgreSQL.
- **التقارير والاستيراد:** مكتبة **`openpyxl`** لتصدير واستيراد ملفات `.xlsx` الحقيقية.

---

## 2. جداول قاعدة البيانات (نفس جداول الملف + الجداول الإضافية للميزات الجديدة)

### أ) الجداول الستة الأساسية (مطابقة حرفياً لمخطط الصفحة 2 في ملف المشرف):
1. **`Users`** (`user_id`, `username`, `password_hash`, `role` مع إضافة حقول الاسم، البريد، الهاتف، التوثيق `verification_status`)
2. **`Students`** (`student_id`, `user_id`, `full_name`, `email`, `phone` مع إضافة الرقم الجامعي، الكلية، البرنامج، نوع الدراسة، المرحلة)
3. **`Discounts`** (`discount_id`, `discount_name`, `discount_percent`, `description` مع إضافة الحد الأقصى وتواريخ الفتح والمستمسكات المطلوبة)
4. **`DiscountRequests`** (`request_id`, `student_id`, `discount_id`, `submission_date`, `status` مع إضافة الرقم المرجعي وحقول الاستمارة ذات الـ 5 خطوات)
5. **`TuitionFees`** (`fee_id`, `student_id`, `academic_year`, `total`, `discount`, `remaining` + `paid_amount`)
6. **`Payments`** (`payment_id`, `fee_id`, `amount`, `payment_date`, `notes` + `installment_id`, `receipt_number`)

### ب) الجداول الإضافية التي احتاجتها الميزات المضافة فقط:
1. **`Colleges`** و **`AcademicPrograms`**: لحفظ جميع **الكليات الـ 12 والـ 30 برنامجاً أكاديمياً** وتحديد الصباحي/المسائي والأقساط التجريبية.
2. **`AcademicYears`**: لإدارة الأعوام الدراسية المتعددة وربط السياسات بها.
3. **`Installments`**: لجدولة الأقساط الثلاثة للطالب ودعم السداد الجزئي والكامل.
4. **`RequestDocuments`**: لحفظ بيانات المستمسكات المرفوعة (PDF/JPG/PNG) خارج المجلد العام.
5. **`OfficialFormVersions`**: لحفظ إصدارات الاستمارة الرسمية التلقائية ورموز التحقق.
6. **`SupportTickets`** و **`SupportMessages`**: لصندوق الدعم البشري مع الملاحظات الداخلية الخاصة بالموظفين (`is_internal_note = 1`) المحجوبة عن الطالب.
7. **`Notifications`**: لإشعارات تحديث الحالة والتوثيق والمراسلة.
8. **`AuditLogs`**: لسجل التدقيق المالي والإداري.
9. **`KnowledgeBase`**: لقاعدة المعرفة الخاصة بمساعد **UniFees Assistant**.

---

## 3. التشغيل المحلي المباشر لنسخة Flask
```bash
cd flask_unifees
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python db.py
python app.py
# يفتح على http://localhost:5000
```
*(ملاحظة بيئة المعاينة السحابية: خادم المعاينة في Google AI Studio يشغّل Node.js على المنفذ 3000 لعدم توفر `pip` داخل الحاوية، لذلك تم الحفاظ على المعاينة الحية وتجهيز مجلد `flask_unifees/` بالكامل باللغات المعتمدة فقط.)*
