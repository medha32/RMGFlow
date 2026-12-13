import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  BadgeDollarSign,
  BarChart3,
  Banknote,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Download,
  Factory,
  Filter,
  RefreshCw,
  Search,
  ShieldCheck,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import AccountMenu from "../components/AccountMenu";
import { supabase } from "../lib/supabase";
import SupervisorAnalytics from "./SupervisorAnalytics";
import "./HRPayrollDashboard.css";

type HRPayrollDashboardProps = {
  userEmail: string;
  userName?: string;
  userId: string;
  onLogout: () => void;
};

type WorkerRow = {
  worker_id: string;
  full_name: string;
  email: string;
  line_code: string;
  employee_code: string;
  supervisor_id: string;
  supervisor_email: string;
  primary_skill_level: number;
  base_monthly_salary_bdt: number | string;
  synthetic_record: boolean;
};

type RemunerationRow = {
  remuneration_record_id: string;
  worker_id: string;
  worker_email: string;
  supervisor_id: string;
  supervisor_email: string;
  review_period: string;
  previous_monthly_salary_bdt: number | string;
  performance_score_0_to_100: number | string;
  attendance_score_0_to_100: number | string;
  quality_score_0_to_100: number | string;
  output_score_pct: number | string;
  increment_pct: number | string;
  increment_amount_bdt: number | string;
  revised_monthly_salary_bdt: number | string;
  decision: string;
  effective_date: string;
  synthetic_record: boolean;
};

type AttendanceRow = {
  performance_record_id: string;
  worker_id: string;
  worker_email: string;
  worker_name: string;
  record_date: string;
  line_code: string;
  attendance: boolean;
  late_minutes: number | string;
  hours_worked: number | string;
  efficiency_pct: number | string;
};

type PayrollSummaryRow = {
  worker_id: string;
  worker_email: string;
  worker_name: string;
  review_period: string;
  days_recorded: number | string;
  attendance_days: number | string;
  absence_days: number | string;
  total_late_minutes: number | string;
  total_hours_worked: number | string;
  total_actual_units: number | string;
  performance_bonus_bdt: number | string;
  avg_efficiency_pct: number | string;
};

type TabKey = "overview" | "employees" | "attendance" | "payroll" | "reviews" | "supervisor-analysis";

const TABS: Array<{ id: TabKey; label: string; icon: typeof Users}> = [
  { id: "overview", label: "Overview", icon: Activity },
  { id: "employees", label: "Employees", icon: Users},
  { id: "attendance", label: "Attendance", icon: CalendarDays},
  { id: "payroll", label: "Payroll preview", icon: Wallet},
  { id: "reviews", label: "Pay reviews", icon: TrendingUp},
  { id: "supervisor-analysis", label: "Supervisor analysis", icon: BarChart3},
];

const numberValue = (value: number | string | null | undefined) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatBDT = (value: number) =>
  `৳${Math.round(value).toLocaleString("en-BD")}`;

const formatPercent = (value: number) => `${value.toFixed(1)}%`;

const formatDate = (value: string | null | undefined) => {
  if (!value) return "—";
  const parsed = new Date(`${value.slice(0, 10)}T12:00:00+06:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsed);
};

const monthLabel = (period: string) => {
  const [year, month] = period.split("-").map(Number);
  if (!year || !month) return period;
  return new Intl.DateTimeFormat("en", { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month - 1, 1)));
};

const badgeClass = (value: string) => {
  const normalized = value.toLowerCase();
  if (["increase", "present", "active"].includes(normalized)) return "hr-badge hr-badge--success";
  if (["no_increment", "no increment", "absent", "inactive"].includes(normalized)) return "hr-badge hr-badge--danger";
  return "hr-badge hr-badge--neutral";
};

function buildCsv(rows: Array<Record<string, string | number | boolean>>) {
  if (!rows.length) return "";
  const columns = Object.keys(rows[0]);
  const escape = (value: string | number | boolean) => `"${String(value).replaceAll('"', '""')}"`;
  return [columns.map(escape).join(","), ...rows.map((row) => columns.map((key) => escape(row[key] ?? "")).join(","))].join("\r\n");
}

function downloadCsv(fileName: string, rows: Array<Record<string, string | number | boolean>>) {
  const csv = buildCsv(rows);
  if (!csv) return;
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export default function HRPayrollDashboard({ userEmail, userName, userId, onLogout }: HRPayrollDashboardProps) {
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const [workers, setWorkers] = useState<WorkerRow[]>([]);
  const [remuneration, setRemuneration] = useState<RemunerationRow[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRow[]>([]);
  const [payrollSummaries, setPayrollSummaries] = useState<PayrollSummaryRow[]>([]);
  const [attendanceDate, setAttendanceDate] = useState("");
  const [selectedPeriod, setSelectedPeriod] = useState("");
  const [search, setSearch] = useState("");
  const [lineFilter, setLineFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setLoadError("");

    try {
      const [workerResult, remunerationResult, summaryResult, latestDateResult] = await Promise.all([
        supabase
          .from("demo_worker_directory")
          .select("worker_id, full_name, email, line_code, employee_code, supervisor_id, supervisor_email, primary_skill_level, base_monthly_salary_bdt, synthetic_record")
          .order("full_name", { ascending: true })
          .limit(500),
        supabase
          .from("demo_remuneration_history")
          .select("remuneration_record_id, worker_id, worker_email, supervisor_id, supervisor_email, review_period, previous_monthly_salary_bdt, performance_score_0_to_100, attendance_score_0_to_100, quality_score_0_to_100, output_score_pct, increment_pct, increment_amount_bdt, revised_monthly_salary_bdt, decision, effective_date, synthetic_record")
          .order("effective_date", { ascending: false })
          .limit(1500),
        supabase
          .from("hr_demo_monthly_payroll_summary")
          .select("worker_id, worker_email, worker_name, review_period, days_recorded, attendance_days, absence_days, total_late_minutes, total_hours_worked, total_actual_units, performance_bonus_bdt, avg_efficiency_pct")
          .order("review_period", { ascending: false })
          .limit(1500),
        supabase
          .from("demo_worker_performance")
          .select("record_date")
          .order("record_date", { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      const errors = [workerResult.error, remunerationResult.error, summaryResult.error, latestDateResult.error]
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .map((item) => item.message);

      if (errors.length) {
        throw new Error(`${errors.join(" · ")} — Run the HR & Payroll Supabase setup SQL and confirm this account is approved with the HR role.`);
      }

      const nextWorkers = (workerResult.data ?? []) as WorkerRow[];
      const nextRemuneration = (remunerationResult.data ?? []) as RemunerationRow[];
      const nextSummaries = (summaryResult.data ?? []) as PayrollSummaryRow[];
      const latestDate = latestDateResult.data?.record_date ?? "";

      setWorkers(nextWorkers);
      setRemuneration(nextRemuneration);
      setPayrollSummaries(nextSummaries);
      setAttendanceDate(latestDate);

      if (latestDate) {
        const attendanceResult = await supabase
          .from("demo_worker_performance")
          .select("performance_record_id, worker_id, worker_email, worker_name, record_date, line_code, attendance, late_minutes, hours_worked, efficiency_pct")
          .eq("record_date", latestDate)
          .order("worker_name", { ascending: true })
          .limit(500);
        if (attendanceResult.error) throw new Error(`Attendance: ${attendanceResult.error.message}`);
        setAttendance((attendanceResult.data ?? []) as AttendanceRow[]);
      } else {
        setAttendance([]);
      }

      const periods = [...new Set(nextRemuneration.map((row) => row.review_period))].sort().reverse();
      setSelectedPeriod((current) => current && periods.includes(current) ? current : periods[0] ?? "");
      setLastUpdated(new Date());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load HR and payroll records.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    // Load Supabase data after the component mounts.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData();
  }, [loadData]);

  const latestPayByWorker = useMemo(() => {
    const map = new Map<string, RemunerationRow>();
    for (const row of [...remuneration].sort((a, b) => b.effective_date.localeCompare(a.effective_date))) {
      if (!map.has(row.worker_id)) map.set(row.worker_id, row);
    }
    return map;
  }, [remuneration]);
  const lineCodes = useMemo(() => [...new Set(workers.map((worker) => worker.line_code))].sort(), [workers]);
  const periods = useMemo(() => [...new Set(remuneration.map((row) => row.review_period))].sort().reverse(), [remuneration]);

  const payrollRows = useMemo(() => {
    const summaries = new Map(payrollSummaries.filter((row) => row.review_period === selectedPeriod).map((row) => [row.worker_id, row]));
    const periodReviews = remuneration.filter((row) => row.review_period === selectedPeriod);
    const reviewByWorker = new Map(periodReviews.map((row) => [row.worker_id, row]));
    return workers.map((worker) => {
      const review = reviewByWorker.get(worker.worker_id) ?? latestPayByWorker.get(worker.worker_id);
      const summary = summaries.get(worker.worker_id);
      const monthlySalary = numberValue(review?.revised_monthly_salary_bdt ?? worker.base_monthly_salary_bdt);
      const bonus = numberValue(summary?.performance_bonus_bdt);
      return {
        worker,
        review,
        summary,
        monthlySalary,
        bonus,
        estimatedGross: monthlySalary + bonus,
      };
    }).sort((a, b) => a.worker.employee_code.localeCompare(b.worker.employee_code));
  }, [workers, payrollSummaries, remuneration, selectedPeriod, latestPayByWorker]);

  const filteredWorkers = useMemo(() => {
    const term = search.trim().toLowerCase();
    return workers.filter((worker) => {
      const matchLine = lineFilter === "all" || worker.line_code === lineFilter;
      const matchSearch = !term || [worker.full_name, worker.email, worker.employee_code, worker.worker_id, worker.supervisor_email]
        .some((value) => (value ?? "").toLowerCase().includes(term));
      return matchLine && matchSearch;
    });
  }, [workers, search, lineFilter]);

  const metrics = useMemo(() => {
    const present = attendance.filter((row) => row.attendance).length;
    const absent = attendance.length - present;
    const late = attendance.filter((row) => row.attendance && numberValue(row.late_minutes) > 0).length;
    const totalSalary = payrollRows.reduce((sum, row) => sum + row.monthlySalary, 0);
    const totalBonus = payrollRows.reduce((sum, row) => sum + row.bonus, 0);
    const averageIncrement = remuneration.length
      ? remuneration.reduce((sum, row) => sum + numberValue(row.increment_pct), 0) / remuneration.length
      : 0;
    return {
      totalWorkers: workers.length,
      present,
      absent,
      late,
      attendanceRate: attendance.length ? (present / attendance.length) * 100 : 0,
      totalSalary,
      totalBonus,
      payrollEstimate: totalSalary + totalBonus,
      averageIncrement,
    };
  }, [workers, attendance, payrollRows, remuneration]);

  const exportPayroll = () => {
    const rows = payrollRows.map(({ worker, review, summary, monthlySalary, bonus, estimatedGross }) => ({
      employee_code: worker.employee_code,
      worker_name: worker.full_name,
      email: worker.email,
      line_code: worker.line_code,
      review_period: selectedPeriod,
      monthly_salary_bdt: monthlySalary.toFixed(2),
      performance_bonus_bdt: bonus.toFixed(2),
      estimated_gross_bdt: estimatedGross.toFixed(2),
      attendance_days: numberValue(summary?.attendance_days),
      absent_days: numberValue(summary?.absence_days),
      hours_worked: numberValue(summary?.total_hours_worked).toFixed(2),
      increment_pct: numberValue(review?.increment_pct).toFixed(2),
      synthetic_record: true,
    }));
    downloadCsv(`rmgflow-payroll-preview-${selectedPeriod || "all"}.csv`, rows);
  };

  const activeTabLabel = TABS.find((tab) => tab.id === activeTab)?.label ?? "HR & Payroll";
  const displayName = userName?.trim() || userEmail.split("@")[0] || "HR Manager";

  return (
    <div className="hr-app-shell">
      <header className="hr-topbar">
        <div className="hr-brand">
          <div className="hr-brand-mark"><Factory size={20} /></div>
          <div><strong>RMGFLOW</strong><span>HR &amp; PAYROLL</span></div>
        </div>
        <nav className="hr-navigation" aria-label="HR navigation">
          {TABS.map(({ id, label, icon: Icon}) => (
            <button key={id} type="button" className={activeTab === id ? "is-active" : ""} onClick={() => setActiveTab(id)}>
              <Icon size={15} /> <span className="rmg-nav-emoji"></span>{label}
            </button>
          ))}
        </nav>
        <AccountMenu
          userId={userId}
          userEmail={userEmail}
          userName={displayName}
          userRole="hr"
          onLogout={onLogout}
          className="hr-topbar-account"
          emailClassName="hr-account-email"
          buttonClassName="hr-avatar"
        />
      </header>

      <main className="hr-main">
        <div className="hr-breadcrumb"><span>RMGFlow</span><b>/</b><span>HR &amp; Payroll</span><b>/</b><strong>{activeTabLabel}</strong><span className="hr-live"><i /> LIVE WORKSPACE</span></div>
        <div className="hr-heading-row">
          <div>
            <span className="hr-eyebrow">PEOPLE OPERATIONS</span>
            <h1>{activeTab === "overview" ? "HR & Payroll overview" : activeTabLabel}</h1>
            <p>
              {activeTab === "supervisor-analysis"
                ? "Compare supervisor delivery, team performance, worker quality and synthetic remuneration trends."
                : "Review workforce records, attendance trends and synthetic remuneration history."}
            </p>
          </div>
          <button className="hr-refresh" type="button" onClick={() => void loadData(true)} disabled={refreshing}>
            <RefreshCw size={15} className={refreshing ? "hr-spin" : ""} /> {refreshing ? "Refreshing" : "Refresh data"}
          </button>
        </div>

        {loadError && <div className="hr-alert"><ShieldCheck size={17} /><div><strong>HR data could not be loaded</strong><span>{loadError}</span></div></div>}
        {loading ? <div className="hr-loading"><RefreshCw className="hr-spin" size={19} /> Loading HR records...</div> : (
          <>
            {activeTab === "overview" && (
              <>
                <section className="hr-kpi-grid">
                  <article className="hr-kpi"><div className="hr-kpi-icon hr-blue"><Users size={18} /></div><span>WORKFORCE SIZE</span><strong>{metrics.totalWorkers.toLocaleString()}</strong><small>Demo worker directory</small></article>
                  <article className="hr-kpi"><div className="hr-kpi-icon hr-green"><CheckCircle2 size={18} /></div><span>PRESENT · LATEST SNAPSHOT</span><strong>{metrics.present.toLocaleString()}</strong><small>{formatPercent(metrics.attendanceRate)} attendance · {formatDate(attendanceDate)}</small></article>
                  <article className="hr-kpi"><div className="hr-kpi-icon hr-amber"><Clock3 size={18} /></div><span>ABSENT / LATE</span><strong>{metrics.absent.toLocaleString()} / {metrics.late.toLocaleString()}</strong><small>From latest synthetic attendance date</small></article>
                  <article className="hr-kpi"><div className="hr-kpi-icon hr-purple"><Wallet size={18} /></div><span>ESTIMATED GROSS PAYROLL</span><strong>{formatBDT(metrics.payrollEstimate)}</strong><small>{monthLabel(selectedPeriod || "") || "Selected review period"} · illustrative only</small></article>
                </section>

                <div className="hr-overview-grid">
                  <section className="hr-panel">
                    <div className="hr-panel-heading"><div><h2>Attendance snapshot</h2><p>Latest date available in the imported worker-performance dataset.</p></div><span className="hr-date-pill"><CalendarDays size={13} /> {formatDate(attendanceDate)}</span></div>
                    <div className="hr-attendance-summary">
                      <div><span>Present</span><strong>{metrics.present}</strong><i className="is-present" /></div>
                      <div><span>Absent</span><strong>{metrics.absent}</strong><i className="is-absent" /></div>
                      <div><span>Late arrivals</span><strong>{metrics.late}</strong><i className="is-late" /></div>
                    </div>
                    <div className="hr-progress-track"><span style={{ width: `${Math.min(100, metrics.attendanceRate)}%` }} /></div>
                    <div className="hr-panel-footnote">Attendance rate: {formatPercent(metrics.attendanceRate)} of workers in the latest snapshot.</div>
                  </section>
                  <section className="hr-panel">
                    <div className="hr-panel-heading"><div><h2>Payroll composition</h2><p>Estimated salary and performance bonus.</p></div><BadgeDollarSign size={20} /></div>
                    <div className="hr-payroll-breakdown"><div><span>Monthly salary total</span><strong>{formatBDT(metrics.totalSalary)}</strong></div><div><span>Performance bonuses</span><strong>{formatBDT(metrics.totalBonus)}</strong></div><div className="is-total"><span>Estimated gross</span><strong>{formatBDT(metrics.payrollEstimate)}</strong></div></div>
                    <p className="hr-note">This is a synthetic gross-pay preview. It excludes tax, deductions, loans, overtime rules and payment execution.</p>
                  </section>
                </div>

                <section className="hr-panel">
                  <div className="hr-panel-heading"><div><h2>Latest remuneration reviews</h2><p>Recent illustrative salary reviews and increments.</p></div><button className="hr-text-button" type="button" onClick={() => setActiveTab("reviews")}>View pay reviews →</button></div>
                  <div className="hr-table-wrap"><table className="hr-table"><thead><tr><th>EMPLOYEE</th><th>PERIOD</th><th>PREVIOUS SALARY</th><th>INCREMENT</th><th>REVISED SALARY</th><th>DECISION</th></tr></thead><tbody>
                    {remuneration.slice(0, 7).map((row) => <tr key={row.remuneration_record_id}><td><strong>{row.worker_id}</strong><small>{row.worker_email}</small></td><td>{row.review_period}</td><td>{formatBDT(numberValue(row.previous_monthly_salary_bdt))}</td><td>{numberValue(row.increment_pct).toFixed(2)}%</td><td className="hr-strong">{formatBDT(numberValue(row.revised_monthly_salary_bdt))}</td><td><span className={badgeClass(row.decision)}>{row.decision.replaceAll("_", " ")}</span></td></tr>)}
                    {remuneration.length === 0 && <tr><td colSpan={6} className="hr-empty-cell">No remuneration reviews found.</td></tr>}
                  </tbody></table></div>
                </section>
              </>
            )}

            {activeTab === "employees" && (
              <section className="hr-panel">
                <div className="hr-panel-heading"><div><h2>Employee directory</h2><p>{filteredWorkers.length} of {workers.length} demo workers</p></div><button type="button" className="hr-export" onClick={() => downloadCsv("rmgflow-employee-directory.csv", filteredWorkers.map((worker) => ({ employee_code: worker.employee_code, full_name: worker.full_name, email: worker.email, line_code: worker.line_code, supervisor_email: worker.supervisor_email, skill_level: worker.primary_skill_level, latest_monthly_salary_bdt: numberValue(latestPayByWorker.get(worker.worker_id)?.revised_monthly_salary_bdt ?? worker.base_monthly_salary_bdt) })))}><Download size={14} /> Export CSV</button></div>
                <div className="hr-tools"><label className="hr-search"><Search size={15} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search worker, code, email or supervisor" /></label><label className="hr-filter"><Filter size={14} /><select value={lineFilter} onChange={(event) => setLineFilter(event.target.value)}><option value="all">All production lines</option>{lineCodes.map((line) => <option key={line} value={line}>{line}</option>)}</select></label></div>
                <div className="hr-table-wrap"><table className="hr-table"><thead><tr><th>EMPLOYEE</th><th>LINE</th><th>SUPERVISOR</th><th>SKILL</th><th>BASE SALARY</th><th>LATEST REVISED SALARY</th></tr></thead><tbody>
                  {filteredWorkers.map((worker) => <tr key={worker.worker_id}><td><strong>{worker.full_name}</strong><small>{worker.employee_code} · {worker.email}</small></td><td>{worker.line_code}</td><td>{worker.supervisor_id}</td><td>{worker.primary_skill_level}/5</td><td>{formatBDT(numberValue(worker.base_monthly_salary_bdt))}</td><td className="hr-strong">{formatBDT(numberValue(latestPayByWorker.get(worker.worker_id)?.revised_monthly_salary_bdt ?? worker.base_monthly_salary_bdt))}</td></tr>)}
                  {filteredWorkers.length === 0 && <tr><td colSpan={6} className="hr-empty-cell">No employees match these filters.</td></tr>}
                </tbody></table></div>
                <p className="hr-note">Employee and salary information is restricted to approved HR and Admin accounts by Supabase Row Level Security.</p>
              </section>
            )}

            {activeTab === "attendance" && (
              <section className="hr-panel">
                <div className="hr-panel-heading"><div><h2>Attendance register</h2><p>Latest synthetic attendance snapshot: {formatDate(attendanceDate)}</p></div><button type="button" className="hr-export" onClick={() => downloadCsv(`rmgflow-attendance-${attendanceDate}.csv`, attendance.map((row) => ({ employee_id: row.worker_id, worker_name: row.worker_name, email: row.worker_email, date: row.record_date, line: row.line_code, status: row.attendance ? "present" : "absent", late_minutes: numberValue(row.late_minutes), hours_worked: numberValue(row.hours_worked), efficiency_pct: numberValue(row.efficiency_pct) })))}><Download size={14} /> Export CSV</button></div>
                <div className="hr-kpi-grid hr-kpi-grid--compact">
                  <article className="hr-kpi"><span>PRESENT</span><strong>{metrics.present}</strong></article>
                  <article className="hr-kpi"><span>ABSENT</span><strong>{metrics.absent}</strong></article>
                  <article className="hr-kpi"><span>LATE</span><strong>{metrics.late}</strong></article>
                  <article className="hr-kpi"><span>ATTENDANCE RATE</span><strong>{formatPercent(metrics.attendanceRate)}</strong></article>
                </div>
                <div className="hr-table-wrap"><table className="hr-table"><thead><tr><th>WORKER</th><th>LINE</th><th>STATUS</th><th>LATE MINUTES</th><th>HOURS WORKED</th><th>EFFICIENCY</th></tr></thead><tbody>
                  {attendance.map((row) => <tr key={row.performance_record_id}><td><strong>{row.worker_name}</strong><small>{row.worker_id} · {row.worker_email}</small></td><td>{row.line_code}</td><td><span className={badgeClass(row.attendance ? "present" : "absent")}>{row.attendance ? "Present" : "Absent"}</span></td><td>{numberValue(row.late_minutes)}</td><td>{numberValue(row.hours_worked).toFixed(2)}</td><td>{numberValue(row.efficiency_pct).toFixed(1)}%</td></tr>)}
                  {attendance.length === 0 && <tr><td colSpan={6} className="hr-empty-cell">No attendance snapshot is available.</td></tr>}
                </tbody></table></div>
                <p className="hr-note">This page displays the latest imported attendance snapshot. It does not edit the live worker_availability register.</p>
              </section>
            )}

            {activeTab === "payroll" && (
              <section className="hr-panel">
                <div className="hr-panel-heading"><div><h2>Payroll preview</h2><p>Estimated gross payroll based on the selected synthetic review period.</p></div><div className="hr-payroll-actions"><label className="hr-filter"><CalendarDays size={14} /><select value={selectedPeriod} onChange={(event) => setSelectedPeriod(event.target.value)}>{periods.map((period) => <option key={period} value={period}>{monthLabel(period)}</option>)}</select></label><button type="button" className="hr-export" onClick={exportPayroll} disabled={!payrollRows.length}><Download size={14} /> Export preview</button></div></div>
                <div className="hr-payroll-total"><div><span>ESTIMATED GROSS PAYROLL · {monthLabel(selectedPeriod)}</span><strong>{formatBDT(metrics.payrollEstimate)}</strong><small>{payrollRows.length} workers · monthly salary + recorded performance bonus</small></div><Banknote size={31} /></div>
                <div className="hr-table-wrap"><table className="hr-table"><thead><tr><th>EMPLOYEE</th><th>ATTENDANCE DAYS</th><th>MONTHLY SALARY</th><th>PERFORMANCE BONUS</th><th>ESTIMATED GROSS</th></tr></thead><tbody>
                  {payrollRows.map(({ worker, summary, monthlySalary, bonus, estimatedGross }) => <tr key={worker.worker_id}><td><strong>{worker.full_name}</strong><small>{worker.employee_code} · {worker.line_code}</small></td><td>{numberValue(summary?.attendance_days)} / {numberValue(summary?.days_recorded)}</td><td>{formatBDT(monthlySalary)}</td><td>{formatBDT(bonus)}</td><td className="hr-strong">{formatBDT(estimatedGross)}</td></tr>)}
                  {payrollRows.length === 0 && <tr><td colSpan={5} className="hr-empty-cell">No payroll preview records for this period.</td></tr>}
                </tbody></table></div>
                <div className="hr-warning"><ShieldCheck size={16} /><span>Preview only: this is not a payslip, statutory payroll calculation or payment instruction. Deductions, tax, advances and bank disbursements are not included.</span></div>
              </section>
            )}

            {activeTab === "reviews" && (
              <section className="hr-panel">
                <div className="hr-panel-heading"><div><h2>Remuneration review history</h2><p>Salary changes and performance factors for each review period.</p></div><button type="button" className="hr-export" onClick={() => downloadCsv("rmgflow-remuneration-history.csv", remuneration.map((row) => ({ worker_id: row.worker_id, worker_email: row.worker_email, review_period: row.review_period, previous_salary_bdt: numberValue(row.previous_monthly_salary_bdt), performance_score: numberValue(row.performance_score_0_to_100), attendance_score: numberValue(row.attendance_score_0_to_100), quality_score: numberValue(row.quality_score_0_to_100), output_score_pct: numberValue(row.output_score_pct), increment_pct: numberValue(row.increment_pct), increment_amount_bdt: numberValue(row.increment_amount_bdt), revised_salary_bdt: numberValue(row.revised_monthly_salary_bdt), decision: row.decision, effective_date: row.effective_date })))}><Download size={14} /> Export history</button></div>
                <div className="hr-table-wrap"><table className="hr-table"><thead><tr><th>WORKER</th><th>PERIOD</th><th>PERFORMANCE</th><th>ATTENDANCE</th><th>QUALITY</th><th>INCREMENT</th><th>REVISED SALARY</th><th>DECISION</th></tr></thead><tbody>
                  {remuneration.map((row) => <tr key={row.remuneration_record_id}><td><strong>{row.worker_id}</strong><small>{row.worker_email}</small></td><td>{row.review_period}</td><td>{numberValue(row.performance_score_0_to_100).toFixed(1)}</td><td>{numberValue(row.attendance_score_0_to_100).toFixed(1)}</td><td>{numberValue(row.quality_score_0_to_100).toFixed(1)}</td><td>{numberValue(row.increment_pct).toFixed(2)}% <small>({formatBDT(numberValue(row.increment_amount_bdt))})</small></td><td className="hr-strong">{formatBDT(numberValue(row.revised_monthly_salary_bdt))}</td><td><span className={badgeClass(row.decision)}>{row.decision.replaceAll("_", " ")}</span></td></tr>)}
                  {remuneration.length === 0 && <tr><td colSpan={8} className="hr-empty-cell">No remuneration history found.</td></tr>}
                </tbody></table></div>
              </section>
            )}

            {activeTab === "supervisor-analysis" && (
              <section className="hr-supervisor-analysis" aria-label="Supervisor analysis">
                <SupervisorAnalytics />
              </section>
            )}
          </>
        )}

        <footer className="hr-footer"><span>RMGFLOW · HUMAN RESOURCES &amp; PAYROLL</span><span>Signed in as {displayName} · {lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : "Awaiting first load"}</span></footer>
      </main>
    </div>
  );
}
