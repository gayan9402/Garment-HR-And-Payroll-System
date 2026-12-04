import { jsPDF } from 'jspdf';

export interface ReportRow {
  employee_code: string;
  full_name: string;
  department: string;
  basic_salary: number;
  overtime: number;
  deductions: number;
  epf_employee: number;
  etf_employer: number;
  taxable: number;
  apit: number;
  net_pay: number;
}

export interface ReportData {
  rows: ReportRow[];
  month: number;
  year: number;
  orgName: string;
}

const FONT = 'helvetica';

function fmt(n: number) {
  return n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function moneyRight(doc: jsPDF, text: string, rightX: number, y: number) {
  doc.text(text, rightX, y, { align: 'right' });
}

function header(doc: jsPDF, title: string, subtitle: string) {
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, w, 26, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont(FONT, 'bold');
  doc.setFontSize(14);
  doc.text('StitchLine HRMS', 14, 11);
  doc.setFont(FONT, 'normal');
  doc.setFontSize(9);
  doc.setTextColor(200, 205, 215);
  doc.text(title, 14, 18);
  doc.setFontSize(8);
  doc.text(new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), w - 14, 11, { align: 'right' });

  doc.setTextColor(15, 23, 42);
  doc.setFont(FONT, 'bold');
  doc.setFontSize(12);
  doc.text(subtitle, 14, 36);
  doc.setFont(FONT, 'normal');
}

function footer(doc: jsPDF, note: string) {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  doc.setFontSize(7);
  doc.setTextColor(120, 130, 145);
  doc.text(note, w / 2, h - 8, { align: 'center' });
}

type PdfColumn = { label: string; x: number; align?: 'right' };

function tableHeader(doc: jsPDF, cols: PdfColumn[], y: number) {
  const w = doc.internal.pageSize.getWidth();
  doc.setFillColor(241, 245, 249);
  doc.rect(14, y - 5, w - 28, 7, 'F');
  doc.setFontSize(8);
  doc.setFont(FONT, 'bold');
  doc.setTextColor(71, 85, 105);
  cols.forEach((c) => {
    if (c.align === 'right') moneyRight(doc, c.label, c.x, y);
    else doc.text(c.label, c.x, y);
  });
  return y + 8;
}

/**
 * Sri Lankan APIT (Alternative Payee Income Tax) progressive estimate.
 * Uses the annual threshold of LKR 1,200,000 (from 2025/26 tax year),
 * divided into a monthly threshold of LKR 100,000.
 * Brackets on monthly taxable income above the threshold:
 *   first 91,667 -> 6%, next 66,667 -> 12%, next 83,333 -> 18%,
 *   next 100,000 -> 24%, next 100,000 -> 30%, remainder -> 36%
 */
export function estimateAPIT(taxableMonthly: number): number {
  const threshold = 100_000;
  if (taxableMonthly <= threshold) return 0;
  const t = taxableMonthly - threshold;
  let tax = 0;
  const brackets: Array<[number, number]> = [
    [91_667, 0.06],
    [66_667, 0.12],
    [83_333, 0.18],
    [100_000, 0.24],
    [100_000, 0.30],
    [Infinity, 0.36],
  ];
  let remaining = t;
  for (const [size, rate] of brackets) {
    const portion = Math.min(remaining, size);
    tax += portion * rate;
    remaining -= portion;
    if (remaining <= 0) break;
  }
  return Math.round(tax * 100) / 100;
}

// Shared column layout
const COLS = {
  code: { label: 'CODE', x: 14 },
  name: { label: 'NAME', x: 34 },
  dept: { label: 'DEPT', x: 76 },
  basic: { label: 'BASIC', x: 110, align: 'right' as const },
  ot: { label: 'OT', x: 132, align: 'right' as const },
  ded: { label: 'DEDUCT', x: 152, align: 'right' as const },
  epfEe: { label: 'EPF-EE', x: 172, align: 'right' as const },
  etfEr: { label: 'ETF-ER', x: 192, align: 'right' as const },
};

const PAGE_MAX_Y = 273;

function ensureSpace(doc: jsPDF, y: number, cols: PdfColumn[]): number {
  if (y > PAGE_MAX_Y) {
    doc.addPage();
    return tableHeader(doc, cols, 20);
  }
  return y;
}

function reportTotals(rows: ReportRow[]) {
  return rows.reduce(
    (acc, r) => ({
      basic: acc.basic + r.basic_salary,
      ot: acc.ot + r.overtime,
      ded: acc.ded + r.deductions,
      epfEe: acc.epfEe + r.epf_employee,
      etfEr: acc.etfEr + r.etf_employer,
      apit: acc.apit + r.apit,
      net: acc.net + r.net_pay,
    }),
    { basic: 0, ot: 0, ded: 0, epfEe: 0, etfEr: 0, apit: 0, net: 0 }
  );
}

function printRow(doc: jsPDF, r: ReportRow, y: number, cols: Partial<typeof COLS>) {
  doc.setFont(FONT, 'normal');
  doc.setFontSize(9);
  doc.setTextColor(30, 41, 59);
  doc.text(r.employee_code, cols.code!.x, y);
  doc.text(r.full_name.slice(0, 24), cols.name!.x, y);
  doc.setTextColor(100, 116, 139);
  doc.text((r.department || '—').slice(0, 10), cols.dept!.x, y);
  doc.setTextColor(30, 41, 59);
  moneyRight(doc, fmt(r.basic_salary), cols.basic!.x, y);
  if (r.overtime > 0) {
    doc.setTextColor(13, 148, 136);
    moneyRight(doc, `+${fmt(r.overtime)}`, cols.ot!.x, y);
  }
  if (r.deductions > 0) {
    doc.setTextColor(185, 28, 28);
    moneyRight(doc, `-${fmt(r.deductions)}`, cols.ded!.x, y);
  }
  doc.setTextColor(30, 41, 59);
  moneyRight(doc, fmt(r.epf_employee), cols.epfEe!.x, y);
  moneyRight(doc, fmt(r.etf_employer), cols.etfEr!.x, y);
}

function printTotals(doc: jsPDF, totals: ReturnType<typeof reportTotals>, y: number, cols: Partial<typeof COLS>, extra?: { label: string; x: number; value: string }) {
  doc.setFont(FONT, 'bold');
  doc.setFontSize(9);
  doc.setDrawColor(148, 163, 184);
  doc.line(14, y - 4, doc.internal.pageSize.getWidth() - 14, y - 4);
  let yy = y + 2;
  doc.setTextColor(15, 23, 42);
  doc.text('TOTALS', cols.code!.x, yy);
  moneyRight(doc, fmt(totals.basic), cols.basic!.x, yy);
  doc.setTextColor(13, 148, 136);
  moneyRight(doc, `+${fmt(totals.ot)}`, cols.ot!.x, yy);
  doc.setTextColor(185, 28, 28);
  moneyRight(doc, `-${fmt(totals.ded)}`, cols.ded!.x, yy);
  doc.setTextColor(30, 41, 59);
  moneyRight(doc, fmt(totals.epfEe), cols.epfEe!.x, yy);
  moneyRight(doc, fmt(totals.etfEr), cols.etfEr!.x, yy);
  if (extra) {
    doc.setTextColor(15, 23, 42);
    doc.text(extra.label, extra.x - 40, yy);
    moneyRight(doc, extra.value, extra.x, yy);
  }
  return yy;
}

/** Monthly payroll summary report */
export function generatePayrollReport(data: ReportData) {
  const doc = new jsPDF();
  const cols = { ...COLS, net: { label: 'NET PAY', x: 202, align: 'right' as const } };
  const monthName = ['January','February','March','April','May','June','July','August','September','October','November','December'][data.month - 1];
  header(doc, 'Monthly Payroll Summary', `${data.orgName} — ${monthName} ${data.year}`);

  let y = tableHeader(doc, Object.values(cols), 46);
  data.rows.forEach((r) => {
    y = ensureSpace(doc, y, Object.values(cols));
    printRow(doc, r, y, cols);
    doc.setTextColor(21, 128, 61);
    doc.setFont(FONT, 'bold');
    moneyRight(doc, fmt(r.net_pay), cols.net.x, y);
    doc.setFont(FONT, 'normal');
    y += 6.5;
  });
  y = printTotals(doc, reportTotals(data.rows), y + 2, cols);
  doc.setTextColor(21, 128, 61);
  moneyRight(doc, fmt(reportTotals(data.rows).net), cols.net.x, y);

  footer(doc, 'System-generated monthly payroll summary.');
  doc.save(`payroll-report-${data.year}-${String(data.month).padStart(2, '0')}.pdf`);
}

/** EPF/ETF contributions report */
export function generateEpfEtfReport(data: ReportData) {
  const doc = new jsPDF();
  const cols = {
    code: COLS.code,
    name: COLS.name,
    basic: { label: 'EPF BASIS', x: 100, align: 'right' as const },
    epfEe: { label: 'EPF 8%', x: 130, align: 'right' as const },
    epfEr: { label: 'EPF 12%', x: 158, align: 'right' as const },
    etfEr: { label: 'ETF 3%', x: 184, align: 'right' as const },
    total: { label: 'TOTAL TO REMIT', x: 206, align: 'right' as const },
  };
  const monthName = ['January','February','March','April','May','June','July','August','September','October','November','December'][data.month - 1];
  header(doc, 'EPF / ETF Contributions', `${data.orgName} — ${monthName} ${data.year}`);

  let y = tableHeader(doc, Object.values(cols), 46);
  data.rows.forEach((r) => {
    y = ensureSpace(doc, y, Object.values(cols));
    doc.setFont(FONT, 'normal');
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    doc.text(r.employee_code, cols.code.x, y);
    doc.text(r.full_name.slice(0, 30), cols.name.x, y);
    moneyRight(doc, fmt(r.basic_salary + r.overtime), cols.basic.x, y);
    moneyRight(doc, fmt(r.epf_employee), cols.epfEe.x, y);
    moneyRight(doc, fmt(r.epf_employee * 1.5), cols.epfEr.x, y); // 12% = 1.5 x 8%
    moneyRight(doc, fmt(r.etf_employer), cols.etfEr.x, y);
    doc.setFont(FONT, 'bold');
    moneyRight(doc, fmt(r.epf_employee + r.epf_employee * 1.5 + r.etf_employer), cols.total.x, y);
    doc.setFont(FONT, 'normal');
    y += 6.5;
  });

  const t = reportTotals(data.rows);
  y = printTotals(doc, t, y + 2, cols);
  doc.setTextColor(21, 128, 61);
  moneyRight(doc, fmt(t.epfEe + t.epfEe * 1.5 + t.etfEr), cols.total.x, y);

  footer(doc, 'EPF: employee 8% + employer 12% on (salary + overtime). ETF: employer 3%. Rates from system settings.');
  doc.save(`epf-etf-report-${data.year}-${String(data.month).padStart(2, '0')}.pdf`);
}

/** APIT tax report */
export function generateTaxReport(data: ReportData) {
  const doc = new jsPDF();
  const cols = {
    code: COLS.code,
    name: COLS.name,
    taxable: { label: 'TAXABLE (MONTHLY)', x: 110, align: 'right' as const },
    apit: { label: 'APIT', x: 145, align: 'right' as const },
    basis: { label: 'BASIS', x: 175, align: 'right' as const },
    net: { label: 'NET PAY', x: 205, align: 'right' as const },
  };
  const monthName = ['January','February','March','April','May','June','July','August','September','October','November','December'][data.month - 1];
  header(doc, 'APIT Tax Report', `${data.orgName} — ${monthName} ${data.year}`);

  let y = tableHeader(doc, Object.values(cols), 46);
  data.rows.forEach((r) => {
    y = ensureSpace(doc, y, Object.values(cols));
    doc.setFont(FONT, 'normal');
    doc.setFontSize(9);
    doc.setTextColor(30, 41, 59);
    doc.text(r.employee_code, cols.code.x, y);
    doc.text(r.full_name.slice(0, 30), cols.name.x, y);
    moneyRight(doc, fmt(r.taxable), cols.taxable.x, y);
    doc.setTextColor(185, 28, 28);
    moneyRight(doc, fmt(r.apit), cols.apit.x, y);
    doc.setTextColor(100, 116, 139);
    doc.text(r.taxable <= 100_000 ? 'Below threshold' : 'Progressive', cols.basis.x - 10, y, { align: 'right' });
    doc.setTextColor(21, 128, 61);
    doc.setFont(FONT, 'bold');
    moneyRight(doc, fmt(r.net_pay), cols.net.x, y);
    doc.setFont(FONT, 'normal');
    y += 6.5;
  });

  const t = reportTotals(data.rows);
  y = printTotals(doc, t, y + 2, cols, { label: 'TOTAL APIT:', x: 145, value: fmt(t.apit) });

  footer(doc, 'APIT estimate using 2025/26 progressive tax table (monthly threshold LKR 100,000). Not a substitute for registered APIT advice.');
  doc.save(`apit-tax-report-${data.year}-${String(data.month).padStart(2, '0')}.pdf`);
}
