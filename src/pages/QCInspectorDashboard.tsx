import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  Activity,
  AlertCircle,
  BadgeCheck,
  ClipboardCheck,
  FileSearch,
  Factory,
  Filter,
  Gauge,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  TrendingDown,
  X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import AccountMenu from "../components/AccountMenu";
import "./QCInspectorDashboard.css";

type QCInspectorDashboardProps = {
  userId: string;
  userEmail: string;
  userName?: string;
  onLogout: () => void;
};

type TabKey = "overview" | "quality-records" | "inspection-log";

type QualitySummary = {
  total_records: number | string;
  total_actual_units: number | string;
  total_target_units: number | string;
  total_defects: number | string;
  weighted_dhu: number | string;
  weighted_rft: number | string;
  avg_quality_score: number | string;
  worker_count: number | string;
  line_count: number | string;
  records_needing_review: number | string;
};

type LineSummary = {
  line_code: string;
  records: number | string;
  actual_units: number | string;
  defect_count: number | string;
  weighted_dhu: number | string;
  weighted_rft: number | string;
  avg_quality_score: number | string;
  records_needing_review: number | string;
};

type QualityRecord = {
  performance_record_id: string;
  worker_id: string;
  worker_name: string;
  record_date: string;
  line_code: string;
  operation: string;
  target_units: number | string;
  actual_units: number | string;
  defect_count: number | string;
  dhu: number | string;
  rft_pct: number | string;
  quality_score_0_to_100: number | string;
};

type WorkerOption = {
  worker_id: string;
  full_name: string;
  email: string;
  line_code: string;
  employee_code: string;
};

type InspectionRecord = {
  id: string;
  inspection_ref: string;
  inspector_name: string;
  inspector_email: string;
  inspection_date: string;
  line_code: string;
  worker_id: string;
  worker_name: string;
  operation: string;
  inspection_stage: string;
  sample_size: number;
  defective_units: number;
  defect_count: number;
  defect_type: string;
  severity: string;
  result: string;
  notes: string | null;
  created_at: string;
};

type InspectionForm = {
  inspection_date: string;
  worker_id: string;
  operation: string;
  inspection_stage: string;
  sample_size: string;
  defective_units: string;
  defect_count: string;
  defect_type: string;
  severity: string;
  result: string;
  notes: string;
};

const asNumber = (value: number | string | null | undefined) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const numberFormat = (value: number) => Math.round(value).toLocaleString("en-BD");
const percent = (value: number | string) => `${asNumber(value).toFixed(2)}%`;
const dateLabel = (value: string | null | undefined) => {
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
const titleCase = (value: string) => value.replaceAll("_", " ").replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const todayDhaka = () => new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());

const emptyForm = (): InspectionForm => ({
  inspection_date: todayDhaka(),
  worker_id: "",
  operation: "",
  inspection_stage: "inline",
  sample_size: "50",
  defective_units: "0",
  defect_count: "0",
  defect_type: "none",
  severity: "minor",
  result: "pass",
  notes: "",
});

function QCInspectorDashboard({ userId, userEmail, userName, onLogout }: QCInspectorDashboardProps) {
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const [summary, setSummary] = useState<QualitySummary | null>(null);
  const [lineSummaries, setLineSummaries] = useState<LineSummary[]>([]);
  const [qualityRecords, setQualityRecords] = useState<QualityRecord[]>([]);
  const [workers, setWorkers] = useState<WorkerOption[]>([]);
  const [inspections, setInspections] = useState<InspectionRecord[]>([]);
  const [inspectionCount, setInspectionCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [success, setSuccess] = useState("");
  const [showInspectionForm, setShowInspectionForm] = useState(false);
  const [form, setForm] = useState<InspectionForm>(emptyForm);
  const [lineFilter, setLineFilter] = useState("all");
  const [recordSearch, setRecordSearch] = useState("");
  const [inspectionSearch, setInspectionSearch] = useState("");
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setLoadError("");

    try {
      const [summaryResult, lineResult, qualityResult, workerResult, inspectionResult] = await Promise.all([
        supabase.rpc("qc_get_quality_summary"),
        supabase.rpc("qc_get_line_quality_summary"),
        supabase.rpc("qc_get_recent_quality_records", { p_limit: 800 }),
        supabase.rpc("qc_get_worker_directory"),
        supabase.from("qc_inspector_demo_entries")
          .select("id, inspection_ref, inspector_name, inspector_email, inspection_date, line_code, worker_id, worker_name, operation, inspection_stage, sample_size, defective_units, defect_count, defect_type, severity, result, notes, created_at", { count: "exact" })
          .order("created_at", { ascending: false })
          .limit(100),
      ]);

      const errors = [summaryResult.error, lineResult.error, qualityResult.error, workerResult.error, inspectionResult.error]
        .filter((item): item is NonNullable<typeof item> => Boolean(item))
        .map((item) => item.message);

      if (errors.length) {
        setLoadError(`${errors.join(" · ")} — Run supabase/qc_inspector_setup.sql in Supabase SQL Editor and confirm that this account has the approved qc_inspector role.`);
      }

      setSummary(((summaryResult.data as QualitySummary[] | null) ?? [])[0] ?? null);
      setLineSummaries((lineResult.data as LineSummary[] | null) ?? []);
      setQualityRecords((qualityResult.data as QualityRecord[] | null) ?? []);
      setWorkers((workerResult.data as WorkerOption[] | null) ?? []);
      setInspections((inspectionResult.data as InspectionRecord[] | null) ?? []);
      setInspectionCount(inspectionResult.count ?? 0);
      setLastUpdated(new Date());
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load quality data.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    // Load quality data when the signed-in QC workspace opens.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const channel = supabase
      .channel("rmgflow-qc-inspection-updates")
      .on("postgres_changes", { event: "*", schema: "public", table: "qc_inspector_demo_entries" }, () => void loadData(true))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [loadData]);

  const metrics = useMemo(() => {
    if (!summary) return null;
    return {
      records: asNumber(summary.total_records),
      actual: asNumber(summary.total_actual_units),
      target: asNumber(summary.total_target_units),
      defects: asNumber(summary.total_defects),
      dhu: asNumber(summary.weighted_dhu),
      rft: asNumber(summary.weighted_rft),
      quality: asNumber(summary.avg_quality_score),
      workers: asNumber(summary.worker_count),
      lines: asNumber(summary.line_count),
      flagged: asNumber(summary.records_needing_review),
    };
  }, [summary]);

  const selectedWorker = workers.find((worker) => worker.worker_id === form.worker_id) ?? null;

  const filteredQualityRecords = useMemo(() => {
    const term = recordSearch.trim().toLowerCase();
    return qualityRecords.filter((record) => {
      if (lineFilter !== "all" && record.line_code !== lineFilter) return false;
      if (!term) return true;
      return [record.worker_name, record.worker_id, record.line_code, record.operation, record.performance_record_id]
        .some((value) => (value ?? "").toLowerCase().includes(term));
    });
  }, [qualityRecords, lineFilter, recordSearch]);

  const filteredInspections = useMemo(() => {
    const term = inspectionSearch.trim().toLowerCase();
    return inspections.filter((record) => [
      record.inspection_ref, record.worker_name, record.worker_id, record.line_code,
      record.operation, record.defect_type, record.result, record.inspector_name,
    ].some((value) => (value ?? "").toLowerCase().includes(term)));
  }, [inspections, inspectionSearch]);

  const handleInspectionSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoadError("");
    setSuccess("");

    if (!selectedWorker) {
      setLoadError("Select a worker before saving the inspection.");
      return;
    }

    const sampleSize = Number(form.sample_size);
    const defectiveUnits = Number(form.defective_units);
    const defectCount = Number(form.defect_count);
    if (!Number.isInteger(sampleSize) || sampleSize < 1) {
      setLoadError("Sample size must be a whole number greater than zero.");
      return;
    }
    if (!Number.isInteger(defectiveUnits) || defectiveUnits < 0 || defectiveUnits > sampleSize) {
      setLoadError("Defective units must be between zero and the sample size.");
      return;
    }
    if (!Number.isInteger(defectCount) || defectCount < 0) {
      setLoadError("Defect count must be a non-negative whole number.");
      return;
    }
    if (defectiveUnits > 0 && form.defect_type === "none") {
      setLoadError("Choose a defect type when defective units are recorded.");
      return;
    }

    setSaving(true);
    const inspectionRef = `QC-${form.inspection_date.replaceAll("-", "")}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const payload = {
      inspection_ref: inspectionRef,
      inspector_id: userId,
      inspector_name: userName?.trim() || userEmail.split("@")[0],
      inspector_email: userEmail.trim().toLowerCase(),
      inspection_date: form.inspection_date,
      line_code: selectedWorker.line_code,
      worker_id: selectedWorker.worker_id,
      worker_name: selectedWorker.full_name,
      operation: form.operation.trim() || "Not specified",
      inspection_stage: form.inspection_stage,
      sample_size: sampleSize,
      defective_units: defectiveUnits,
      defect_count: defectCount,
      defect_type: form.defect_type,
      severity: form.severity,
      result: form.result,
      notes: form.notes.trim() || null,
    };

    const { error } = await supabase.from("qc_inspector_demo_entries").insert(payload);
    setSaving(false);
    if (error) {
      setLoadError(`Could not save inspection: ${error.message}. Confirm that the QC Inspector SQL migration has been run.`);
      return;
    }

    setSuccess(`Inspection ${inspectionRef} was saved.`);
    setForm(emptyForm());
    setShowInspectionForm(false);
    setActiveTab("inspection-log");
    await loadData(true);
  };

  const tabs: Array<{ id: TabKey; label: string; Icon: typeof Activity }> = [
    { id: "overview", label: "Overview", Icon: Activity},
    { id: "quality-records", label: "Quality records", Icon: FileSearch},
    { id: "inspection-log", label: "Inspection log", Icon: ClipboardCheck},
  ];

  return (
    <div className="qc-app-shell">
      <header className="qc-topbar">
        <div className="qc-brand">
          <div className="qc-brand-mark"><Factory size={19} /></div>
          <div><strong>RMGFLOW</strong><span>QUALITY INSPECTOR WORKSPACE</span></div>
        </div>
        <nav className="qc-navigation" aria-label="QC Inspector workspace navigation">
          {tabs.map(({ id, label, Icon}) => (
            <button key={id} type="button" className={activeTab === id ? "is-active" : ""} onClick={() => setActiveTab(id)}>
              <Icon size={15} /> <span className="rmg-nav-emoji"></span>{label}
            </button>
          ))}
        </nav>
        <div className="qc-topbar-actions">
          <span className="qc-user-email">{userEmail}</span>
          <AccountMenu userId={userId} userEmail={userEmail} userName={userName} userRole="qc_inspector" onLogout={onLogout} />
        </div>
      </header>

      <main className="qc-main">
        <div className="qc-breadcrumb">RMGFlow <span>/</span> Quality control <span>/</span> {tabs.find((tab) => tab.id === activeTab)?.label}</div>
        <div className="qc-heading-row">
          <div>
            <span className="qc-eyebrow">QUALITY ASSURANCE</span>
            <h1>{activeTab === "overview" ? "Quality control center" : activeTab === "quality-records" ? "Quality performance records" : "Inspection log"}</h1>
            <p>{activeTab === "overview" ? "Monitor production quality, defect trends and inspection activity across the factory." : activeTab === "quality-records" ? "Review historical quality indicators from the imported worker performance records." : "Record and review inspections entered by the QC team."}</p>
          </div>
          <div className="qc-heading-actions">
            {activeTab !== "inspection-log" && <button type="button" className="qc-primary-button" onClick={() => { setForm(emptyForm()); setShowInspectionForm(true); }}><Plus size={15} /> Record inspection</button>}
            <button type="button" className="qc-refresh-button" onClick={() => void loadData(true)} disabled={refreshing}><RefreshCw size={15} className={refreshing ? "qc-spin" : ""} /> Refresh</button>
          </div>
        </div>

        {loadError && <div className="qc-alert qc-alert--error"><AlertCircle size={17} /><span>{loadError}</span><button type="button" onClick={() => setLoadError("")} aria-label="Dismiss error"><X size={15} /></button></div>}
        {success && <div className="qc-alert qc-alert--success"><BadgeCheck size={17} /><span>{success}</span><button type="button" onClick={() => setSuccess("")} aria-label="Dismiss message"><X size={15} /></button></div>}

        {loading ? (
          <div className="qc-loading"><RefreshCw size={18} className="qc-spin" /> Loading quality workspace…</div>
        ) : (
          <>
            {activeTab === "overview" && (
              <>
                <section className="qc-identity-card">
                  <div className="qc-identity-icon"><ShieldCheck size={24} /></div>
                  <div className="qc-identity-copy"><span>INSPECTOR</span><strong>{userName?.trim() || userEmail.split("@")[0]}</strong><small>{userEmail}</small></div>
                  <div className="qc-identity-meta"><span>{metrics?.lines ?? 0} production lines</span><span>{metrics?.workers ?? 0} workers represented</span><span>{inspectionCount} inspections logged</span></div>
                </section>

                <section className="qc-kpi-grid">
                  <Kpi icon={<ClipboardCheck size={18} />} label="QUALITY RECORDS" value={numberFormat(metrics?.records ?? 0)} note="Imported daily performance records" tone="blue" />
                  <Kpi icon={<ShieldAlert size={18} />} label="RECORDED DEFECTS" value={numberFormat(metrics?.defects ?? 0)} note={`${numberFormat(metrics?.actual ?? 0)} units represented`} tone="amber" />
                  <Kpi icon={<TrendingDown size={18} />} label="WEIGHTED DHU" value={percent(metrics?.dhu ?? 0)} note="Total defects per 100 output units" tone="red" />
                  <Kpi icon={<BadgeCheck size={18} />} label="WEIGHTED RFT" value={percent(metrics?.rft ?? 0)} note="Output-weighted first-time pass rate" tone="green" />
                </section>

                <section className="qc-kpi-grid qc-kpi-grid--three">
                  <Kpi icon={<Gauge size={18} />} label="AVERAGE QUALITY SCORE" value={metrics ? `${metrics.quality.toFixed(1)}/100` : "—"} note="Average across imported records" tone="purple" />
                  <Kpi icon={<AlertCircle size={18} />} label="REVIEW FLAGS" value={numberFormat(metrics?.flagged ?? 0)} note="Demo flag: DHU ≥ 5 or score < 85" tone="amber" />
                  <Kpi icon={<ClipboardCheck size={18} />} label="QC INSPECTIONS LOGGED" value={numberFormat(inspectionCount)} note="Inspection entries submitted by QC" tone="blue" />
                </section>

                <section className="qc-content-grid">
                  <article className="qc-panel">
                    <PanelHeading title="Line-wise quality overview" subtitle="Weighted indicators from the imported daily records." />
                    {lineSummaries.length ? <div className="qc-line-list">{lineSummaries.map((line) => (
                      <div className="qc-line-row" key={line.line_code}>
                        <div className="qc-line-top"><strong>{line.line_code}</strong><span>{numberFormat(asNumber(line.records))} records · {numberFormat(asNumber(line.actual_units))} units</span></div>
                        <div className="qc-line-bar"><span style={{ width: `${Math.min(100, asNumber(line.avg_quality_score))}%` }} /></div>
                        <div className="qc-line-stats"><span>Quality <b>{asNumber(line.avg_quality_score).toFixed(1)}</b></span><span>DHU <b>{percent(line.weighted_dhu)}</b></span><span>RFT <b>{percent(line.weighted_rft)}</b></span><span>Flags <b>{numberFormat(asNumber(line.records_needing_review))}</b></span></div>
                      </div>
                    ))}</div> : <Empty message="No quality history is available yet." />}
                  </article>

                  <article className="qc-panel">
                    <PanelHeading title="Quality review guide" subtitle="Use these as demo review signals, not formal AQL acceptance rules." />
                    <div className="qc-review-guide">
                      <div><span className="qc-guide-dot qc-guide-dot--red" /><p><strong>Prioritize higher DHU</strong><small>Check records with a higher defect rate against the physical sample.</small></p></div>
                      <div><span className="qc-guide-dot qc-guide-dot--amber" /><p><strong>Review lower quality scores</strong><small>Compare low scores with the operation and defect notes.</small></p></div>
                      <div><span className="qc-guide-dot qc-guide-dot--green" /><p><strong>Record inspection findings</strong><small>Save sample size, defective units, defect type and disposition.</small></p></div>
                    </div>
                    <button type="button" className="qc-secondary-button" onClick={() => setShowInspectionForm(true)}><Plus size={15} /> Create inspection record</button>
                  </article>
                </section>

                <article className="qc-panel">
                  <PanelHeading title="Latest quality records" subtitle="Recent imported worker-level quality history." action={<button type="button" onClick={() => setActiveTab("quality-records")}>View all records <Search size={14} /></button>} />
                  {qualityRecords.length ? <QualityTable rows={qualityRecords.slice(0, 8)} /> : <Empty message="No historical quality records were returned." />}
                </article>
              </>
            )}

            {activeTab === "quality-records" && (
              <article className="qc-panel">
                <PanelHeading title="Imported quality performance" subtitle={`Showing up to ${qualityRecords.length} recent rows from the synthetic worker performance dataset.`} />
                <div className="qc-table-tools">
                  <label className="qc-search"><Search size={15} /><input value={recordSearch} onChange={(event) => setRecordSearch(event.target.value)} placeholder="Search worker, line, operation or record" /></label>
                  <label className="qc-filter"><Filter size={15} /><select value={lineFilter} onChange={(event) => setLineFilter(event.target.value)}><option value="all">All lines</option>{lineSummaries.map((line) => <option key={line.line_code} value={line.line_code}>{line.line_code}</option>)}</select></label>
                  <span>{filteredQualityRecords.length} matching rows</span>
                </div>
                {filteredQualityRecords.length ? <QualityTable rows={filteredQualityRecords} /> : <Empty message="No quality records match these filters." />}
              </article>
            )}

            {activeTab === "inspection-log" && (
              <article className="qc-panel">
                <PanelHeading title="QC inspection register" subtitle="Inspection records created by approved QC inspectors." action={<button type="button" onClick={() => { setForm(emptyForm()); setShowInspectionForm(true); }}><Plus size={14} /> New inspection</button>} />
                <div className="qc-table-tools"><label className="qc-search"><Search size={15} /><input value={inspectionSearch} onChange={(event) => setInspectionSearch(event.target.value)} placeholder="Search inspection, worker, line or result" /></label><span>{inspectionCount} total inspection records · latest {inspections.length} loaded</span></div>
                {filteredInspections.length ? <div className="qc-table-wrap"><table className="qc-table"><thead><tr><th>Inspection</th><th>Date</th><th>Worker</th><th>Line / operation</th><th>Sample</th><th>Defective</th><th>Defect / severity</th><th>Result</th><th>Inspector</th></tr></thead><tbody>
                  {filteredInspections.map((row) => <tr key={row.id}><td className="qc-strong">{row.inspection_ref}</td><td>{dateLabel(row.inspection_date)}</td><td><strong>{row.worker_name}</strong><small>{row.worker_id}</small></td><td>{row.line_code}<small>{titleCase(row.operation)}</small></td><td>{numberFormat(row.sample_size)}</td><td>{numberFormat(row.defective_units)} / {numberFormat(row.defect_count)} defects</td><td>{titleCase(row.defect_type)}<small>{titleCase(row.severity)}</small></td><td><ResultBadge value={row.result} /></td><td>{row.inspector_name}</td></tr>)}
                </tbody></table></div> : <Empty message="No inspection records have been entered yet. Use New inspection to record a QC check." />}
              </article>
            )}
          </>
        )}
        <footer className="qc-footer"><span>RMGFLOW · QUALITY ASSURANCE WORKSPACE</span><span>{lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString("en-BD", { hour: "2-digit", minute: "2-digit" })}` : "Quality monitoring"} · Historical demo data</span></footer>
      </main>

      {showInspectionForm && (
        <div className="qc-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowInspectionForm(false); }}>
          <section className="qc-modal" role="dialog" aria-modal="true" aria-labelledby="qc-inspection-title">
            <div className="qc-modal-heading"><div><span className="qc-eyebrow">QUALITY CONTROL</span><h2 id="qc-inspection-title">Record an inspection</h2><p>Enter findings from a physical sample check.</p></div><button type="button" className="qc-close-button" onClick={() => setShowInspectionForm(false)} aria-label="Close"><X size={18} /></button></div>
            <form className="qc-form" onSubmit={(event) => void handleInspectionSubmit(event)}>
              <div className="qc-form-grid">
                <label>INSPECTION DATE<input type="date" value={form.inspection_date} onChange={(event) => setForm((current) => ({ ...current, inspection_date: event.target.value }))} required /></label>
                <label>WORKER<select value={form.worker_id} onChange={(event) => setForm((current) => ({ ...current, worker_id: event.target.value }))} required><option value="">Select worker</option>{workers.map((worker) => <option key={worker.worker_id} value={worker.worker_id}>{worker.full_name} · {worker.worker_id} · {worker.line_code}</option>)}</select></label>
                <label>LINE<input value={selectedWorker?.line_code ?? "Select a worker"} readOnly /></label>
                <label>OPERATION<input value={form.operation} onChange={(event) => setForm((current) => ({ ...current, operation: event.target.value }))} placeholder="e.g. side seam" /></label>
                <label>INSPECTION STAGE<select value={form.inspection_stage} onChange={(event) => setForm((current) => ({ ...current, inspection_stage: event.target.value }))}><option value="inline">Inline</option><option value="end_line">End-line</option><option value="final">Final</option><option value="recheck">Recheck</option></select></label>
                <label>SAMPLE SIZE<input type="number" min="1" step="1" value={form.sample_size} onChange={(event) => setForm((current) => ({ ...current, sample_size: event.target.value }))} required /></label>
                <label>DEFECTIVE UNITS<input type="number" min="0" max={form.sample_size} step="1" value={form.defective_units} onChange={(event) => setForm((current) => ({ ...current, defective_units: event.target.value }))} required /></label>
                <label>TOTAL DEFECTS<input type="number" min="0" step="1" value={form.defect_count} onChange={(event) => setForm((current) => ({ ...current, defect_count: event.target.value }))} required /></label>
                <label>DEFECT TYPE<select value={form.defect_type} onChange={(event) => setForm((current) => ({ ...current, defect_type: event.target.value }))}><option value="none">None / no defect</option><option value="stitching">Stitching</option><option value="measurement">Measurement</option><option value="fabric">Fabric</option><option value="stain">Stain / marking</option><option value="trim">Trim / accessory</option><option value="other">Other</option></select></label>
                <label>SEVERITY<select value={form.severity} onChange={(event) => setForm((current) => ({ ...current, severity: event.target.value }))}><option value="minor">Minor</option><option value="major">Major</option><option value="critical">Critical</option></select></label>
                <label>INSPECTION RESULT<select value={form.result} onChange={(event) => setForm((current) => ({ ...current, result: event.target.value }))}><option value="pass">Pass</option><option value="rework">Rework</option><option value="hold">Hold</option><option value="fail">Fail</option></select></label>
              </div>
              <label className="qc-notes-label">NOTES<textarea rows={3} value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} placeholder="Describe the sample, defect location or corrective action." /></label>
              <div className="qc-form-footer"><span>Saved under {userEmail}</span><div><button type="button" className="qc-secondary-button" onClick={() => setShowInspectionForm(false)}>Cancel</button><button type="submit" className="qc-primary-button" disabled={saving || workers.length === 0}>{saving ? "Saving…" : "Save inspection"}</button></div></div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

function Kpi({ icon, label, value, note, tone }: { icon: ReactNode; label: string; value: string; note: string; tone: string }) {
  return <article className={`qc-kpi qc-kpi--${tone}`}><div className="qc-kpi-icon">{icon}</div><span>{label}</span><strong>{value}</strong><small>{note}</small></article>;
}

function PanelHeading({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) {
  return <div className="qc-panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div>{action}</div>;
}

function Empty({ message }: { message: string }) {
  return <div className="qc-empty"><ClipboardCheck size={21} /><span>{message}</span></div>;
}

function ResultBadge({ value }: { value: string }) {
  return <span className={`qc-result qc-result--${value}`}>{titleCase(value)}</span>;
}

function QualityTable({ rows }: { rows: QualityRecord[] }) {
  return <div className="qc-table-wrap"><table className="qc-table"><thead><tr><th>Date</th><th>Worker</th><th>Line</th><th>Operation</th><th>Output</th><th>Defects</th><th>DHU</th><th>RFT</th><th>Quality score</th><th>Review</th></tr></thead><tbody>
    {rows.map((row) => {
      const review = asNumber(row.dhu) >= 5 || asNumber(row.quality_score_0_to_100) < 85;
      return <tr key={row.performance_record_id}><td>{dateLabel(row.record_date)}</td><td><strong>{row.worker_name}</strong><small>{row.worker_id}</small></td><td>{row.line_code}</td><td>{titleCase(row.operation)}</td><td>{numberFormat(asNumber(row.actual_units))} / {numberFormat(asNumber(row.target_units))}</td><td>{numberFormat(asNumber(row.defect_count))}</td><td>{percent(row.dhu)}</td><td>{percent(row.rft_pct)}</td><td>{asNumber(row.quality_score_0_to_100).toFixed(1)}/100</td><td><span className={`qc-review-pill ${review ? "is-review" : "is-clear"}`}>{review ? "Review" : "Monitor"}</span></td></tr>;
    })}
  </tbody></table></div>;
}

export default QCInspectorDashboard;
