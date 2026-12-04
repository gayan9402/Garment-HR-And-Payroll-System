import { jsPDF } from 'jspdf';

interface DeductionLine {
  id: string;
  days_deducted: number;
  daily_rate: number;
  amount: number;
  description: string;
}

interface EmployeeLite {
  id: string;
  full_name: string;
  employee_code: string;
  basic_salary: number;
  department: { id: string; name: string } | null;
}

export interface PayrollRow {
  employee: EmployeeLite;
  deductions: DeductionLine[];
  overtime?: { hours: number; amount: number } | null;
}

const FONT = 'helvetica';

function fmt(n: number) {
  return n.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function moneyRight(doc: jsPDF, text: string, rightX: number, y: number) {
  doc.text(text, rightX, y, { align: 'right' });
}

function drawHeader(doc: jsPDF, title: string, subtitle: string) {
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

function drawFooter(doc: jsPDF) {
  const w = doc.internal.pageSize.getWidth();
  const h = doc.internal.pageSize.getHeight();
  doc.setFontSize(7);
  doc.setTextColor(120, 130, 145);
  doc.text(
    'This is a system-generated document. EPF/ETF contributions are remitted separately by the employer.',
    w / 2, h - 8, { align: 'center' }
  );
}

/** Single-employee payslip PDF */
export function generatePayslipPdf(row: PayrollRow, month: number, year: number, epfRate: number) {
  const doc = new jsPDF();
  const w = doc.internal.pageSize.getWidth();
  const rightX = w - 14;

  drawHeader(doc, 'Employee Payslip', `Payslip — ${row.employee.full_name} (${row.employee.employee_code})`);

  // employee info block
  doc.setFontSize(9);
  doc.setTextColor(70, 80, 95);
  const infoLines: Array<[string, string]> = [
    ['Period', `${['January','February','March','April','May','June','July','August','September','October','November','December'][month - 1]} ${year}`],
    ['Department', row.employee.department?.name ?? '—'],
  ];
  infoLines.forEach(([label, value], i) => {
    const y = 44 + i * 5.5;
    doc.setFont(FONT, 'normal');
    doc.text(`${label}:`, 14, y);
    doc.setFont(FONT, 'bold');
    doc.text(value, 45, y);
  });

  let y = 60;
  doc.setDrawColor(226, 232, 240);
  doc.line(14, y - 4, w - 14, y - 4);

  // Earnings
  doc.setFont(FONT, 'bold');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('EARNINGS', 14, y);
  y += 7;

  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  doc.setFont(FONT, 'normal');
  doc.text('Basic Salary', 18, y);
  moneyRight(doc, `LKR ${fmt(row.employee.basic_salary)}`, rightX, y);
  y += 7;

  const ot = row.overtime?.amount ?? 0;
  if (ot > 0) {
    doc.setFont(FONT, 'normal');
    doc.setFontSize(10);
    doc.setTextColor(30, 41, 59);
    doc.text(`Overtime (${row.overtime?.hours ?? 0} hrs)`, 18, y);
    doc.setTextColor(13, 148, 136);
    moneyRight(doc, `+LKR ${fmt(ot)}`, rightX, y);
    y += 7;
  }

  // Deductions section
  doc.setFont(FONT, 'bold');
  doc.setFontSize(9);
  doc.setTextColor(100, 116, 139);
  doc.text('DEDUCTIONS', 14, y + 2);
  y += 9;

  doc.setFontSize(10);
  if (row.deductions.length === 0) {
    doc.setFont(FONT, 'italic');
    doc.setTextColor(120, 130, 145);
    doc.text('No leave deductions this period', 18, y);
    y += 7;
  } else {
    row.deductions.forEach((d) => {
      doc.setFont(FONT, 'normal');
      doc.setTextColor(30, 41, 59);
      doc.text(String(d.description).slice(0, 70), 18, y);
      doc.setFontSize(7.5);
      doc.setTextColor(120, 130, 145);
      doc.text(`${Number(d.days_deducted)} day(s) x LKR ${fmt(Number(d.daily_rate))}/day`, 18, y + 4);
      doc.setFontSize(10);
      doc.setTextColor(185, 28, 28);
      moneyRight(doc, `-LKR ${fmt(Number(d.amount))}`, rightX, y);
      y += 9;
    });
  }

  const epf = (row.employee.basic_salary + (row.overtime?.amount ?? 0)) * epfRate;
  doc.setFont(FONT, 'normal');
  doc.setFontSize(10);
  doc.setTextColor(30, 41, 59);
  doc.text(`EPF (${Math.round(epfRate * 100)}% employee)`, 18, y);
  doc.setTextColor(185, 28, 28);
  moneyRight(doc, `-LKR ${fmt(epf)}`, rightX, y);
  y += 10;

  // Net pay box
  const net = row.employee.basic_salary + (row.overtime?.amount ?? 0)
    - row.deductions.reduce((s, d) => s + Number(d.amount), 0)
    - epf;

  doc.setFillColor(240, 253, 244);
  doc.setDrawColor(34, 197, 94);
  doc.roundedRect(14, y, w - 28, 12, 2, 2, 'FD');
  doc.setFont(FONT, 'bold');
  doc.setFontSize(11);
  doc.setTextColor(21, 128, 61);
  doc.text('NET PAY', 18, y + 7.5);
  moneyRight(doc, `LKR ${fmt(net)}`, rightX - 4, y + 7.5);

  drawFooter(doc);
  doc.save(`payslip-${row.employee.employee_code}-${year}-${String(month).padStart(2, '0')}.pdf`);
}

/** Monthly payroll summary PDF (all employees) */
export function generatePayrollSummaryPdf(
  rows: PayrollRow[],
  month: number,
  year: number,
  epfRate: number,
  orgName: string
) {
  const doc = new jsPDF();
  const w = doc.internal.pageSize.getWidth();
  const rightX = w - 14;
  const monthName = ['January','February','March','April','May','June','July','August','September','October','November','December'][month - 1];

  drawHeader(doc, 'Monthly Payroll Summary', `${orgName} — ${monthName} ${year}`);

  const colEmp = 14;
  const colDept = 74;
  const colBasic = rightX - 150;
  const colDed = rightX - 105;
  const colEpf = rightX - 58;

  let y = 46;
  // table header
  doc.setFillColor(241, 245, 249);
  doc.rect(14, y - 5, w - 28, 7, 'F');
  doc.setFontSize(8);
  doc.setFont(FONT, 'bold');
  doc.setTextColor(71, 85, 105);
  doc.text('EMPLOYEE', colEmp + 1, y);
  doc.text('DEPARTMENT', colDept, y);
  doc.text('BASIC', colBasic + 22, y, { align: 'right' });
  doc.text('OT PAY', colDed + 18, y, { align: 'right' });
  doc.text('DEDUCTIONS', colEpf - 24, y, { align: 'right' });
  doc.text('EPF', colEpf + 18, y, { align: 'right' });
  doc.text('NET PAY', rightX - 1, y, { align: 'right' });
  y += 8;

  doc.setFont(FONT, 'normal');
  doc.setFontSize(9);

  const totals = { basic: 0, ot: 0, ded: 0, epf: 0, net: 0 };

  rows.forEach((r) => {
    if (y > doc.internal.pageSize.getHeight() - 24) {
      doc.addPage();
      y = 20;
    }
    const ded = r.deductions.reduce((s, d) => s + Number(d.amount), 0);
    const ot = r.overtime?.amount ?? 0;
    const epf = (r.employee.basic_salary + ot) * epfRate;
    const net = r.employee.basic_salary + ot - ded - epf;
    totals.basic += r.employee.basic_salary;
    totals.ot += ot;
    totals.ded += ded;
    totals.epf += epf;
    totals.net += net;

    doc.setTextColor(30, 41, 59);
    doc.text(`${r.employee.full_name} (${r.employee.employee_code})`.slice(0, 42), colEmp, y);
    doc.setTextColor(100, 116, 139);
    doc.text((r.employee.department?.name ?? '—').slice(0, 18), colDept, y);
    doc.setTextColor(30, 41, 59);
    moneyRight(doc, fmt(r.employee.basic_salary), colBasic + 22, y);
    if (ot > 0) {
      doc.setTextColor(13, 148, 136);
      moneyRight(doc, `+${fmt(ot)}`, colDed + 18, y);
    }
    doc.setTextColor(185, 28, 28);
    if (ded > 0) moneyRight(doc, `-${fmt(ded)}`, colEpf - 24, y);
    doc.setTextColor(30, 41, 59);
    moneyRight(doc, fmt(epf), colEpf + 18, y);
    doc.setFont(FONT, 'bold');
    moneyRight(doc, fmt(net), rightX - 1, y);
    doc.setFont(FONT, 'normal');
    y += 6.5;
  });

  // totals row
  y += 2;
  doc.setDrawColor(148, 163, 184);
  doc.line(14, y, w - 14, y);
  y += 6;
  doc.setFont(FONT, 'bold');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text('TOTALS', colEmp, y);
  moneyRight(doc, fmt(totals.basic), colBasic + 22, y);
  doc.setTextColor(13, 148, 136);
  moneyRight(doc, `+${fmt(totals.ot)}`, colDed + 18, y);
  doc.setTextColor(185, 28, 28);
  moneyRight(doc, `-${fmt(totals.ded)}`, colEpf - 24, y);
  doc.setTextColor(30, 41, 59);
  moneyRight(doc, fmt(totals.epf), colEpf + 18, y);
  doc.setTextColor(21, 128, 61);
  moneyRight(doc, fmt(totals.net), rightX - 1, y);

  drawFooter(doc);
  doc.save(`payroll-summary-${orgName.replace(/\s+/g, '-').toLowerCase()}-${year}-${String(month).padStart(2, '0')}.pdf`);
}
