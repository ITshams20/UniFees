import ExcelJS from 'exceljs';
import type { Response } from 'express';
import { db } from './db.ts';

export async function exportApplicationsExcel(res: Response, lang: 'ar' | 'en', includeDemo: boolean): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'UniFees — University of Warith Al-Anbiyaa';
  workbook.created = new Date();

  const sheet = workbook.addWorksheet(lang === 'ar' ? 'تقرير الطلبات والأجور' : 'Applications & Tuition', {
    views: [{ rightToLeft: lang === 'ar' }],
  });

  sheet.columns = [
    { header: lang === 'ar' ? 'الرقم الجامعي' : 'Student ID', key: 'student_id', width: 22 },
    { header: lang === 'ar' ? 'اسم الطالب' : 'Student Name', key: 'student_name', width: 28 },
    { header: lang === 'ar' ? 'الكلية' : 'College', key: 'college', width: 28 },
    { header: lang === 'ar' ? 'القسم / البرنامج' : 'Department', key: 'department', width: 28 },
    { header: lang === 'ar' ? 'نوع الدراسة' : 'Study Type', key: 'study_type', width: 14 },
    { header: lang === 'ar' ? 'المرحلة' : 'Stage', key: 'stage', width: 10 },
    { header: lang === 'ar' ? 'العام الدراسي' : 'Academic Year', key: 'academic_year', width: 14 },
    { header: lang === 'ar' ? 'القسط الأصلي (د.ع)' : 'Original Tuition (IQD)', key: 'base_tuition', width: 20 },
    { header: lang === 'ar' ? 'فئة التخفيض' : 'Discount Category', key: 'discount_category', width: 28 },
    { header: lang === 'ar' ? 'نسبة التخفيض' : 'Discount %', key: 'discount_percent', width: 14 },
    { header: lang === 'ar' ? 'مبلغ التخفيض (د.ع)' : 'Discount Amount (IQD)', key: 'discount_amount', width: 20 },
    { header: lang === 'ar' ? 'صافي القسط (د.ع)' : 'Net Tuition (IQD)', key: 'net_tuition', width: 20 },
    { header: lang === 'ar' ? 'المبلغ المدفوع (د.ع)' : 'Amount Paid (IQD)', key: 'paid_amount', width: 20 },
    { header: lang === 'ar' ? 'المبلغ المتبقي (د.ع)' : 'Remaining Balance (IQD)', key: 'remaining_balance', width: 20 },
    { header: lang === 'ar' ? 'حالة الطلب' : 'Application Status', key: 'status', width: 18 },
    { header: lang === 'ar' ? 'تاريخ التقديم' : 'Submission Date', key: 'submitted_at', width: 20 },
    { header: lang === 'ar' ? 'تصنيف البيانات' : 'Data Source', key: 'classification', width: 16 },
  ];

  // Style header row
  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F2744' } };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' };
  headerRow.height = 24;

  const rows = db.prepare(`
    SELECT sp.university_student_id, u.full_name_ar, u.full_name_en,
           c.name_ar as col_ar, c.name_en as col_en,
           d.name_ar as dept_ar, d.name_en as dept_en,
           sp.study_type, sp.academic_stage, ay.code as year_code,
           sp.base_tuition_iqd, sp.approved_discount_iqd, sp.paid_amount_iqd,
           sp.data_classification, sp.is_demo,
           sa.reference_number, sa.status as app_status, sa.submitted_at,
           p.category_ar, p.category_en, pv.discount_type, pv.discount_value
    FROM student_profiles sp
    JOIN users u ON u.id = sp.user_id
    JOIN colleges c ON c.id = sp.college_id
    JOIN departments d ON d.id = sp.department_id
    JOIN academic_years ay ON ay.id = sp.academic_year_id
    LEFT JOIN student_applications sa ON sa.id = (
      SELECT id FROM student_applications WHERE student_user_id = sp.user_id ORDER BY updated_at DESC LIMIT 1
    )
    LEFT JOIN discount_policies p ON p.id = sa.policy_id
    LEFT JOIN discount_policy_versions pv ON pv.id = sa.policy_version_id
    WHERE (? = 1 OR sp.is_demo = 0)
    ORDER BY c.id ASC, sp.university_student_id ASC
  `).all(includeDemo ? 1 : 0) as Array<Record<string, any>>;

  for (const r of rows) {
    const net = Math.max(0, Number(r.base_tuition_iqd) - Number(r.approved_discount_iqd));
    const rem = Math.max(0, net - Number(r.paid_amount_iqd));
    sheet.addRow({
      student_id: r.university_student_id,
      student_name: lang === 'ar' ? r.full_name_ar : r.full_name_en,
      college: lang === 'ar' ? r.col_ar : r.col_en,
      department: lang === 'ar' ? r.dept_ar : r.dept_en,
      study_type: r.study_type === 'evening' ? (lang === 'ar' ? 'مسائي' : 'Evening') : (lang === 'ar' ? 'صباحي' : 'Morning'),
      stage: r.academic_stage,
      academic_year: r.year_code,
      base_tuition: Number(r.base_tuition_iqd),
      discount_category: (lang === 'ar' ? r.category_ar : r.category_en) || (lang === 'ar' ? 'بدون تخفيض' : 'None'),
      discount_percent: r.discount_type === 'percentage' ? `${r.discount_value}%` : '-',
      discount_amount: Number(r.approved_discount_iqd),
      net_tuition: net,
      paid_amount: Number(r.paid_amount_iqd),
      remaining_balance: rem,
      status: r.app_status || (lang === 'ar' ? 'لا يوجد طلب' : 'No Application'),
      submitted_at: r.submitted_at || '-',
      classification: r.is_demo ? 'DEMO DATA' : 'LIVE DATA',
    });
  }

  // Format numeric currency columns
  ['base_tuition', 'discount_amount', 'net_tuition', 'paid_amount', 'remaining_balance'].forEach((key) => {
    sheet.getColumn(key).numFmt = '#,##0';
  });

  // Add Summary Sheet
  const summarySheet = workbook.addWorksheet(lang === 'ar' ? 'ملخص الكليات' : 'College Summary', {
    views: [{ rightToLeft: lang === 'ar' }],
  });
  summarySheet.columns = [
    { header: lang === 'ar' ? 'الكلية' : 'College', key: 'college', width: 32 },
    { header: lang === 'ar' ? 'عدد الطلبة' : 'Students', key: 'students', width: 14 },
    { header: lang === 'ar' ? 'إجمالي الأجور (د.ع)' : 'Total Tuition', key: 'total_base', width: 22 },
    { header: lang === 'ar' ? 'إجمالي التخفيضات (د.ع)' : 'Total Discounts', key: 'total_disc', width: 22 },
    { header: lang === 'ar' ? 'إجمالي المدفوع (د.ع)' : 'Total Paid', key: 'total_paid', width: 22 },
  ];
  summarySheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  summarySheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F2744' } };

  const colStats = db.prepare(`
    SELECT c.name_ar, c.name_en, COUNT(sp.user_id) as cnt,
           COALESCE(SUM(sp.base_tuition_iqd), 0) as total_base,
           COALESCE(SUM(sp.approved_discount_iqd), 0) as total_disc,
           COALESCE(SUM(sp.paid_amount_iqd), 0) as total_paid
    FROM colleges c
    LEFT JOIN student_profiles sp ON sp.college_id = c.id AND (? = 1 OR sp.is_demo = 0)
    GROUP BY c.id
    ORDER BY c.id ASC
  `).all(includeDemo ? 1 : 0) as Array<Record<string, any>>;

  for (const cs of colStats) {
    summarySheet.addRow({
      college: lang === 'ar' ? cs.name_ar : cs.name_en,
      students: cs.cnt,
      total_base: cs.total_base,
      total_disc: cs.total_disc,
      total_paid: cs.total_paid,
    });
  }

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="UniFees-Report-${new Date().toISOString().slice(0, 10)}.xlsx"`);
  await workbook.xlsx.write(res);
  res.end();
}

export async function generateImportTemplateExcel(res: Response): Promise<void> {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Students_Import_Template', { views: [{ rightToLeft: true }] });
  sheet.columns = [
    { header: 'university_student_id', key: 'university_student_id', width: 22 },
    { header: 'full_name_ar', key: 'full_name_ar', width: 28 },
    { header: 'full_name_en', key: 'full_name_en', width: 26 },
    { header: 'phone', key: 'phone', width: 16 },
    { header: 'email', key: 'email', width: 26 },
    { header: 'college_code', key: 'college_code', width: 14 },
    { header: 'department_name_en', key: 'department_name_en', width: 28 },
    { header: 'study_type', key: 'study_type', width: 12 },
    { header: 'academic_stage', key: 'academic_stage', width: 14 },
    { header: 'academic_year_code', key: 'academic_year_code', width: 18 },
    { header: 'base_tuition_iqd', key: 'base_tuition_iqd', width: 18 },
  ];
  sheet.addRow({
    university_student_id: 'UOWA-2026-90001',
    full_name_ar: 'نموذج طالب مستورد',
    full_name_en: 'Sample Imported Student',
    phone: '07700001122',
    email: 'sample@uowa.demo',
    college_code: 'CSIT',
    department_name_en: 'Information Technology',
    study_type: 'morning',
    academic_stage: 1,
    academic_year_code: '2026-2027',
    base_tuition_iqd: 2500000,
  });

  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', 'attachment; filename="UniFees-Students-Template.xlsx"');
  await workbook.xlsx.write(res);
  res.end();
}

export interface ParsedImportRow {
  rowNumber: number;
  university_student_id: string;
  full_name_ar: string;
  full_name_en: string;
  phone: string;
  email: string;
  college_code: string;
  department_name_en: string;
  study_type: 'morning' | 'evening';
  academic_stage: number;
  academic_year_code: string;
  base_tuition_iqd: number;
  valid: boolean;
  errors: string[];
  resolvedCollegeId?: number;
  resolvedDepartmentId?: number;
  resolvedYearId?: number;
}

export async function parseAndValidateExcelImport(buffer: Buffer): Promise<ParsedImportRow[]> {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer as any);
  const sheet = workbook.worksheets[0];
  if (!sheet) throw new Error('Excel file has no worksheets');

  const headerRow = sheet.getRow(1);
  const colIndexByName = new Map<string, number>();
  headerRow.eachCell((cell, colNumber) => {
    colIndexByName.set(String(cell.value || '').trim().toLowerCase(), colNumber);
  });

  const requiredCols = ['university_student_id', 'full_name_ar', 'college_code', 'department_name_en', 'academic_year_code'];
  for (const rc of requiredCols) {
    if (!colIndexByName.has(rc)) {
      throw new Error(`Missing required column: ${rc}`);
    }
  }

  const colleges = db.prepare(`SELECT id, code FROM colleges`).all() as Array<{ id: number; code: string }>;
  const departments = db.prepare(`SELECT id, college_id, name_en, name_ar FROM departments`).all() as Array<{ id: number; college_id: number; name_en: string; name_ar: string }>;
  const years = db.prepare(`SELECT id, code FROM academic_years`).all() as Array<{ id: number; code: string }>;
  const existingIds = new Set(
    (db.prepare(`SELECT university_student_id FROM student_profiles`).all() as Array<{ university_student_id: string }>).map((r) =>
      r.university_student_id.toUpperCase()
    )
  );
  const seenInFile = new Set<string>();

  const results: ParsedImportRow[] = [];
  sheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const getCell = (col: string) => {
      const idx = colIndexByName.get(col);
      return idx ? String(row.getCell(idx).value ?? '').trim() : '';
    };

    const uniId = getCell('university_student_id');
    const nameAr = getCell('full_name_ar');
    const nameEn = getCell('full_name_en') || nameAr;
    const phone = getCell('phone');
    const email = getCell('email');
    const collegeCode = getCell('college_code').toUpperCase();
    const deptName = getCell('department_name_en');
    const studyRaw = getCell('study_type').toLowerCase();
    const studyType: 'morning' | 'evening' = studyRaw === 'evening' ? 'evening' : 'morning';
    const stage = Number(getCell('academic_stage') || 1);
    const yearCode = getCell('academic_year_code');
    const tuition = Number(getCell('base_tuition_iqd') || 0);

    if (!uniId && !nameAr) return;

    const errors: string[] = [];
    if (!uniId) errors.push('Missing university_student_id');
    if (!nameAr) errors.push('Missing full_name_ar');
    if (existingIds.has(uniId.toUpperCase())) errors.push('Student ID already exists in database');
    if (seenInFile.has(uniId.toUpperCase())) errors.push('Duplicate Student ID inside file');
    seenInFile.add(uniId.toUpperCase());

    const col = colleges.find((c) => c.code.toUpperCase() === collegeCode);
    if (!col) errors.push(`Unknown college_code: ${collegeCode}`);

    const dept = col
      ? departments.find(
          (d) => d.college_id === col.id && (d.name_en.toLowerCase() === deptName.toLowerCase() || d.name_ar === deptName)
        )
      : undefined;
    if (col && !dept) errors.push(`Department not found in college ${collegeCode}: ${deptName}`);

    const yr = years.find((y) => y.code === yearCode);
    if (!yr) errors.push(`Unknown academic_year_code: ${yearCode}`);

    if (!Number.isFinite(tuition) || tuition < 0) errors.push('Invalid base_tuition_iqd');
    if (!Number.isInteger(stage) || stage < 1 || stage > 6) errors.push('Invalid academic_stage (1-6)');

    results.push({
      rowNumber,
      university_student_id: uniId,
      full_name_ar: nameAr,
      full_name_en: nameEn,
      phone,
      email,
      college_code: collegeCode,
      department_name_en: deptName,
      study_type: studyType,
      academic_stage: stage,
      academic_year_code: yearCode,
      base_tuition_iqd: tuition,
      valid: errors.length === 0,
      errors,
      resolvedCollegeId: col?.id,
      resolvedDepartmentId: dept?.id,
      resolvedYearId: yr?.id,
    });
  });

  return results;
}
