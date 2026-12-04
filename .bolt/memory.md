# Project memory

## Product intent & audience

- Garment HR & Payroll Management System branded "StitchLine"
- Target users: garment factory organizations — Super Admin, HR Admin, Manager, Employee roles
- Core domains: employee management, shifts, attendance (GPS geofencing + QR + manual corrections), payroll, leave, overtime, notifications, audit logging, reporting, settings
- Phase 1 complete (auth, dashboard, employees, settings); overtime, leave, reporting all live; no "Soon" placeholders remain
- Attendance module complete and verified end-to-end: GPS + QR check-in/out with auto-calculated late/early/working-hours/overtime, absent marking, manual entry/corrections with recalculation

## Brand personality & voice

- Professional enterprise HR tool; production-grade, not cookie-cutter
- Clear, functional communication; dashboard-style data presentation

## Visual design & UX direction

- Next.js App Router, Server + Client Components (`"use client"` where hooks used); Tailwind + shadcn/ui; lucide-react icons
- Sidebar dashboard layout; data-heavy pages with metrics cards, charts, searchable/filterable tables
- Attendance page: "Mark Absents" bulk button; table rows clickable for correction; manual entry with times, status, required reason
- Live notification bell: unread badge, real-time updates, severity colors (red=critical, amber=warning, blue=info), click-through
- Leave admin: red "Exceeds balance" badges, over-quota summary banner, approve-dialog warning; employee form warns (not blocks) with days-over detail
- Overtime page: log form with live green pay-preview panel; monthly totals cards; confirmed deletes
- Reports: three tabs (Payroll Summary, EPF/ETF, APIT), each with matching PDF download, month/year selectors, on-screen preview identical to PDF; overtime in teal, deductions in red; totals rows; rate/assumption footers

## Decisions, constraints & rationale

- Schema: notifications, leave_requests, leave_balances, overtime tables
- Leave triggers: critical alert to branch managers + HR + Super Admin on over-quota; low-balance warning to employee at ≤2 days; over-quota requests soft-allowed and flagged
- Overtime: server-side calc — (salary ÷ 30 ÷ 8) × OT multiplier (1.5x from Settings); max 12 hrs/day, one entry/employee/day, no future dates, audit-logged; HR/Super Admin only
- Payroll: net = salary + overtime − leave deductions − EPF; EPF basis = salary + overtime (employee 8%, employer 12%, ETF 3% from settings); calendar-month periods by work_date
- APIT: Sri Lanka progressive table (LKR 100k threshold, 6%–36%); under-threshold shows "Below threshold"/zero; labeled estimate
- Reports read the same live payroll data as Payroll page (shared PayrollRow type with overtime)
- Attendance absent-marking is idempotent (re-runs mark zero duplicates); manual corrections recompute late (vs grace period), worked hours, early departure, OT from the employee's shift; changes audit-logged with prior values; locked records immutable — bug in correction function (record referenced before assignment) found and fixed during testing; deployed version verified
- RLS on every table, role-based (employee=own, manager=branch, HR/admin=org); reports restricted to HR Admin + Super Admin
- System settings in DB: attendance radius, QR token expiry, EPF/ETF rates, OT multiplier, grace periods
- Demo accounts: admin@stitchline.lk, hr@stitchline.lk, supervisor@stitchline.lk (password: StitchLine@2026)
- `supabase/functions` excluded from Next.js tsconfig; Supabase realtime warning known/harmless
- No UI/icon packages beyond shadcn/ui and lucide-react unless requested (per `.bolt/prompt`)

## Open questions & assumptions

- Over-quota leave: soft allow + alert vs hard block — currently soft
- Phase 2 remaining: device registration, offline attendance sync; dashboard attendance metric cards partly placeholder pending full flows
- Phase 4 pending: payroll approval workflow, period locking
- Overtime is HR-only for now; employee exposure needs RLS for own-records view
- APIT is a simple progressive-table estimate; real tax particulars may differ
- Assumed production deployment uses hosted Supabase with real auth