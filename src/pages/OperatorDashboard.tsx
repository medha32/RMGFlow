import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Activity,
  ArrowUpRight,
  Award,
  CalendarDays,
  CheckCircle2,
  Factory,
  Gauge,
  IndianRupee,
  RefreshCw,
  ShieldCheck,
  Target,
  UserRound,
  Wallet,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import AccountMenu from "../components/AccountMenu";
import "./OperatorDashboard.css";

type OperatorDashboardProps = {
  userId: string;
  userEmail: string;
  userName?: string;
  onLogout: () => void;
};

type WorkerDirectory = {
  worker_id: string;
  full_name: string;
  email: string;
  line_code: string;
  employee_code: string;
  supervisor_id: string;
  supervisor_email: string;
  primary_skill_level: number;
  base_monthly_salary_bdt: number | string;
};

type WorkerPerformance = {
  performance_record_id: string;
  worker_id: string;
  worker_email: string;
  worker_name: string;
  supervisor_id: string;
  supervisor_email: string;
  record_date: string;
  line_code: string;
  operation: string;
  skill_level_1_to_5: number | string;
  attendance: boolean;
  late_minutes: number | string;
  hours_worked: number | string;
  target_units: number | string;
  actual_units: number | string;
  efficiency_pct: number | string;
  defect_count: number | string;
  dhu: number | string;
  rft_pct: number | string;
  quality_score_0_to_100: number | string;
  performance_bonus_bdt: number | string;
};

type RemunerationRecord = {
  remuneration_record_id: string;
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
};

type DashboardTab = "overview" | "production" | "skills" | "pay";
type OperationSummary = {
  operation: string;
  records: number;
  actual: number;
  target: number;
  efficiency: number;
  quality: number;
  skill: number;
};

const number = (value: number | string | null | undefined) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};

const formatNumber = (value: number) => Math.round(value).toLocaleString("en-BD");
const formatPercent = (value: number) => `${value.toFixed(1)}%`;
const formatMoney = (value: number) =>
  `৳${Math.round(value).toLocaleString("en-BD")}`;

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const parsed = new Date(`${value.slice(0, 10)}T12:00:00+06:00`);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dhaka",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

function titleCase(value: string) {
  return value
    .replaceAll("_", " ")
    .replaceAll("-", " ")
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function skillLabel(level: number) {
  if (level >= 5) return "Expert";
  if (level >= 4) return "Advanced";
  if (level >= 3) return "Intermediate";
  if (level >= 2) return "Developing";
  return "Beginner";
}

function OperatorDashboard({ userId, userEmail, userName, onLogout }: OperatorDashboardProps) {
  const [activeTab, setActiveTab] = useState<DashboardTab>("overview");
  const [worker, setWorker] = useState<WorkerDirectory | null>(null);
  const [records, setRecords] = useState<WorkerPerformance[]>([]);
  const [remuneration, setRemuneration] = useState<RemunerationRecord[]>([]);
  const [displayName, setDisplayName] = useState(userName || userEmail.split("@")[0]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const cleanEmail = userEmail.trim().toLowerCase();

  const loadWorkerData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setLoadError("");

    try {
      // Each query is restricted to the authenticated user's email. Database RLS
      // applies the same restriction; this is not a client-only privacy check.
      const [workerResult, performanceResult, remunerationResult] = await Promise.all([
        supabase
          .from("demo_worker_directory")
          .select("worker_id, full_name, email, line_code, employee_code, supervisor_id, supervisor_email, primary_skill_level, base_monthly_salary_bdt")
          .eq("email", cleanEmail)
          .maybeSingle(),
        supabase
          .from("demo_worker_performance")
          .select("performance_record_id, worker_id, worker_email, worker_name, supervisor_id, supervisor_email, record_date, line_code, operation, skill_level_1_to_5, attendance, late_minutes, hours_worked, target_units, actual_units, efficiency_pct, defect_count, dhu, rft_pct, quality_score_0_to_100, performance_bonus_bdt")
          .eq("worker_email", cleanEmail)
          .order("record_date", { ascending: false })
          .limit(120),
        supabase
          .from("demo_remuneration_history")
          .select("remuneration_record_id, review_period, previous_monthly_salary_bdt, performance_score_0_to_100, attendance_score_0_to_100, quality_score_0_to_100, output_score_pct, increment_pct, increment_amount_bdt, revised_monthly_salary_bdt, decision, effective_date")
          .eq("worker_email", cleanEmail)
          .order("effective_date", { ascending: false })
          .limit(24),
      ]);

      const errors = [workerResult.error, performanceResult.error, remunerationResult.error]
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .map((item) => item.message);

      setWorker((workerResult.data as WorkerDirectory | null) ?? null);
      setRecords((performanceResult.data as WorkerPerformance[] | null) ?? []);
      setRemuneration((remunerationResult.data as RemunerationRecord[] | null) ?? []);

      if (errors.length) {
        setLoadError(`${errors.join(" · ")} — Check that the operator self-read SQL policy has been run in Supabase.`);
      } else if (!workerResult.data) {
        setLoadError("This login is not linked to a worker directory record. Check that the signed-in email matches the email in demo_worker_directory.");
      }
      setLastUpdated(new Date());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load your worker information.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [cleanEmail]);

  useEffect(() => {
    // Initial remote data load; state updates happen after the Supabase promises resolve.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadWorkerData();
  }, [loadWorkerData]);

  useEffect(() => {
    const channel = supabase
      .channel(`operator-performance-${cleanEmail}`)
      .on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "demo_worker_performance",
        filter: `worker_email=eq.${cleanEmail}`,
      }, () => void loadWorkerData(true))
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [cleanEmail, loadWorkerData]);

  const metrics = useMemo(() => {
    const target = records.reduce((sum, row) => sum + number(row.target_units), 0);
    const actual = records.reduce((sum, row) => sum + number(row.actual_units), 0);
    const defects = records.reduce((sum, row) => sum + number(row.defect_count), 0);
    const attended = records.filter((row) => row.attendance).length;
    const bonus = records.reduce((sum, row) => sum + number(row.performance_bonus_bdt), 0);
    const qualityTotal = records.reduce((sum, row) => sum + number(row.quality_score_0_to_100), 0);
    const weightedEfficiency = target > 0 ? (actual / target) * 100 : 0;
    const dhu = actual > 0 ? (defects / actual) * 100 : 0;

    return {
      target,
      actual,
      defects,
      attended,
      attendanceRate: records.length ? (attended / records.length) * 100 : 0,
      efficiency: weightedEfficiency,
      dhu,
      rft: Math.max(0, 100 - dhu),
      quality: records.length ? qualityTotal / records.length : 0,
      bonus,
      workDays: records.length,
      totalHours: records.reduce((sum, row) => sum + number(row.hours_worked), 0),
      lateMinutes: records.reduce((sum, row) => sum + number(row.late_minutes), 0),
    };
  }, [records]);

  const latestPay = remuneration[0];
  const currentMonthlyPay = latestPay
    ? number(latestPay.revised_monthly_salary_bdt)
    : number(worker?.base_monthly_salary_bdt);

  const dailyOutput = useMemo(() => {
    const byDate = new Map<string, { date: string; actual: number; target: number }>();
    records.forEach((row) => {
      const current = byDate.get(row.record_date) ?? { date: row.record_date, actual: 0, target: 0 };
      current.actual += number(row.actual_units);
      current.target += number(row.target_units);
      byDate.set(row.record_date, current);
    });
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-7);
  }, [records]);
  const maxOutput = Math.max(1, ...dailyOutput.map((item) => Math.max(item.actual, item.target)));

  const operationSummaries = useMemo<OperationSummary[]>(() => {
    const grouped = new Map<string, WorkerPerformance[]>();
    records.forEach((row) => {
      const key = row.operation || "Other";
      grouped.set(key, [...(grouped.get(key) ?? []), row]);
    });

    return [...grouped.entries()].map(([operation, rows]) => {
      const totalTarget = rows.reduce((sum, row) => sum + number(row.target_units), 0);
      const totalActual = rows.reduce((sum, row) => sum + number(row.actual_units), 0);
      return {
        operation,
        records: rows.length,
        actual: totalActual,
        target: totalTarget,
        efficiency: totalTarget ? (totalActual / totalTarget) * 100 : 0,
        quality: rows.reduce((sum, row) => sum + number(row.quality_score_0_to_100), 0) / rows.length,
        skill: rows.reduce((sum, row) => sum + number(row.skill_level_1_to_5), 0) / rows.length,
      };
    }).sort((a, b) => b.records - a.records);
  }, [records]);

  const latestRecords = records.slice(0, 8);
  const currentSkill = worker?.primary_skill_level ?? (records[0] ? number(records[0].skill_level_1_to_5) : 0);

  const tabs: Array<{ id: DashboardTab; label: string}> = [
    { id: "overview", label: "Overview"},
    { id: "production", label: "My production"},
    { id: "skills", label: "Skills & quality"},
    { id: "pay", label: "Pay & incentives"},
  ];

  return (
    <div className="op-app-shell">
      <header className="op-topbar">
        <div className="op-brand">
          <div className="op-brand-mark"><Factory size={19} /></div>
          <div><strong>RMGFLOW</strong><span>OPERATOR WORKSPACE</span></div>
        </div>
        <nav className="op-navigation" aria-label="Operator workspace navigation">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={activeTab === tab.id ? "is-active" : ""}
              onClick={() => setActiveTab(tab.id)}
            >
              <span className="rmg-nav-emoji"></span>{tab.label}
            </button>
          ))}
        </nav>
        <div className="op-topbar-actions">
          <span className="op-user-email">{userEmail}</span>
          <AccountMenu
            userId={userId}
            userEmail={userEmail}
            userName={displayName}
            userRole="operator"
            onLogout={onLogout}
            onProfileUpdated={setDisplayName}
            className="op-account-menu"
          />
        </div>
      </header>

      <main className="op-main">
        <div className="op-breadcrumb">RMGFlow <span>/</span> Workforce <span>/</span> Operator workspace</div>
        <div className="op-heading-row">
          <div>
            <span className="op-eyebrow">MY FACTORY WORKSPACE</span>
            <h1>{activeTab === "overview" ? `Hello, ${displayName.split(" ")[0]}` : tabs.find((tab) => tab.id === activeTab)?.label}</h1>
            <p>View your production records, skills, attendance and earnings.</p>
          </div>
          <button className="op-refresh-button" type="button" onClick={() => void loadWorkerData(true)} disabled={loading || refreshing}>
            <RefreshCw size={15} className={refreshing ? "op-spin" : ""} />
            {refreshing ? "Refreshing" : "Refresh data"}
          </button>
        </div>

        {loadError && (
          <div className="op-alert" role="alert">
            <ShieldCheck size={17} />
            <div><strong>Some personal records could not be loaded.</strong><span>{loadError}</span></div>
          </div>
        )}

        {loading ? (
          <div className="op-loading"><RefreshCw size={18} className="op-spin" /> Loading your workstation…</div>
        ) : (
          <>
            <section className="op-identity-card">
              <div className="op-identity-main">
                <div className="op-identity-avatar"><UserRound size={25} /></div>
                <div>
                  <span className="op-small-label">EMPLOYEE PROFILE</span>
                  <h2>{worker?.full_name ?? displayName}</h2>
                  <p>{worker?.employee_code ?? "Employee code unavailable"} <span>·</span> {worker?.worker_id ?? "No worker ID"}</p>
                </div>
              </div>
              <div className="op-identity-meta">
                <div><span>LINE</span><strong>{worker?.line_code ?? "—"}</strong></div>
                <div><span>SUPERVISOR</span><strong>{worker?.supervisor_email ?? "—"}</strong></div>
                <div><span>PRIMARY SKILL</span><strong>{currentSkill ? `${skillLabel(number(currentSkill))} · ${currentSkill}/5` : "—"}</strong></div>
              </div>
            </section>

            {activeTab === "overview" && (
              <>
                <section className="op-kpi-grid">
                  <Kpi icon={<Target size={18} />} label="TOTAL OUTPUT" value={formatNumber(metrics.actual)} note={`${formatNumber(metrics.target)} target pieces`} tone="blue" />
                  <Kpi icon={<Gauge size={18} />} label="OUTPUT EFFICIENCY" value={formatPercent(metrics.efficiency)} note="Actual units ÷ target units" tone="green" />
                  <Kpi icon={<CalendarDays size={18} />} label="ATTENDANCE RATE" value={formatPercent(metrics.attendanceRate)} note={`${metrics.attended} attended records`} tone="amber" />
                  <Kpi icon={<ShieldCheck size={18} />} label="QUALITY SCORE" value={records.length ? `${metrics.quality.toFixed(1)}/100` : "—"} note={`RFT ${formatPercent(metrics.rft)} · DHU ${formatPercent(metrics.dhu)}`} tone="purple" />
                </section>

                <section className="op-overview-grid">
                  <article className="op-panel op-output-panel">
                    <PanelHeading title="My output history" subtitle="Last seven recorded workdays" />
                    {dailyOutput.length ? (
                      <div className="op-chart">
                        <div className="op-chart-bars">
                          {dailyOutput.map((item) => (
                            <div className="op-chart-column" key={item.date}>
                              <div className="op-bar-pair" title={`${formatDate(item.date)}: ${formatNumber(item.actual)} / ${formatNumber(item.target)} pieces`}>
                                <span className="op-bar-target" style={{ height: `${Math.max(3, (item.target / maxOutput) * 100)}%` }} />
                                <span className="op-bar-actual" style={{ height: `${Math.max(3, (item.actual / maxOutput) * 100)}%` }} />
                              </div>
                              <small>{new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", timeZone: "Asia/Dhaka" }).format(new Date(`${item.date}T12:00:00+06:00`))}</small>
                            </div>
                          ))}
                        </div>
                        <div className="op-chart-legend"><span><i className="target" /> Target</span><span><i className="actual" /> Actual</span></div>
                      </div>
                    ) : <Empty message="No production history is available for this account yet." />}
                  </article>

                  <article className="op-panel op-summary-panel">
                    <PanelHeading title="Work summary" subtitle="Your recorded performance" />
                    <SummaryLine label="Recorded workdays" value={String(metrics.workDays)} />
                    <SummaryLine label="Total hours recorded" value={`${metrics.totalHours.toFixed(1)} hrs`} />
                    <SummaryLine label="Defects recorded" value={formatNumber(metrics.defects)} />
                    <SummaryLine label="Late minutes recorded" value={`${formatNumber(metrics.lateMinutes)} min`} />
                    <SummaryLine label="Performance bonus total" value={formatMoney(metrics.bonus)} highlight />
                    <div className="op-summary-footnote">These are records imported for the synthetic RMGFlow demonstration.</div>
                  </article>
                </section>

                <article className="op-panel">
                  <PanelHeading title="Recent production records" subtitle="Your latest recorded operation output and quality" action={<button type="button" onClick={() => setActiveTab("production")}>View all records <ArrowUpRight size={14} /></button>} />
                  {latestRecords.length ? <PerformanceTable rows={latestRecords} /> : <Empty message="No personal production records found." />}
                </article>
              </>
            )}

            {activeTab === "production" && (
              <article className="op-panel">
                <PanelHeading title="My production history" subtitle="Daily target, actual output, efficiency and attendance records." />
                <div className="op-inline-stats">
                  <MiniStat label="Actual pieces" value={formatNumber(metrics.actual)} />
                  <MiniStat label="Target pieces" value={formatNumber(metrics.target)} />
                  <MiniStat label="Average hours / record" value={records.length ? `${(metrics.totalHours / records.length).toFixed(1)} hrs` : "—"} />
                </div>
                {records.length ? <PerformanceTable rows={records} /> : <Empty message="Your production history will appear here after records are added." />}
              </article>
            )}

            {activeTab === "skills" && (
              <>
                <section className="op-kpi-grid op-kpi-grid--three">
                  <Kpi icon={<Award size={18} />} label="PRIMARY SKILL LEVEL" value={currentSkill ? `${currentSkill}/5` : "—"} note={currentSkill ? skillLabel(number(currentSkill)) : "Not recorded"} tone="purple" />
                  <Kpi icon={<CheckCircle2 size={18} />} label="RIGHT FIRST TIME" value={formatPercent(metrics.rft)} note="Calculated from recorded defects and output" tone="green" />
                  <Kpi icon={<Activity size={18} />} label="DEFECT RATE (DHU)" value={formatPercent(metrics.dhu)} note={`${formatNumber(metrics.defects)} defects recorded`} tone="amber" />
                </section>
                <article className="op-panel">
                  <PanelHeading title="Operation skill and quality" subtitle="Summary of the operations recorded for your employee ID." />
                  {operationSummaries.length ? (
                    <div className="op-table-wrap"><table className="op-table"><thead><tr><th>Operation</th><th>Records</th><th>Skill level</th><th>Output efficiency</th><th>Quality score</th></tr></thead><tbody>
                      {operationSummaries.map((item) => <tr key={item.operation}><td className="op-strong">{titleCase(item.operation)}</td><td>{item.records}</td><td>{item.skill.toFixed(1)} / 5</td><td>{formatPercent(item.efficiency)}</td><td>{item.quality.toFixed(1)} / 100</td></tr>)}
                    </tbody></table></div>
                  ) : <Empty message="No skill or operation records are available yet." />}
                </article>
              </>
            )}

            {activeTab === "pay" && (
              <>
                <section className="op-pay-hero">
                  <div className="op-pay-icon"><Wallet size={23} /></div>
                  <div><span>MY CURRENT MONTHLY PAY (DEMO RECORD)</span><strong>{formatMoney(currentMonthlyPay)}</strong><small>{latestPay ? `Latest review: ${latestPay.review_period}` : "Based on worker directory base salary"}</small></div>
                  {latestPay && <div className="op-pay-change"><ArrowUpRight size={16} /><strong>{number(latestPay.increment_pct).toFixed(2)}%</strong><small>Latest increment</small></div>}
                </section>
                <section className="op-kpi-grid op-kpi-grid--three">
                  <Kpi icon={<IndianRupee size={18} />} label="PERFORMANCE BONUS" value={formatMoney(metrics.bonus)} note="Total from recorded workdays" tone="green" />
                  <Kpi icon={<Award size={18} />} label="LATEST PAY INCREMENT" value={latestPay ? `${number(latestPay.increment_pct).toFixed(2)}%` : "—"} note={latestPay ? formatMoney(number(latestPay.increment_amount_bdt)) : "No review yet"} tone="blue" />
                  <Kpi icon={<ShieldCheck size={18} />} label="LATEST PERFORMANCE SCORE" value={latestPay ? `${number(latestPay.performance_score_0_to_100).toFixed(1)}/100` : "—"} note="From latest remuneration review" tone="purple" />
                </section>
                <article className="op-panel">
                  <PanelHeading title="Remuneration review history" subtitle="Your own imported demonstration pay records." />
                  {remuneration.length ? <div className="op-table-wrap"><table className="op-table"><thead><tr><th>Review period</th><th>Previous salary</th><th>Increment</th><th>Increment amount</th><th>Revised salary</th><th>Decision</th></tr></thead><tbody>
                    {remuneration.map((row) => <tr key={row.remuneration_record_id}><td className="op-strong">{row.review_period}</td><td>{formatMoney(number(row.previous_monthly_salary_bdt))}</td><td>{number(row.increment_pct).toFixed(2)}%</td><td>{formatMoney(number(row.increment_amount_bdt))}</td><td className="op-strong">{formatMoney(number(row.revised_monthly_salary_bdt))}</td><td><span className={`op-decision op-decision--${row.decision.toLowerCase()}`}>{titleCase(row.decision)}</span></td></tr>)}
                  </tbody></table></div> : <Empty message="No remuneration reviews are available for this account." />}
                </article>
              </>
            )}
          </>
        )}

        <footer className="op-footer">
          <span>RMGFLOW · OPERATOR WORKSPACE</span>
          <span>{lastUpdated ? `Data refreshed ${lastUpdated.toLocaleTimeString("en-BD", { hour: "2-digit", minute: "2-digit" })}` : "Personal records"} · Demo data only</span>
        </footer>
      </main>
    </div>
  );
}

function Kpi({ icon, label, value, note, tone }: { icon: ReactNode; label: string; value: string; note: string; tone: string }) {
  return <article className={`op-kpi op-kpi--${tone}`}><div className="op-kpi-icon">{icon}</div><span>{label}</span><strong>{value}</strong><small>{note}</small></article>;
}

function PanelHeading({ title, subtitle, action }: { title: string; subtitle: string; action?: React.ReactNode }) {
  return <div className="op-panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div>{action}</div>;
}

function SummaryLine({ label, value, highlight = false }: { label: string; value: string; highlight?: boolean }) {
  return <div className={`op-summary-line ${highlight ? "is-highlight" : ""}`}><span>{label}</span><strong>{value}</strong></div>;
}

function MiniStat({ label, value }: { label: string; value: string }) {
  return <div className="op-mini-stat"><span>{label}</span><strong>{value}</strong></div>;
}

function Empty({ message }: { message: string }) {
  return <div className="op-empty"><Activity size={20} /><span>{message}</span></div>;
}

function PerformanceTable({ rows }: { rows: WorkerPerformance[] }) {
  return <div className="op-table-wrap"><table className="op-table"><thead><tr><th>Date</th><th>Operation</th><th>Actual / target</th><th>Efficiency</th><th>Quality</th><th>Attendance</th><th>Hours</th></tr></thead><tbody>
    {rows.map((row) => <tr key={row.performance_record_id}><td>{formatDate(row.record_date)}</td><td className="op-strong">{titleCase(row.operation)}</td><td>{formatNumber(number(row.actual_units))} / {formatNumber(number(row.target_units))}</td><td>{number(row.efficiency_pct).toFixed(1)}%</td><td>{number(row.quality_score_0_to_100).toFixed(1)}/100</td><td><span className={`op-attendance ${row.attendance ? "is-present" : "is-absent"}`}>{row.attendance ? "Present" : "Absent"}</span></td><td>{number(row.hours_worked).toFixed(1)}</td></tr>)}
  </tbody></table></div>;
}

export default OperatorDashboard;
