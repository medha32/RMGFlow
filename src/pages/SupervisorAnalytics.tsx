import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  Activity,
  AlertCircle,
  BarChart3,
  CheckCircle2,
  Gauge,
  RefreshCw,
  Search,
  Target,
  Users,
  Wallet,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import "./SupervisorAnalytics.css";

type SupervisorSummary = {
  supervisor_id: string;
  supervisor_name: string;
  supervisor_email: string;
  line_code: string;
  tasks_assigned: number;
  tasks_completed: number;
  tasks_on_time: number;
  on_time_rate: number;
  avg_completion_delay_hours: number;
  avg_quality_acceptance_rate: number;
  avg_target_achievement_rate: number;
  performance_band_demo_only: string;
};

type WorkforceMetrics = {
  supervisor_id: string;
  worker_count: number;
  performance_records: number;
  avg_efficiency_pct: number | null;
  avg_dhu: number | null;
  avg_rft_pct: number | null;
  attendance_rate: number | null;
  avg_worker_quality_score: number | null;
  avg_performance_bonus_bdt: number | null;
};

type RemunerationMetrics = {
  supervisor_id: string;
  remuneration_reviews: number;
  avg_increment_pct: number | null;
  total_increment_amount_bdt: number | null;
  increment_count: number;
  avg_revised_monthly_salary_bdt: number | null;
};

type HoldoutSupervisor = {
  supervisor_id: string;
  test_tasks: number;
  observed_on_time_rate: number;
  mean_predicted_on_time_probability: number;
};

type CandidateResult = {
  model: string;
  accuracy: number;
  balanced_accuracy: number;
  precision: number;
  recall: number;
  f1: number;
  roc_auc: number | null;
};

type ModelReport = {
  trained: boolean;
  synthetic_data?: boolean;
  generated_at_utc?: string;
  selected_model?: string;
  target?: string;
  metrics?: {
    accuracy: number;
    balanced_accuracy: number;
    precision: number;
    recall: number;
    f1: number;
    roc_auc: number | null;
  };
  candidate_results?: CandidateResult[];
  baseline_majority_accuracy?: number;
  accuracy_difference_vs_test_baseline?: number;
  model_selection_metric?: string;
  candidate_results_split?: string;
  fit_rows?: number;
  validation_rows?: number;
  validation_start_date?: string;
  train_rows?: number;
  test_rows?: number;
  labelled_rows_used?: number;
  in_progress_rows_excluded?: number;
  train_end_date?: string;
  test_start_date?: string;
  feature_signals?: Array<{ feature: string; importance: number; direction: string }>;
  supervisor_holdout?: HoldoutSupervisor[];
  warning?: string;
};

function pct(value: number | null | undefined) {
  return `${(Number(value ?? 0) * 100).toFixed(1)}%`;
}

function number(value: number | null | undefined) {
  return Number(value ?? 0).toLocaleString("en-US", { maximumFractionDigits: 1 });
}

function MetricCard({ icon, label, value, note }: { icon: ReactNode; label: string; value: string; note: string }) {
  return (
    <article className="sa-metric-card">
      <div className="sa-metric-icon">{icon}</div>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{note}</small>
    </article>
  );
}

export default function SupervisorAnalytics() {
  const [summaries, setSummaries] = useState<SupervisorSummary[]>([]);
  const [workforce, setWorkforce] = useState<WorkforceMetrics[]>([]);
  const [remuneration, setRemuneration] = useState<RemunerationMetrics[]>([]);
  const [modelReport, setModelReport] = useState<ModelReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [lineFilter, setLineFilter] = useState("all");

  const loadModelReport = useCallback(async () => {
    try {
      const response = await fetch(
        `${import.meta.env.BASE_URL}supervisor_ml_report.json?ts=${Date.now()}`,
        { cache: "no-store" },
      );
      if (!response.ok) {
        setModelReport(null);
        return;
      }
      setModelReport(await response.json() as ModelReport);
    } catch {
      setModelReport(null);
    }
  }, []);

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError("");

    const [summaryResult, workforceResult, remunerationResult] = await Promise.all([
      supabase
        .from("demo_supervisor_summary")
        .select("*")
        .order("on_time_rate", { ascending: false }),
      supabase
        .from("demo_supervisor_workforce_metrics")
        .select("*"),
      supabase
        .from("demo_supervisor_remuneration_metrics")
        .select("*"),
    ]);

    const messages: string[] = [];
    if (summaryResult.error) messages.push(`Supervisor summaries: ${summaryResult.error.message}`);
    if (workforceResult.error) messages.push(`Worker performance summary: ${workforceResult.error.message}`);
    if (remunerationResult.error) messages.push(`Remuneration summary: ${remunerationResult.error.message}`);

    setSummaries((summaryResult.data ?? []) as SupervisorSummary[]);
    setWorkforce((workforceResult.data ?? []) as WorkforceMetrics[]);
    setRemuneration((remunerationResult.data ?? []) as RemunerationMetrics[]);
    setError(messages.join(" | "));
    setLoading(false);
    setRefreshing(false);
    await loadModelReport();
  }, [loadModelReport]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const workforceBySupervisor = useMemo(
    () => new Map(workforce.map((row) => [row.supervisor_id, row])),
    [workforce],
  );
  const remunerationBySupervisor = useMemo(
    () => new Map(remuneration.map((row) => [row.supervisor_id, row])),
    [remuneration],
  );
  const modelHoldout = useMemo(
    () => new Map((modelReport?.supervisor_holdout ?? []).map((row) => [row.supervisor_id, row])),
    [modelReport],
  );

  const lines = useMemo(
    () => [...new Set(summaries.map((row) => row.line_code))].sort(),
    [summaries],
  );
  const filteredRows = useMemo(() => summaries
    .filter((row) => lineFilter === "all" || row.line_code === lineFilter)
    .filter((row) => `${row.supervisor_name} ${row.supervisor_email} ${row.supervisor_id} ${row.line_code}`
      .toLowerCase().includes(search.toLowerCase().trim()))
    .sort((a, b) => Number(b.on_time_rate) - Number(a.on_time_rate)), [summaries, lineFilter, search]);

  const totals = useMemo(() => {
    const assigned = summaries.reduce((sum, row) => sum + Number(row.tasks_assigned || 0), 0);
    const completed = summaries.reduce((sum, row) => sum + Number(row.tasks_completed || 0), 0);
    const onTime = summaries.reduce((sum, row) => sum + Number(row.tasks_on_time || 0), 0);
    const weightedDelay = summaries.reduce(
      (sum, row) => sum + Number(row.avg_completion_delay_hours || 0) * Number(row.tasks_completed || 0), 0,
    );
    const weightedTaskQuality = summaries.reduce(
      (sum, row) => sum + Number(row.avg_quality_acceptance_rate || 0) * Number(row.tasks_completed || 0), 0,
    );
    const performanceRows = workforce.reduce((sum, row) => sum + Number(row.performance_records || 0), 0);
    const weightedEfficiency = workforce.reduce(
      (sum, row) => sum + Number(row.avg_efficiency_pct || 0) * Number(row.performance_records || 0), 0,
    );
    const weightedDhu = workforce.reduce(
      (sum, row) => sum + Number(row.avg_dhu || 0) * Number(row.performance_records || 0), 0,
    );
    const remunerationReviews = remuneration.reduce((sum, row) => sum + Number(row.remuneration_reviews || 0), 0);
    const weightedIncrement = remuneration.reduce(
      (sum, row) => sum + Number(row.avg_increment_pct || 0) * Number(row.remuneration_reviews || 0), 0,
    );
    return {
      assigned,
      completed,
      onTime,
      onTimeRate: completed ? onTime / completed : 0,
      avgDelay: completed ? weightedDelay / completed : 0,
      avgTaskQuality: completed ? weightedTaskQuality / completed : 0,
      workers: workforce.reduce((sum, row) => sum + Number(row.worker_count || 0), 0),
      avgEfficiency: performanceRows ? weightedEfficiency / performanceRows : 0,
      avgDhu: performanceRows ? weightedDhu / performanceRows : 0,
      avgIncrement: remunerationReviews ? weightedIncrement / remunerationReviews : 0,
      performanceRows,
      remunerationReviews,
    };
  }, [summaries, workforce, remuneration]);

  const topSupervisor = filteredRows[0];
  const lowSupervisor = [...filteredRows].sort((a, b) => Number(a.on_time_rate) - Number(b.on_time_rate))[0];

  return (
    <div className="sa-page">


      {error && <div className="sa-error"><AlertCircle size={16} />{error}</div>}

      <div className="sa-toolbar">
        <div>
          <span className="sa-eyebrow">WORKFORCE ANALYTICS</span>
          <h2>Supervisor delivery performance</h2>
          <p>Combines assignment delivery, linked worker performance and remuneration trends.</p>
        </div>
        <button className="sa-refresh" type="button" onClick={() => void loadData(true)} disabled={refreshing}>
          <RefreshCw size={15} className={refreshing ? "sa-spin" : ""} /> Refresh
        </button>
      </div>

      {loading ? (
        <div className="sa-loading"><RefreshCw size={17} className="sa-spin" /> Loading supervisor performance data...</div>
      ) : summaries.length === 0 ? (
        <div className="sa-empty">
          <BarChart3 size={24} />
          <strong>No supervisor summary rows found</strong>
          <span>Check the demo CSV import and run the updated admin analytics SQL to create the secure summary views.</span>
        </div>
      ) : (
        <>
          <div className="sa-metric-grid">
            <MetricCard icon={<Users size={18} />} label="SUPERVISORS" value={number(summaries.length)} note="Synthetic supervisor directory" />
            <MetricCard icon={<Users size={18} />} label="TEAM MEMBERS" value={number(totals.workers)} note="Distinct workers across supervisor teams" />
            <MetricCard icon={<CheckCircle2 size={18} />} label="TASKS COMPLETED" value={number(totals.completed)} note={`${number(totals.assigned)} assigned in total`} />
            <MetricCard icon={<Target size={18} />} label="ON-TIME COMPLETION" value={pct(totals.onTimeRate)} note={`${number(totals.onTime)} completed on time`} />
            <MetricCard icon={<Gauge size={18} />} label="AVG. WORKER EFFICIENCY" value={`${number(totals.avgEfficiency)}%`} note={`${number(totals.performanceRows)} daily records`} />
            <MetricCard icon={<Activity size={18} />} label="AVG. WORKER DHU" value={number(totals.avgDhu)} note="Defects per hundred units" />
            <MetricCard icon={<Wallet size={18} />} label="AVG. PAY INCREMENT" value={`${number(totals.avgIncrement)}%`} note={`${number(totals.remunerationReviews)} synthetic reviews`} />
          </div>

          <section className="sa-panel">
            <div className="sa-panel-heading">
              <div>
                <h3>Supervisor and team comparison</h3>
                <p>Sorted by observed on-time completion rate. Team metrics aggregate linked worker records.</p>
              </div>
              <span className="sa-count">{filteredRows.length} supervisors</span>
            </div>
            <div className="sa-filters">
              <label className="sa-search">
                <Search size={15} />
                <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search supervisor or email" />
              </label>
              <select aria-label="Filter by line" value={lineFilter} onChange={(event) => setLineFilter(event.target.value)}>
                <option value="all">All lines</option>
                {lines.map((line) => <option key={line} value={line}>{line}</option>)}
              </select>
            </div>
            <div className="sa-table-wrap">
              <table className="sa-table">
                <thead>
                  <tr>
                    <th>Supervisor</th><th>Line</th><th>Workers</th><th>Tasks</th><th>On time</th>
                    <th>Avg. delay</th><th>Task quality</th><th>Worker efficiency</th><th>Worker DHU</th>
                    <th>Avg. increment</th><th>ML test estimate</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => {
                    const rate = Math.min(100, Math.max(0, Number(row.on_time_rate || 0) * 100));
                    const team = workforceBySupervisor.get(row.supervisor_id);
                    const pay = remunerationBySupervisor.get(row.supervisor_id);
                    const holdout = modelHoldout.get(row.supervisor_id);
                    return (
                      <tr key={row.supervisor_id}>
                        <td><strong>{row.supervisor_name}</strong><small>{row.supervisor_email}</small><small>{row.supervisor_id}</small></td>
                        <td>{row.line_code}</td>
                        <td>{number(team?.worker_count ?? 0)}</td>
                        <td>{number(row.tasks_completed)} / {number(row.tasks_assigned)}</td>
                        <td>
                          <div className="sa-rate-cell">
                            <strong>{rate.toFixed(1)}%</strong>
                            <span className="sa-rate-track"><i style={{ width: `${rate}%` }} /></span>
                            <small>{number(row.tasks_on_time)} on time</small>
                          </div>
                        </td>
                        <td>{number(row.avg_completion_delay_hours)}h</td>
                        <td>{pct(row.avg_quality_acceptance_rate)}</td>
                        <td>{team ? `${number(team.avg_efficiency_pct)}%` : "—"}</td>
                        <td>{number(team?.avg_dhu)}</td>
                        <td>{pay ? `${number(pay.avg_increment_pct)}%` : "—"}</td>
                        <td>{holdout ? <><strong>{pct(holdout.mean_predicted_on_time_probability)}</strong><small>{number(holdout.test_tasks)} holdout tasks</small></> : <span className="sa-muted">Train model first</span>}</td>
                      </tr>
                    );
                  })}
                  {filteredRows.length === 0 && <tr><td colSpan={11} className="sa-no-rows">No supervisors match this search/filter.</td></tr>}
                </tbody>
              </table>
            </div>
            <div className="sa-table-footnote">
              Task quality is taken from supervisor task summaries; worker efficiency and DHU are averaged from the linked daily worker records.
              Pay increments are displayed as synthetic historical aggregates only.
            </div>
          </section>

          <section className="sa-model-panel">
            <div className="sa-model-heading">
              <div className="sa-model-icon"><Activity size={19} /></div>
              <div><span className="sa-eyebrow">MACHINE LEARNING PROTOTYPE</span><h3>Assignment on-time prediction</h3><p>Estimates task completion by deadline from assignment-time features.</p></div>
            </div>
            {!modelReport?.trained ? (
              <div className="sa-model-empty">
                <strong>Model report not generated yet</strong>
                <span>Train the model from the local synthetic CSV dataset, then refresh this page.</span>
                <code>python -m pip install -r requirements-ml.txt</code>
                <code>python scripts/train_supervisor_model.py</code>
              </div>
            ) : (
              <>


                <div className="sa-feature-list">
                  <h4>Top model signals (not causal explanations)</h4>
                  {(modelReport.feature_signals ?? []).slice(0, 8).map((item) => {
                    const max = Math.max(0.0001, ...(modelReport.feature_signals ?? []).map((feature) => feature.importance));
                    const width = Math.max(2, (item.importance / max) * 100);
                    return <div className="sa-feature-row" key={item.feature}><span>{item.feature}</span><div><i style={{ width: `${width}%` }} /></div><small>{item.direction}</small></div>;
                  })}
                </div>

              </>
            )}
          </section>

          <div className="sa-insight-row">
            <div><span>Highest observed on-time rate</span><strong>{topSupervisor?.supervisor_name ?? "—"}</strong><small>{topSupervisor ? `${pct(topSupervisor.on_time_rate)} · ${topSupervisor.line_code}` : "No data"}</small></div>
            <div><span>Lowest observed on-time rate</span><strong>{lowSupervisor?.supervisor_name ?? "—"}</strong><small>{lowSupervisor ? `${pct(lowSupervisor.on_time_rate)} · ${lowSupervisor.line_code}` : "No data"}</small></div>
          </div>
        </>
      )}
    </div>
  );
}

