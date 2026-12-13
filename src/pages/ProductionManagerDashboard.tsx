import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  Activity, AlertCircle, ArrowRight, BarChart3, CalendarDays, CheckCircle2, ClipboardList,
  Clock3, Factory, Gauge, Layers3, Package, Plus, RefreshCw, Search,
  ShieldCheck, Target, Users, X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import AccountMenu from "../components/AccountMenu";
import SupervisorAnalytics from "./SupervisorAnalytics";
import "./ProductionManagerDashboard.css";

type Props = { userId: string; userEmail: string; userName?: string; onLogout: () => void };
type TabKey = "overview" | "orders" | "line-planning" | "supervisor-analytics" | "monitoring" | "risks";
type Buyer = { id: string; name: string };
type Order = { id: string; po_number: string; buyer_id: string; quantity: number | string; ex_factory_date: string; status: string; created_at?: string };
type StyleRow = { id: string; po_id: string; style_no: string; smv: number | string; quantity: number | string };
type Operation = { id: string; style_id: string | null; name: string; operation_code: string | null; machine_type: string | null; smv: number | string; sequence: number; is_active: boolean };
type Line = { id: string; line_code: string; name: string; is_active: boolean };
type Worker = { id: string; line_id: string; is_active: boolean; current_operation_id: string | null };
type HourlyRow = { id: string; line_id: string; po_id: string; operation_id: string; hour_slot: string; target: number | string; actual: number | string; operators: number | string; working_minutes: number | string; created_at: string };
type Downtime = { id: string; line_id: string; po_id: string | null; operation_id: string | null; reason: string; description: string | null; started_at: string; ended_at: string | null };
type Inspection = { id: string; line_id: string; po_id: string; garments_inspected: number | string; passed_first_time: number | string; inspected_at: string };
type Defect = { id: string; inspection_id: string; quantity: number | string; defect_type: string };
type SupervisorAssignment = { supervisor_id: string; line_id: string };
type SupervisorProfile = { id: string; full_name: string | null; email: string | null };
type SupervisorPerformance = {
  supervisor_id: string;
  on_time_rate: number | null;
  avg_target_achievement_rate: number | null;
  performance_band_demo_only: string | null;
};
type Plan = { id: string; po_id: string; line_id: string; planned_quantity: number | string; planned_start_date: string; planned_end_date: string; priority: string; plan_status: string; notes: string | null; created_at: string; updated_at: string };
type PlanForm = { po_id: string; line_id: string; supervisor_id: string; planned_quantity: string; planned_start_date: string; planned_end_date: string; priority: string; notes: string };

const TABS: Array<{ id: TabKey; label: string; icon: typeof Activity}> = [
  { id: "overview", label: "Overview", icon: Activity},
  { id: "orders", label: "Order planning", icon: ClipboardList},
  { id: "line-planning", label: "Line allocation", icon: Factory},
  { id: "supervisor-analytics", label: "Supervisor analytics", icon: BarChart3},
  { id: "monitoring", label: "Production monitoring", icon: Gauge},
  { id: "risks", label: "Risks & downtime", icon: AlertCircle},
];
const number = (value: number | string | null | undefined) => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const dhakaToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const addDays = (date: string, days: number) => { const d = new Date(`${date}T12:00:00+06:00`); d.setDate(d.getDate() + days); return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka" }).format(d); };
const dateLabel = (value: string | null | undefined) => {
  if (!value) return "—";
  const parsed = new Date(`${value.slice(0, 10)}T12:00:00+06:00`);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", year: "numeric" }).format(parsed);
};
const dateTimeLabel = (value: string | null | undefined) => {
  if (!value) return "—";
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Dhaka", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(parsed);
};
const statusLabel = (value: string) => value.replaceAll("_", " ").replaceAll("-", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const statusClass = (value: string) => {
  const s = value.toLowerCase();
  if (["confirmed", "in_production", "completed", "ready_for_shipment", "active"].includes(s)) return "pm-status pm-status--success";
  if (["submitted", "planned", "pending", "on_hold"].includes(s)) return "pm-status pm-status--warning";
  if (["cancelled", "blocked", "failed"].includes(s)) return "pm-status pm-status--danger";
  return "pm-status";
};
function Status({ value }: { value: string }) { return <span className={statusClass(value)}>{statusLabel(value)}</span>; }
function Metric({ icon, label, value, note, tone }: { icon: ReactNode; label: string; value: string; note: string; tone: string }) {
  return <article className="pm-kpi"><div className={`pm-kpi-icon pm-kpi-icon--${tone}`}>{icon}</div><span>{label}</span><strong>{value}</strong><small>{note}</small></article>;
}
function Empty({ title, detail, icon = <ClipboardList size={20} /> }: { title: string; detail: string; icon?: ReactNode }) {
  return <div className="pm-empty"><div>{icon}</div><strong>{title}</strong><span>{detail}</span></div>;
}

export default function ProductionManagerDashboard({ userId, userEmail, userName, onLogout }: Props) {
  const [tab, setTab] = useState<TabKey>("overview");
  const [buyers, setBuyers] = useState<Buyer[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [styles, setStyles] = useState<StyleRow[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [lines, setLines] = useState<Line[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [hourly, setHourly] = useState<HourlyRow[]>([]);
  const [downtime, setDowntime] = useState<Downtime[]>([]);
  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [defects, setDefects] = useState<Defect[]>([]);
  const [assignments, setAssignments] = useState<SupervisorAssignment[]>([]);
  const [supervisors, setSupervisors] = useState<SupervisorProfile[]>([]);
  const [supervisorPerformance, setSupervisorPerformance] = useState<SupervisorPerformance[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [savingPlan, setSavingPlan] = useState(false);
  const [showPlanForm, setShowPlanForm] = useState(false);
  const [planForm, setPlanForm] = useState<PlanForm>({ po_id: "", line_id: "", supervisor_id: "", planned_quantity: "", planned_start_date: dhakaToday(), planned_end_date: "", priority: "normal", notes: "" });

  const today = dhakaToday();
  const buyerMap = useMemo(() => new Map(buyers.map((b) => [b.id, b.name])), [buyers]);
  const styleByPo = useMemo(() => {
    const map = new Map<string, StyleRow[]>();
    styles.forEach((style) => map.set(style.po_id, [...(map.get(style.po_id) ?? []), style]));
    return map;
  }, [styles]);
  const orderMap = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);
  const lineMap = useMemo(() => new Map(lines.map((l) => [l.id, l])), [lines]);
  const supervisorMap = useMemo(() => new Map(supervisors.map((s) => [s.id, s.full_name || s.email || "Supervisor"])), [supervisors]);
  const supervisorPerformanceMap = useMemo(
    () => new Map(supervisorPerformance.map((row) => [row.supervisor_id, row])),
    [supervisorPerformance],
  );
  const rankedSupervisors = useMemo(() => [...supervisors].sort((a, b) => {
    const aRate = supervisorPerformanceMap.get(a.id)?.on_time_rate;
    const bRate = supervisorPerformanceMap.get(b.id)?.on_time_rate;
    if (aRate == null && bRate == null) return (a.full_name || a.email || "").localeCompare(b.full_name || b.email || "");
    if (aRate == null) return 1;
    if (bRate == null) return -1;
    return Number(bRate) - Number(aRate);
  }), [supervisors, supervisorPerformanceMap]);
  const operationMap = useMemo(() => new Map(operations.map((op) => [op.id, op])), [operations]);

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true); else setLoading(true);
    setErrors([]); setError("");
    try {
      const results = await Promise.all([
        supabase.from("buyers").select("id, name").order("name"),
        supabase.from("purchase_orders").select("id, po_number, buyer_id, quantity, ex_factory_date, status, created_at").order("ex_factory_date", { ascending: true }).limit(1000),
        supabase.from("styles").select("id, po_id, style_no, smv, quantity").order("style_no").limit(2000),
        supabase.from("operations").select("id, style_id, name, operation_code, machine_type, smv, sequence, is_active").eq("is_active", true).order("sequence").limit(5000),
        supabase.from("lines").select("id, line_code, name, is_active").eq("is_active", true).order("line_code"),
        supabase.from("workers").select("id, line_id, is_active, current_operation_id").eq("is_active", true).limit(2000),
        supabase.from("hourly_output").select("id, line_id, po_id, operation_id, hour_slot, target, actual, operators, working_minutes, created_at").order("created_at", { ascending: false }).limit(2500),
        supabase.from("downtime_logs").select("id, line_id, po_id, operation_id, reason, description, started_at, ended_at").order("started_at", { ascending: false }).limit(1000),
        supabase.from("qc_inspections").select("id, line_id, po_id, garments_inspected, passed_first_time, inspected_at").order("inspected_at", { ascending: false }).limit(2000),
        supabase.from("defects").select("id, inspection_id, quantity, defect_type").limit(5000),
        supabase.from("supervisor_line_assignments").select("supervisor_id, line_id"),
        supabase.from("production_line_plans").select("id, po_id, line_id, planned_quantity, planned_start_date, planned_end_date, priority, plan_status, notes, created_at, updated_at").order("planned_start_date", { ascending: true }).limit(1500),
        supabase.rpc("rmgflow_list_assignable_supervisors"),
        supabase.from("demo_supervisor_summary").select("supervisor_id, on_time_rate, avg_target_achievement_rate, performance_band_demo_only").order("on_time_rate", { ascending: false }),
      ]);
      const [buyerR, orderR, styleR, operationR, lineR, workerR, hourlyR, downtimeR, inspectionR, defectR, assignmentR, planR, supervisorProfileR, supervisorPerformanceR] = results;
      const optionalErrors = [
        buyerR.error && `Buyers: ${buyerR.error.message}`, orderR.error && `Purchase orders: ${orderR.error.message}`,
        styleR.error && `Styles: ${styleR.error.message}`, operationR.error && `Operations: ${operationR.error.message}`,
        lineR.error && `Lines: ${lineR.error.message}`, workerR.error && `Workers: ${workerR.error.message}`,
        hourlyR.error && `Hourly output: ${hourlyR.error.message}`, downtimeR.error && `Downtime: ${downtimeR.error.message}`,
        inspectionR.error && `QC inspections: ${inspectionR.error.message}`, defectR.error && `Defects: ${defectR.error.message}`,
        assignmentR.error && `Supervisor assignments: ${assignmentR.error.message}`, planR.error && `Production plans: ${planR.error.message}`,
        supervisorProfileR.error && `Supervisor directory: ${supervisorProfileR.error.message}`,
        supervisorPerformanceR.error && `Supervisor performance data: ${supervisorPerformanceR.error.message}`,
      ].filter(Boolean) as string[];
      setBuyers((buyerR.data ?? []) as Buyer[]); setOrders((orderR.data ?? []) as Order[]);
      setStyles((styleR.data ?? []) as StyleRow[]); setOperations((operationR.data ?? []) as Operation[]);
      setLines((lineR.data ?? []) as Line[]); setWorkers((workerR.data ?? []) as Worker[]);
      setHourly((hourlyR.data ?? []) as HourlyRow[]); setDowntime((downtimeR.data ?? []) as Downtime[]);
      setInspections((inspectionR.data ?? []) as Inspection[]); setDefects((defectR.data ?? []) as Defect[]);
      setAssignments((assignmentR.data ?? []) as SupervisorAssignment[]); setPlans((planR.data ?? []) as Plan[]);
      setSupervisors((supervisorProfileR.data ?? []) as SupervisorProfile[]);
      setSupervisorPerformance((supervisorPerformanceR.data ?? []) as SupervisorPerformance[]);
      if (planR.error) optionalErrors.push("Run supabase/production_manager_setup.sql to enable production line planning.");
      setErrors(optionalErrors);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load the Production Manager workspace.");
    } finally {
      setLoading(false); setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    // Initial data load from Supabase; loadData updates state after the async request resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData();
  }, [loadData]);
  useEffect(() => {
    const channel = supabase.channel("rmgflow-production-manager-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "purchase_orders" }, () => void loadData(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "hourly_output" }, () => void loadData(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "downtime_logs" }, () => void loadData(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "production_line_plans" }, () => void loadData(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "supervisor_line_assignments" }, () => void loadData(true))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [loadData]);

  const todayOutput = hourly.filter((r) => (r.hour_slot || r.created_at || "").slice(0, 10) === today);
  const todayTargetTotal = todayOutput.reduce((sum, r) => sum + number(r.target), 0);
  const todayActualTotal = todayOutput.reduce((sum, r) => sum + number(r.actual), 0);
  const todayAchievement = todayTargetTotal > 0 ? (todayActualTotal / todayTargetTotal) * 100 : 0;
  const earnedMinutes = todayOutput.reduce((sum, r) => sum + number(r.actual) * number(operationMap.get(r.operation_id)?.smv), 0);
  const availableMinutes = todayOutput.reduce((sum, r) => sum + number(r.operators) * number(r.working_minutes), 0);
  const todayEfficiency = availableMinutes > 0 ? (earnedMinutes / availableMinutes) * 100 : 0;
  const activeDowntime = downtime.filter((d) => !d.ended_at);
  const activeOrders = orders.filter((o) => !["delivered", "cancelled", "closed", "ready_for_shipment"].includes(o.status));
  const submittedOrders = orders.filter((o) => o.status === "submitted");
  const confirmedOrders = orders.filter((o) => o.status === "confirmed");
  const inProductionOrders = orders.filter((o) => o.status === "in_production");
  const dueSoon = activeOrders.filter((o) => o.ex_factory_date >= today && o.ex_factory_date <= addDays(today, 7));
  const overdue = activeOrders.filter((o) => o.ex_factory_date < today);
  const inspectionsTotal = inspections.reduce((sum, r) => sum + number(r.garments_inspected), 0);
  const passedTotal = inspections.reduce((sum, r) => sum + number(r.passed_first_time), 0);
  const defectTotal = defects.reduce((sum, d) => sum + number(d.quantity), 0);
  const rft = inspectionsTotal > 0 ? (passedTotal / inspectionsTotal) * 100 : 0;
  const dhu = inspectionsTotal > 0 ? (defectTotal * 100) / inspectionsTotal : 0;

  const filteredOrders = useMemo(() => orders.filter((order) => {
    const term = search.trim().toLowerCase();
    const matchesTerm = !term || [order.po_number, buyerMap.get(order.buyer_id) ?? "", order.status, ...(styleByPo.get(order.id) ?? []).map((s) => s.style_no)].some((value) => value.toLowerCase().includes(term));
    return matchesTerm && (statusFilter === "all" || order.status === statusFilter);
  }), [orders, search, statusFilter, buyerMap, styleByPo]);

  const lineRows = lines.map((line) => {
    const rows = todayOutput.filter((row) => row.line_id === line.id);
    const target = rows.reduce((sum, row) => sum + number(row.target), 0);
    const actual = rows.reduce((sum, row) => sum + number(row.actual), 0);
    const earned = rows.reduce((sum, row) => sum + number(row.actual) * number(operationMap.get(row.operation_id)?.smv), 0);
    const available = rows.reduce((sum, row) => sum + number(row.operators) * number(row.working_minutes), 0);
    const assignedWorkers = workers.filter((worker) => worker.line_id === line.id).length;
    const activeStops = activeDowntime.filter((stop) => stop.line_id === line.id).length;
    const assignedSupervisorNames = assignments
      .filter((assignment) => assignment.line_id === line.id)
      .map((assignment) => supervisorMap.get(assignment.supervisor_id) ?? "Supervisor");
    return { line, target, actual, achievement: target ? actual / target * 100 : 0, efficiency: available ? earned / available * 100 : 0, assignedWorkers, activeStops, supervisorName: assignedSupervisorNames.join(", ") || "Not assigned" };
  });

  const riskRows = activeOrders.map((order) => {
    const linePlans = plans.filter((plan) => plan.po_id === order.id);
    const poOutput = hourly.filter((row) => row.po_id === order.id).reduce((sum, row) => sum + number(row.actual), 0);
    const planned = linePlans.reduce((sum, plan) => sum + number(plan.planned_quantity), 0);
    const progress = number(order.quantity) > 0 ? Math.min(100, (poOutput / number(order.quantity)) * 100) : 0;
    return { order, linePlans, poOutput, planned, progress, overdue: order.ex_factory_date < today, dueSoon: order.ex_factory_date >= today && order.ex_factory_date <= addDays(today, 7) };
  }).filter((row) => row.overdue || row.dueSoon || row.linePlans.some((p) => p.plan_status === "on_hold"));

  const handleConfirmOrder = async (order: Order) => {
    if (order.status !== "submitted") return;
    const yes = window.confirm(`Confirm PO ${order.po_number} for factory production planning?`);
    if (!yes) return;
    setConfirmingId(order.id); setError(""); setMessage("");
    const { error: rpcError } = await supabase.rpc("confirm_purchase_order", { order_id: order.id });
    setConfirmingId(null);
    if (rpcError) {
      setError(`Could not confirm ${order.po_number}: ${rpcError.message}. If the function permits Admin only, ask Admin to confirm it from Logistics → Purchase Orders.`);
    } else {
      setMessage(`${order.po_number} confirmed. It is now available for line planning.`);
      await loadData(true);
    }
  };

  const openPlan = (order?: Order) => {
    const defaultLineId = lines[0]?.id ?? "";
    const existingSupervisor = assignments.find((assignment) => assignment.line_id === defaultLineId)?.supervisor_id ?? "";
    setPlanForm({
      po_id: order?.id ?? "",
      line_id: defaultLineId,
      supervisor_id: existingSupervisor,
      planned_quantity: order ? String(order.quantity) : "",
      planned_start_date: today,
      planned_end_date: order?.ex_factory_date ?? "",
      priority: "normal",
      notes: "",
    });
    setShowPlanForm(true); setError(""); setMessage("");
  };

  const handleSavePlan = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(""); setMessage("");
    const order = orderMap.get(planForm.po_id);
    const quantity = Number(planForm.planned_quantity);
    if (!order || !planForm.line_id) { setError("Select a confirmed purchase order and a production line."); return; }
    if (!planForm.supervisor_id) { setError("Select an approved supervisor for this production line."); return; }
    if (!supervisors.some((supervisor) => supervisor.id === planForm.supervisor_id)) { setError("The selected supervisor is no longer active or approved. Refresh the supervisor list and select another supervisor."); return; }
    if (!["confirmed", "in_production"].includes(order.status)) { setError("Only confirmed or in-production orders can be allocated to a line."); return; }
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > number(order.quantity)) { setError(`Enter a whole-number quantity between 1 and ${number(order.quantity).toLocaleString()}.`); return; }
    if (!planForm.planned_start_date || !planForm.planned_end_date || planForm.planned_end_date < planForm.planned_start_date) { setError("Choose valid planned start and finish dates."); return; }

    setSavingPlan(true);
    try {
      const payload = {
        po_id: planForm.po_id,
        line_id: planForm.line_id,
        planned_quantity: quantity,
        planned_start_date: planForm.planned_start_date,
        planned_end_date: planForm.planned_end_date,
        priority: planForm.priority,
        plan_status: "planned",
        notes: planForm.notes.trim() || null,
        created_by: userId,
        updated_at: new Date().toISOString(),
      };
      const { error: saveError } = await supabase.from("production_line_plans").upsert(payload, { onConflict: "po_id,line_id" });
      if (saveError) {
        setError(`Could not save the line plan: ${saveError.message}. Run the Production Manager setup SQL and confirm your account is approved.`);
        return;
      }

      // The RPC validates the Production Manager, approved supervisor and active
      // line, then adds the selected supervisor without removing other assignments.
      const { error: assignmentError } = await supabase.rpc("rmgflow_assign_supervisor_to_line", {
        p_line_id: planForm.line_id,
        p_supervisor_id: planForm.supervisor_id,
      });

      if (assignmentError) {
        setError(`The production plan was saved, but the supervisor could not be added to the line: ${assignmentError.message}. Check the supervisor_line_assignments permissions and constraints.`);
        await loadData(true);
        return;
      }

      setShowPlanForm(false);
      setMessage(`Production plan saved for ${order.po_number}; ${supervisorMap.get(planForm.supervisor_id) ?? "the selected supervisor"} assigned to ${lineMap.get(planForm.line_id)?.line_code ?? "the production line"}.`);
      await loadData(true);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save the production plan and supervisor assignment.");
    } finally {
      setSavingPlan(false);
    }
  };

  const updatePlanStatus = async (plan: Plan, nextStatus: string) => {
    setError(""); setMessage("");
    const { error: updateError } = await supabase.from("production_line_plans").update({ plan_status: nextStatus, updated_at: new Date().toISOString() }).eq("id", plan.id);
    if (updateError) setError(`Could not update plan: ${updateError.message}`);
    else { setMessage(`Plan status updated to ${statusLabel(nextStatus)}.`); await loadData(true); }
  };

  const renderOverview = () => (
    <>
      <section className="pm-kpi-grid">
        <Metric icon={<ClipboardList size={19} />} label="Orders awaiting confirmation" value={String(submittedOrders.length)} note="Submitted by Merchandising" tone="blue" />
        <Metric icon={<Factory size={19} />} label="Active production orders" value={String(confirmedOrders.length + inProductionOrders.length)} note={`${confirmedOrders.length} confirmed · ${inProductionOrders.length} running`} tone="green" />
        <Metric icon={<Gauge size={19} />} label="Today's line efficiency" value={`${todayEfficiency.toFixed(1)}%`} note={`${todayActualTotal.toLocaleString()} / ${todayTargetTotal.toLocaleString()} pieces`} tone="violet" />
        <Metric icon={<Clock3 size={19} />} label="Open downtime events" value={String(activeDowntime.length)} note="Lines waiting for recovery" tone="amber" />
      </section>
      <section className="pm-kpi-grid pm-kpi-grid--secondary">
        <Metric icon={<Layers3 size={18} />} label="Production lines" value={String(lines.length)} note="Active sewing lines" tone="blue" />
        <Metric icon={<Users size={18} />} label="Active workers" value={String(workers.length)} note="Operational worker records" tone="green" />
        <Metric icon={<CalendarDays size={18} />} label="Orders due in 7 days" value={String(dueSoon.length)} note="Plan capacity and follow up" tone="amber" />
        <Metric icon={<AlertCircle size={18} />} label="Overdue orders" value={String(overdue.length)} note="Need production review" tone="rose" />
      </section>
      {errors.length > 0 && <div className="pm-notice pm-notice--warning"><AlertCircle size={17} /><div><strong>Some workspace data could not be loaded</strong><span>{errors.join(" · ")}</span><small>Run supabase/production_manager_setup.sql and check the Production Manager's approval and RLS permissions.</small></div></div>}
      <div className="pm-two-col">
        <section className="pm-panel">
          <div className="pm-panel-heading"><div><h2>Production order queue</h2><p>New orders awaiting review and orders ready for line allocation.</p></div><button className="pm-link" type="button" onClick={() => setTab("orders")}>View all <ArrowRight size={14} /></button></div>
          {orders.length === 0 ? <Empty title="No purchase orders found" detail="Submitted purchase orders will appear here." /> : <div className="pm-order-list">{orders.filter((o) => ["submitted", "confirmed", "in_production"].includes(o.status)).slice(0, 7).map((order) => <div className="pm-order-row" key={order.id}><div><strong>{order.po_number}</strong><span>{buyerMap.get(order.buyer_id) ?? "Buyer"} · {number(order.quantity).toLocaleString()} pcs · Due {dateLabel(order.ex_factory_date)}</span></div><div className="pm-row-actions"><Status value={order.status} />{order.status === "submitted" ? <button className="pm-small-button" type="button" disabled={confirmingId === order.id} onClick={() => void handleConfirmOrder(order)}>{confirmingId === order.id ? "Confirming…" : "Confirm"}</button> : order.status === "confirmed" ? <button className="pm-small-button" type="button" onClick={() => openPlan(order)}>Plan line</button> : null}</div></div>)}</div>}
        </section>
        <section className="pm-panel">
          <div className="pm-panel-heading"><div><h2>Line readiness</h2><p>Today's output and assigned supervisor for each active line.</p></div><button className="pm-link" type="button" onClick={() => setTab("monitoring")}>Monitor lines <ArrowRight size={14} /></button></div>
          <div className="pm-line-list">{lineRows.map((row) => <div className="pm-line-row" key={row.line.id}><div className="pm-line-icon"><Factory size={17} /></div><div className="pm-line-copy"><strong>{row.line.line_code} · {row.line.name}</strong><span>{row.supervisorName} · {row.assignedWorkers} active workers</span><div className="pm-progress"><i style={{ width: `${Math.max(0, Math.min(100, row.achievement))}%` }} /></div></div><b>{row.achievement.toFixed(0)}%</b></div>)}</div>
        </section>
      </div>
      <section className="pm-panel"><div className="pm-panel-heading"><div><h2>Orders requiring attention</h2><p>Upcoming ex-factory dates, overdue orders and plans on hold.</p></div><button className="pm-link" type="button" onClick={() => setTab("risks")}>Review risks <ArrowRight size={14} /></button></div>
        {riskRows.length ? <div className="pm-table-wrap"><table className="pm-table"><thead><tr><th>Purchase order</th><th>Buyer</th><th>Ex-factory</th><th>Progress</th><th>Risk</th></tr></thead><tbody>{riskRows.slice(0, 8).map((row) => <tr key={row.order.id}><td><strong>{row.order.po_number}</strong></td><td>{buyerMap.get(row.order.buyer_id) ?? "—"}</td><td>{dateLabel(row.order.ex_factory_date)}</td><td>{row.progress.toFixed(0)}%</td><td><Status value={row.overdue ? "overdue" : row.linePlans.some((p) => p.plan_status === "on_hold") ? "on_hold" : "due_soon"} /></td></tr>)}</tbody></table></div> : <Empty title="No immediate order risks" detail="No overdue or due-soon orders are detected in the current records." />}
      </section>
    </>
  );

  const renderOrders = () => (
    <section className="pm-panel">
      <div className="pm-panel-heading"><div><h2>Purchase order planning</h2><p>Review submitted orders, check style and operation setup, and prepare confirmed orders for production.</p></div><button className="pm-refresh" type="button" onClick={() => void loadData(true)} disabled={refreshing}><RefreshCw size={15} className={refreshing ? "pm-spin" : ""} /> Refresh</button></div>
      <div className="pm-toolbar"><div className="pm-search"><Search size={16} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search PO, buyer or style" /></div><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="all">All statuses</option>{["submitted", "confirmed", "in_production", "ready_for_shipment", "delivered", "cancelled"].map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}</select></div>
      <div className="pm-table-wrap"><table className="pm-table"><thead><tr><th>PO / Buyer</th><th>Style & operations</th><th>Quantity</th><th>Ex-factory</th><th>Status</th><th>Action</th></tr></thead><tbody>
        {filteredOrders.map((order) => { const poStyles = styleByPo.get(order.id) ?? []; const opCount = operations.filter((op) => poStyles.some((style) => style.id === op.style_id)).length; return <tr key={order.id}><td><strong>{order.po_number}</strong><small>{buyerMap.get(order.buyer_id) ?? "Buyer unavailable"}</small></td><td>{poStyles.map((style) => <span className="pm-style-chip" key={style.id}>{style.style_no} · SMV {number(style.smv).toFixed(2)}</span>)}<small>{opCount} active operations</small></td><td>{number(order.quantity).toLocaleString()} pcs</td><td>{dateLabel(order.ex_factory_date)}</td><td><Status value={order.status} /></td><td>{order.status === "submitted" ? <button className="pm-small-button" type="button" disabled={confirmingId === order.id} onClick={() => void handleConfirmOrder(order)}>{confirmingId === order.id ? "Confirming…" : "Confirm PO"}</button> : ["confirmed", "in_production"].includes(order.status) ? <button className="pm-small-button" type="button" onClick={() => openPlan(order)}>Allocate line</button> : <span className="pm-muted">—</span>}</td></tr>; })}
        {!filteredOrders.length && <tr><td colSpan={6}><Empty title="No matching orders" detail="Change the status filter or search term." /></td></tr>}
      </tbody></table></div>
    </section>
  );

  const renderPlans = () => (
    <>
      <section className="pm-panel"><div className="pm-panel-heading"><div><h2>Production line allocation</h2><p>Allocate confirmed purchase-order quantities to an active line and plan dates.</p></div><button className="pm-primary" type="button" onClick={() => openPlan()}><Plus size={16} /> New line plan</button></div>
        {showPlanForm && <form className="pm-plan-form" onSubmit={(event) => void handleSavePlan(event)}>
          <div className="pm-form-heading"><strong>Create / update production plan</strong><button type="button" className="pm-icon-close" onClick={() => setShowPlanForm(false)} aria-label="Close"><X size={17} /></button></div>
          <label>CONFIRMED PURCHASE ORDER<select value={planForm.po_id} onChange={(e) => { const selected = orderMap.get(e.target.value); setPlanForm((current) => ({ ...current, po_id: e.target.value, planned_quantity: selected ? String(selected.quantity) : "", planned_end_date: selected?.ex_factory_date ?? current.planned_end_date })); }} required><option value="">Select purchase order</option>{orders.filter((order) => ["confirmed", "in_production"].includes(order.status)).map((order) => <option key={order.id} value={order.id}>{order.po_number} · {buyerMap.get(order.buyer_id) ?? "Buyer"} · {number(order.quantity).toLocaleString()} pcs</option>)}</select></label>
          <div className="pm-form-grid">
            <label>PRODUCTION LINE<select value={planForm.line_id} onChange={(e) => {
              const nextLineId = e.target.value;
              const assigned = assignments.find((assignment) => assignment.line_id === nextLineId);
              setPlanForm((current) => ({ ...current, line_id: nextLineId, supervisor_id: assigned?.supervisor_id ?? "" }));
            }} required><option value="">Select line</option>{lines.map((line) => <option key={line.id} value={line.id}>{line.line_code} · {line.name}</option>)}</select></label>
            <label>ASSIGN SUPERVISOR
              <select value={planForm.supervisor_id} onChange={(e) => setPlanForm((current) => ({ ...current, supervisor_id: e.target.value }))} required disabled={!rankedSupervisors.length}>
                <option value="">{rankedSupervisors.length ? "Select an approved supervisor" : "No approved supervisors found"}</option>
                {rankedSupervisors.map((supervisor) => {
                  const performance = supervisorPerformanceMap.get(supervisor.id);
                  const name = supervisor.full_name || supervisor.email || supervisor.id;
                  const rate = performance?.on_time_rate;
                  const band = performance?.performance_band_demo_only;
                  const performanceLabel = rate == null
                    ? "No analytics data"
                    : `${(Number(rate) * 100).toFixed(1)}% historical on-time${band ? ` · ${band}` : ""}`;
                  return <option key={supervisor.id} value={supervisor.id}>{name} · {performanceLabel}</option>;
                })}
              </select>
              <small className="pm-field-hint">Supervisors are ranked using observed task completion data when available.</small>
            </label>
            <label>PLANNED QUANTITY<input type="number" min="1" step="1" value={planForm.planned_quantity} onChange={(e) => setPlanForm((current) => ({ ...current, planned_quantity: e.target.value }))} required /></label>
            <label>START DATE<input type="date" value={planForm.planned_start_date} onChange={(e) => setPlanForm((current) => ({ ...current, planned_start_date: e.target.value }))} required /></label>
            <label>PLANNED FINISH DATE<input type="date" value={planForm.planned_end_date} onChange={(e) => setPlanForm((current) => ({ ...current, planned_end_date: e.target.value }))} required /></label>
            <label>PRIORITY<select value={planForm.priority} onChange={(e) => setPlanForm((current) => ({ ...current, priority: e.target.value }))}><option value="low">Low</option><option value="normal">Normal</option><option value="high">High</option><option value="urgent">Urgent</option></select></label>
            <label className="pm-field-wide">NOTES<input value={planForm.notes} onChange={(e) => setPlanForm((current) => ({ ...current, notes: e.target.value }))} placeholder="Optional production instructions" /></label>
          </div>
          <div className="pm-supervisor-select-actions">
            <span>Need to compare performance first?</span>
            <button className="pm-link" type="button" onClick={() => setTab("supervisor-analytics")}>Open Supervisor Analytics <ArrowRight size={14} /></button>
          </div>
          <div className="pm-form-actions"><button type="button" className="pm-secondary" onClick={() => setShowPlanForm(false)}>Cancel</button><button className="pm-primary" type="submit" disabled={savingPlan}>{savingPlan ? "Saving plan…" : "Save production plan"}</button></div>
        </form>}
        <div className="pm-table-wrap"><table className="pm-table"><thead><tr><th>Purchase order</th><th>Line</th><th>Supervisor</th><th>Planned quantity</th><th>Schedule</th><th>Priority</th><th>Plan status</th><th>Update</th></tr></thead><tbody>
          {plans.map((plan) => <tr key={plan.id}><td><strong>{orderMap.get(plan.po_id)?.po_number ?? "Unknown PO"}</strong><small>{buyerMap.get(orderMap.get(plan.po_id)?.buyer_id ?? "") ?? "—"}</small></td><td>{lineMap.get(plan.line_id)?.line_code ?? "—"}</td><td>{assignments.filter((a) => a.line_id === plan.line_id).map((a) => supervisorMap.get(a.supervisor_id) ?? "Supervisor").join(", ") || "Not assigned"}</td><td>{number(plan.planned_quantity).toLocaleString()}</td><td>{dateLabel(plan.planned_start_date)} – {dateLabel(plan.planned_end_date)}</td><td><Status value={plan.priority} /></td><td><Status value={plan.plan_status} /></td><td><select className="pm-inline-select" value={plan.plan_status} onChange={(e) => void updatePlanStatus(plan, e.target.value)}><option value="planned">Planned</option><option value="in_progress">In progress</option><option value="on_hold">On hold</option><option value="completed">Completed</option></select></td></tr>)}
          {!plans.length && <tr><td colSpan={8}><Empty title="No production plans yet" detail="Confirm an order, then allocate it to a production line." /></td></tr>}
        </tbody></table></div>
      </section>
      <section className="pm-panel"><div className="pm-panel-heading"><div><h2>Available line capacity</h2><p>Current worker count, today's target and assigned supervisor.</p></div></div><div className="pm-table-wrap"><table className="pm-table"><thead><tr><th>Line</th><th>Supervisor</th><th>Active workers</th><th>Today's target</th><th>Today's output</th><th>Achievement</th></tr></thead><tbody>{lineRows.map((row) => <tr key={row.line.id}><td><strong>{row.line.line_code}</strong><small>{row.line.name}</small></td><td>{row.supervisorName}</td><td>{row.assignedWorkers}</td><td>{row.target.toLocaleString()}</td><td>{row.actual.toLocaleString()}</td><td><span className={row.achievement >= 100 ? "pm-good" : row.achievement > 0 ? "pm-watch" : "pm-muted"}>{row.achievement.toFixed(1)}%</span></td></tr>)}</tbody></table></div></section>
    </>
  );

  const renderMonitoring = () => (
    <>
      <section className="pm-panel"><div className="pm-panel-heading"><div><h2>Line performance</h2><p>Today's hourly output, SMV efficiency, workforce and line stoppages.</p></div></div><div className="pm-table-wrap"><table className="pm-table"><thead><tr><th>Production line</th><th>Supervisor</th><th>Workers</th><th>Target</th><th>Actual</th><th>Achievement</th><th>SMV efficiency</th><th>Active downtime</th></tr></thead><tbody>{lineRows.map((row) => <tr key={row.line.id}><td><strong>{row.line.line_code}</strong><small>{row.line.name}</small></td><td>{row.supervisorName}</td><td>{row.assignedWorkers}</td><td>{row.target.toLocaleString()}</td><td>{row.actual.toLocaleString()}</td><td>{row.achievement.toFixed(1)}%</td><td>{row.efficiency.toFixed(1)}%</td><td>{row.activeStops ? <Status value="on_hold" /> : <Status value="active" /> } {row.activeStops}</td></tr>)}</tbody></table></div></section>
      <section className="pm-kpi-grid pm-kpi-grid--secondary"><Metric icon={<Package size={18} />} label="Pieces produced today" value={todayActualTotal.toLocaleString()} note={`Target ${todayTargetTotal.toLocaleString()}`} tone="blue"/><Metric icon={<Target size={18} />} label="Target achievement" value={`${todayAchievement.toFixed(1)}%`} note="Actual ÷ target pieces" tone="green"/><Metric icon={<Gauge size={18} />} label="SMV efficiency" value={`${todayEfficiency.toFixed(1)}%`} note="Earned minutes ÷ available minutes" tone="violet"/><Metric icon={<ShieldCheck size={18} />} label="Quality RFT" value={`${rft.toFixed(1)}%`} note={`${inspectionsTotal.toLocaleString()} inspected pieces`} tone="amber"/></section>
      <section className="pm-panel"><div className="pm-panel-heading"><div><h2>Recent output records</h2><p>Most recent records captured by Supervisors.</p></div></div><div className="pm-table-wrap"><table className="pm-table"><thead><tr><th>Time slot</th><th>Line</th><th>Purchase order</th><th>Operation</th><th>Target</th><th>Actual</th><th>Operators</th></tr></thead><tbody>{hourly.slice(0, 20).map((row) => <tr key={row.id}><td>{dateTimeLabel(row.hour_slot || row.created_at)}</td><td>{lineMap.get(row.line_id)?.line_code ?? "—"}</td><td>{orderMap.get(row.po_id)?.po_number ?? "—"}</td><td>{operationMap.get(row.operation_id)?.name ?? "—"}</td><td>{number(row.target)}</td><td>{number(row.actual)}</td><td>{number(row.operators)}</td></tr>)}{!hourly.length && <tr><td colSpan={7}><Empty title="No hourly output yet" detail="Supervisor output records will appear here when production starts." /></td></tr>}</tbody></table></div></section>
    </>
  );

  const renderRisks = () => (
    <>
      <section className="pm-panel"><div className="pm-panel-heading"><div><h2>Active downtime</h2><p>Line stoppages that have not yet been closed by the Supervisor.</p></div><span className="pm-count-pill">{activeDowntime.length} active</span></div><div className="pm-table-wrap"><table className="pm-table"><thead><tr><th>Line</th><th>Purchase order</th><th>Reason</th><th>Description</th><th>Started</th><th>Duration</th></tr></thead><tbody>{activeDowntime.map((row) => <tr key={row.id}><td><strong>{lineMap.get(row.line_id)?.line_code ?? "—"}</strong></td><td>{row.po_id ? orderMap.get(row.po_id)?.po_number ?? "—" : "Not linked"}</td><td>{statusLabel(row.reason)}</td><td>{row.description || "—"}</td><td>{dateTimeLabel(row.started_at)}</td><td>{Math.max(0, Math.round((Date.now() - new Date(row.started_at).getTime()) / 60000))} min</td></tr>)}{!activeDowntime.length && <tr><td colSpan={6}><Empty title="No active downtime" detail="All recorded stoppages have been ended." icon={<CheckCircle2 size={20}/>} /></td></tr>}</tbody></table></div></section>
      <section className="pm-panel"><div className="pm-panel-heading"><div><h2>Order delivery risks</h2><p>Orders overdue, due within seven days or allocated to a plan on hold.</p></div></div><div className="pm-table-wrap"><table className="pm-table"><thead><tr><th>PO</th><th>Buyer</th><th>Due date</th><th>Produced</th><th>Planned</th><th>Progress</th><th>Risk</th></tr></thead><tbody>{riskRows.map((row) => <tr key={row.order.id}><td><strong>{row.order.po_number}</strong></td><td>{buyerMap.get(row.order.buyer_id) ?? "—"}</td><td>{dateLabel(row.order.ex_factory_date)}</td><td>{row.poOutput.toLocaleString()}</td><td>{row.planned.toLocaleString()}</td><td>{row.progress.toFixed(1)}%</td><td><Status value={row.overdue ? "overdue" : row.linePlans.some((p) => p.plan_status === "on_hold") ? "on_hold" : "due_soon"} /></td></tr>)}{!riskRows.length && <tr><td colSpan={7}><Empty title="No delivery risks detected" detail="No due-soon, overdue or on-hold orders are in the current records." /></td></tr>}</tbody></table></div></section>
      <section className="pm-panel"><div className="pm-panel-heading"><div><h2>Quality summary</h2><p>Production Manager visibility into first-time quality and defect levels.</p></div></div><div className="pm-quality-grid"><div><span>Inspected units</span><strong>{inspectionsTotal.toLocaleString()}</strong></div><div><span>Passed first time</span><strong>{passedTotal.toLocaleString()}</strong></div><div><span>Defects logged</span><strong>{defectTotal.toLocaleString()}</strong></div><div><span>DHU</span><strong>{dhu.toFixed(2)}</strong></div></div></section>
    </>
  );

  const renderSupervisorAnalytics = () => (
    <div className="pm-supervisor-analytics">
      <div className="pm-analytics-guidance">
        <ShieldCheck size={17} />
        <span>Use observed delivery, worker-quality and ML test metrics as decision support. Review current availability and line capacity before confirming an assignment; the demo analytics are based on synthetic historical data.</span>
      </div>
      <SupervisorAnalytics />
    </div>
  );

  const activeLabel = TABS.find((item) => item.id === tab)?.label ?? "Overview";
  const displayName = userName?.trim() || userEmail.split("@")[0] || "Production Manager";
  return (
    <div className="pm-shell">
      <header className="pm-topbar">
        <div className="pm-brand"><div className="pm-brand-icon"><Factory size={19} /></div><div><strong>RMGFLOW</strong><span>PRODUCTION MANAGEMENT</span></div></div>
        <nav className="pm-nav" aria-label="Production Manager navigation">{TABS.map(({id,label,icon:Icon}) => <button type="button" key={id} className={tab === id ? "is-active" : ""} onClick={() => {setTab(id);setSearch("");setError("");setMessage("");}}><Icon size={15}/>{label}</button>)}</nav>
        <AccountMenu userId={userId} userEmail={userEmail} userName={displayName} userRole="production_manager" onLogout={onLogout} className="pm-account" emailClassName="pm-account-email" buttonClassName="pm-avatar" />
      </header>
      <main className="pm-main">
        <div className="pm-breadcrumb"><span>RMGFlow</span><b>/</b><span>Production Manager</span><b>/</b><strong>{activeLabel}</strong><span className="pm-live"><i/> LIVE WORKSPACE</span></div>
        <div className="pm-heading"><div><span className="pm-eyebrow">FACTORY PLANNING & CONTROL</span><h1>{tab === "overview" ? "Production Manager overview" : activeLabel}</h1><p>Plan confirmed orders, allocate sewing-line capacity and monitor factory execution.</p></div><button className="pm-refresh" type="button" onClick={() => void loadData(true)} disabled={refreshing}><RefreshCw size={15} className={refreshing ? "pm-spin" : ""}/>{refreshing ? "Refreshing…" : "Refresh data"}</button></div>
        {error && <div className="pm-notice pm-notice--error"><AlertCircle size={17}/><span>{error}</span><button type="button" onClick={() => setError("")}><X size={14}/></button></div>}
        {message && <div className="pm-notice pm-notice--success"><CheckCircle2 size={17}/><span>{message}</span><button type="button" onClick={() => setMessage("")}><X size={14}/></button></div>}
        {loading ? <div className="pm-loading"><RefreshCw size={18} className="pm-spin"/> Loading production data…</div> : (
          <>{tab === "overview" && renderOverview()}{tab === "orders" && renderOrders()}{tab === "line-planning" && renderPlans()}{tab === "supervisor-analytics" && renderSupervisorAnalytics()}{tab === "monitoring" && renderMonitoring()}{tab === "risks" && renderRisks()}</>
        )}
        <footer className="pm-footer"><span>RMGFLOW · PRODUCTION PLANNING & CONTROL</span><span>Signed in as {displayName}</span></footer>
      </main>
    </div>
  );
}
