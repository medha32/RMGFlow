import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Factory,
  Gauge,
  Menu,
  Package,
  Plus,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import AccountMenu from "../components/AccountMenu";
import "./SupervisorDashboard.css";

type SupervisorDashboardProps = {
  userEmail: string;
  userName?: string;
  userId: string;
  onLogout: () => void;
};

type PageKey = "overview" | "production" | "qr-tracking" | "workforce" | "downtime" | "quality";
type Line = { id: string; line_code: string; name: string };
type PurchaseOrder = { id: string; po_number: string; quantity: number; status: string; ex_factory_date: string; buyer_id: string };
type StyleRow = { id: string; po_id: string; style_no: string; smv: number; quantity: number };
type Operation = { id: string; style_id: string | null; name: string; operation_code: string | null; machine_type: string | null; smv: number; sequence: number; is_active: boolean };
type Worker = { id: string; line_id: string; employee_code: string; full_name: string; machine_type: string | null; current_operation_id: string | null; is_active: boolean };
type Availability = { worker_id: string; work_date: string; status: "present" | "absent" | "unavailable"; reason: string | null };
type SkillRating = { id: string; worker_id: string; operation_id: string; skill_level: number; efficiency_pct: number | null };
type Bundle = { id: string; line_id: string; po_id: string; style_id: string; bundle_no: string; qr_code: string; quantity: number; current_operation_id: string | null; assigned_worker_id: string | null; status: string };
type HourlyOutput = { id: string; line_id: string; po_id: string; operation_id: string; hour_slot: string; target: number; actual: number; operators: number; working_minutes: number; created_at: string };
type DowntimeLog = { id: string; line_id: string; po_id: string | null; operation_id: string | null; reason: string; description: string | null; started_at: string; ended_at: string | null };
type Inspection = { id: string; line_id: string; po_id: string; checkpoint: string; garments_inspected: number; passed_first_time: number; inspected_at: string };
type Defect = { id: string; inspection_id: string; defect_type: string; quantity: number; logged_at: string };
type ProductionLinePlan = { po_id: string; line_id: string; plan_status: string; planned_quantity: number; planned_start_date: string; planned_end_date: string };

type HourlyForm = {
  line_id: string;
  po_id: string;
  operation_id: string;
  hour_slot: string;
  target: string;
  actual: string;
  operators: string;
  working_minutes: string;
};

type BundleForm = {
  line_id: string;
  po_id: string;
  style_id: string;
  bundle_no: string;
  quantity: string;
  operation_id: string;
};

const PAGE_META: Record<PageKey, { title: string; subtitle: string }> = {
  overview: { title: "Line overview", subtitle: "Monitor your assigned sewing line, production progress and workforce status." },
  production: { title: "Hourly production", subtitle: "Record actual output against the line target and monitor SMV-based efficiency." },
  "qr-tracking": { title: "Bundle QR tracking", subtitle: "Find a bundle, record operation scans and follow its movement through the line." },
  workforce: { title: "Workforce & skills", subtitle: "Record worker availability and identify suitable replacement candidates." },
  downtime: { title: "Downtime log", subtitle: "Record line stoppages, reasons and recovery time." },
  quality: { title: "Quality overview", subtitle: "Review inspection results, DHU and right-first-time performance." },
};

const EMPTY_HOURLY: HourlyForm = {
  line_id: "", po_id: "", operation_id: "", hour_slot: "", target: "", actual: "", operators: "", working_minutes: "60",
};
const EMPTY_BUNDLE: BundleForm = { line_id: "", po_id: "", style_id: "", bundle_no: "", quantity: "", operation_id: "" };

function dhakaDate() {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

function localDateTimeInput() {
  const date = new Date();
  date.setMinutes(0, 0, 0);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value.length === 10 ? `${value}T00:00:00` : value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(date);
}

function formatTime(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Dhaka" }).format(date);
}

function humanStatus(value: string | null | undefined) {
  return (value || "pending").replaceAll("_", " ").replaceAll("-", " ");
}

function statusTone(value: string | null | undefined) {
  const status = (value || "").toLowerCase();
  if (["completed", "present", "confirmed", "ready", "delivered", "in production"].includes(status)) return "success";
  if (["absent", "unavailable", "on hold", "blocked"].includes(status)) return "danger";
  if (["in_progress", "in progress", "submitted", "pending", "not marked"].includes(status)) return "warning";
  return "neutral";
}

function StatusPill({ value }: { value: string | null | undefined }) {
  return <span className={`sv-status sv-status--${statusTone(value)}`}>{humanStatus(value)}</span>;
}

function EmptyState({ icon, title, detail }: { icon: ReactNode; title: string; detail: string }) {
  return (
    <div className="sv-empty">
      <div className="sv-empty-icon">{icon}</div>
      <strong>{title}</strong>
      <span>{detail}</span>
    </div>
  );
}

function SupervisorDashboard({ userEmail, userName, userId, onLogout }: SupervisorDashboardProps) {
  const [activePage, setActivePage] = useState<PageKey>("overview");
  const [openMenu, setOpenMenu] = useState<"control" | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [selectedLineId, setSelectedLineId] = useState("");
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [styles, setStyles] = useState<StyleRow[]>([]);
  const [operations, setOperations] = useState<Operation[]>([]);
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [availability, setAvailability] = useState<Availability[]>([]);
  const [skills, setSkills] = useState<SkillRating[]>([]);
  const [bundles, setBundles] = useState<Bundle[]>([]);
  const [hourlyRows, setHourlyRows] = useState<HourlyOutput[]>([]);
  const [downtimeRows, setDowntimeRows] = useState<DowntimeLog[]>([]);
  const [inspections, setInspections] = useState<Inspection[]>([]);
  const [defects, setDefects] = useState<Defect[]>([]);
  const [linePlans, setLinePlans] = useState<ProductionLinePlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [dbErrors, setDbErrors] = useState<string[]>([]);
  const [pageError, setPageError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [openHourlyModal, setOpenHourlyModal] = useState(false);
  const [openBundleModal, setOpenBundleModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hourlyForm, setHourlyForm] = useState<HourlyForm>({ ...EMPTY_HOURLY, hour_slot: localDateTimeInput() });
  const [bundleForm, setBundleForm] = useState<BundleForm>(EMPTY_BUNDLE);
  const [scanCode, setScanCode] = useState("");
  const [selectedBundleId, setSelectedBundleId] = useState("");
  const [scanWorkerId, setScanWorkerId] = useState("");
  const [candidateOperationId, setCandidateOperationId] = useState("");
  const [startingOrderId, setStartingOrderId] = useState<string | null>(null);

  const today = dhakaDate();
  const selectedLine = lines.find((line) => line.id === selectedLineId) ?? lines[0] ?? null;
  const selectedBundle = bundles.find((bundle) => bundle.id === selectedBundleId) ?? null;
  const selectedOperation = operations.find((operation) => operation.id === candidateOperationId) ?? null;
  // If Production Manager has created line plans, show each Supervisor only the
  // orders allocated to their selected line. Keep legacy behavior until first plan exists.
  const scopedOrders = linePlans.length
    ? orders.filter((order) => linePlans.some((plan) => plan.po_id === order.id && plan.line_id === selectedLine?.id && plan.plan_status !== "completed"))
    : orders;

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setDbErrors([]);

    try {
      const assignmentResult = await supabase
        .from("supervisor_line_assignments")
        .select("line_id")
        .eq("supervisor_id", userId);
      if (assignmentResult.error) throw new Error(`Line assignments: ${assignmentResult.error.message}`);
      const lineIds = (assignmentResult.data ?? []).map((row: { line_id: string }) => row.line_id);

      if (!lineIds.length) {
        setLines([]);
        setSelectedLineId("");
        setOrders([]); setStyles([]); setOperations([]); setWorkers([]); setAvailability([]);
        setSkills([]); setBundles([]); setHourlyRows([]); setDowntimeRows([]); setInspections([]); setDefects([]); setLinePlans([]);
        setLoading(false); setRefreshing(false);
        return;
      }

      const [lineResult, orderResult, styleResult, operationResult, workerResult, availabilityResult,
        skillResult, bundleResult, hourlyResult, downtimeResult, inspectionResult, defectResult, planResult] = await Promise.all([
        supabase.from("lines").select("id, line_code, name").in("id", lineIds).eq("is_active", true).order("line_code"),
        supabase.from("purchase_orders").select("id, po_number, quantity, status, ex_factory_date, buyer_id")
          .in("status", ["confirmed", "in_production", "ready_for_shipment"]).order("ex_factory_date"),
        supabase.from("styles").select("id, po_id, style_no, smv, quantity").order("style_no"),
        supabase.from("operations").select("id, style_id, name, operation_code, machine_type, smv, sequence, is_active")
          .eq("is_active", true).order("sequence"),
        supabase.from("workers").select("id, line_id, employee_code, full_name, machine_type, current_operation_id, is_active")
          .in("line_id", lineIds).eq("is_active", true).order("full_name"),
        supabase.from("worker_availability").select("worker_id, work_date, status, reason").eq("work_date", today),
        supabase.from("skill_ratings").select("id, worker_id, operation_id, skill_level, efficiency_pct"),
        supabase.from("bundles").select("id, line_id, po_id, style_id, bundle_no, qr_code, quantity, current_operation_id, assigned_worker_id, status")
          .in("line_id", lineIds).order("created_at", { ascending: false }).limit(150),
        supabase.from("hourly_output").select("id, line_id, po_id, operation_id, hour_slot, target, actual, operators, working_minutes, created_at")
          .in("line_id", lineIds).gte("hour_slot", `${today}T00:00:00+06:00`).order("hour_slot", { ascending: false }).limit(150),
        supabase.from("downtime_logs").select("id, line_id, po_id, operation_id, reason, description, started_at, ended_at")
          .in("line_id", lineIds).order("started_at", { ascending: false }).limit(100),
        supabase.from("qc_inspections").select("id, line_id, po_id, checkpoint, garments_inspected, passed_first_time, inspected_at")
          .in("line_id", lineIds).order("inspected_at", { ascending: false }).limit(150),
        supabase.from("defects").select("id, inspection_id, defect_type, quantity, logged_at")
          .order("logged_at", { ascending: false }).limit(300),
        supabase.from("production_line_plans").select("po_id, line_id, plan_status, planned_quantity, planned_start_date, planned_end_date")
          .in("line_id", lineIds).order("planned_start_date", { ascending: true }),
      ]);

      const errors = [lineResult, orderResult, styleResult, operationResult, workerResult, availabilityResult,
        skillResult, bundleResult, hourlyResult, downtimeResult, inspectionResult, defectResult, planResult]
        .filter((result) => result.error)
        .map((result) => result.error!.message);
      setDbErrors(errors);
      setLines((lineResult.data ?? []) as Line[]);
      setOrders((orderResult.data ?? []) as PurchaseOrder[]);
      setStyles((styleResult.data ?? []) as StyleRow[]);
      setOperations((operationResult.data ?? []) as Operation[]);
      setWorkers((workerResult.data ?? []) as Worker[]);
      setAvailability((availabilityResult.data ?? []) as Availability[]);
      setSkills((skillResult.data ?? []) as SkillRating[]);
      setBundles((bundleResult.data ?? []) as Bundle[]);
      setHourlyRows((hourlyResult.data ?? []) as HourlyOutput[]);
      setDowntimeRows((downtimeResult.data ?? []) as DowntimeLog[]);
      setInspections((inspectionResult.data ?? []) as Inspection[]);
      setDefects((defectResult.data ?? []) as Defect[]);
      setLinePlans((planResult.data ?? []) as ProductionLinePlan[]);

      const validLineIds = (lineResult.data ?? []).map((line: Line) => line.id);
      if (!validLineIds.includes(selectedLineId)) setSelectedLineId(validLineIds[0] ?? "");
      if (!hourlyForm.line_id && validLineIds[0]) setHourlyForm((current) => ({ ...current, line_id: validLineIds[0] }));
      if (!bundleForm.line_id && validLineIds[0]) setBundleForm((current) => ({ ...current, line_id: validLineIds[0] }));
    } catch (error) {
      setDbErrors([error instanceof Error ? error.message : "Unable to load supervisor data."]);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [userId, today, selectedLineId, hourlyForm.line_id, bundleForm.line_id]);

  useEffect(() => {
    // Initial Supabase load; the state updates occur after the asynchronous request returns.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadData();
  }, [loadData]);

  useEffect(() => {
    const channel = supabase
      .channel(`supervisor-live-${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "hourly_output" }, () => { void loadData(true); })
      .on("postgres_changes", { event: "*", schema: "public", table: "bundles" }, () => { void loadData(true); })
      .on("postgres_changes", { event: "*", schema: "public", table: "downtime_logs" }, () => { void loadData(true); })
      .on("postgres_changes", { event: "*", schema: "public", table: "production_line_plans" }, () => { void loadData(true); })
      .on("postgres_changes", { event: "*", schema: "public", table: "worker_availability" }, () => { void loadData(true); })
      .on("postgres_changes", { event: "*", schema: "public", table: "qc_inspections" }, () => { void loadData(true); })
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [loadData, userId]);

  const currentLineWorkers = useMemo(
    () => workers.filter((worker) => worker.line_id === (selectedLine?.id ?? selectedLineId)),
    [workers, selectedLine, selectedLineId]
  );
  const currentLineHourly = useMemo(
    () => hourlyRows.filter((row) => row.line_id === (selectedLine?.id ?? selectedLineId)),
    [hourlyRows, selectedLine, selectedLineId]
  );
  const currentLineDowntime = useMemo(
    () => downtimeRows.filter((row) => row.line_id === (selectedLine?.id ?? selectedLineId)),
    [downtimeRows, selectedLine, selectedLineId]
  );
  const currentLineBundles = useMemo(
    () => bundles.filter((bundle) => bundle.line_id === (selectedLine?.id ?? selectedLineId)),
    [bundles, selectedLine, selectedLineId]
  );
  const currentLineInspections = useMemo(
    () => inspections.filter((inspection) => inspection.line_id === (selectedLine?.id ?? selectedLineId)),
    [inspections, selectedLine, selectedLineId]
  );
  const currentAvailability = useMemo(() => new Map(availability.map((item) => [item.worker_id, item])), [availability]);
  const operationMap = useMemo(() => new Map(operations.map((operation) => [operation.id, operation])), [operations]);
  const orderMap = useMemo(() => new Map(orders.map((order) => [order.id, order])), [orders]);
  const styleMap = useMemo(() => new Map(styles.map((style) => [style.id, style])), [styles]);
  const workerMap = useMemo(() => new Map(workers.map((worker) => [worker.id, worker])), [workers]);

  const todayOutput = currentLineHourly.reduce((sum, row) => sum + Number(row.actual || 0), 0);
  const todayTarget = currentLineHourly.reduce((sum, row) => sum + Number(row.target || 0), 0);
  const earnedMinutes = currentLineHourly.reduce((sum, row) => sum + Number(row.actual || 0) * Number(operationMap.get(row.operation_id)?.smv || 0), 0);
  const availableMinutes = currentLineHourly.reduce((sum, row) => sum + Number(row.operators || 0) * Number(row.working_minutes || 0), 0);
  const efficiency = availableMinutes > 0 ? (earnedMinutes / availableMinutes) * 100 : 0;
  const activeDowntimeCount = currentLineDowntime.filter((row) => !row.ended_at).length;
  const inspectedCount = currentLineInspections.reduce((sum, row) => sum + Number(row.garments_inspected || 0), 0);
  const firstPassCount = currentLineInspections.reduce((sum, row) => sum + Number(row.passed_first_time || 0), 0);
  const inspectionIds = new Set(currentLineInspections.map((row) => row.id));
  const defectCount = defects.filter((defect) => inspectionIds.has(defect.inspection_id)).reduce((sum, defect) => sum + Number(defect.quantity || 0), 0);
  const dhu = inspectedCount > 0 ? (defectCount / inspectedCount) * 100 : 0;
  const rft = inspectedCount > 0 ? (firstPassCount / inspectedCount) * 100 : 0;

  const navigate = (page: PageKey) => {
    setActivePage(page);
    setOpenMenu(null);
    setMobileMenuOpen(false);
    setPageError("");
    setSuccessMessage("");
  };

  const handleStartProduction = async (order: PurchaseOrder) => {
    setStartingOrderId(order.id);
    setPageError("");
    setSuccessMessage("");
    const { error } = await supabase.rpc("start_purchase_order_production", { order_id: order.id });
    setStartingOrderId(null);
    if (error) setPageError(error.message);
    else {
      setSuccessMessage(`${order.po_number} moved to In Production.`);
      await loadData(true);
    }
  };

  const handleHourlySubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true); setPageError(""); setSuccessMessage("");
    const payload = {
      line_id: hourlyForm.line_id,
      po_id: hourlyForm.po_id,
      operation_id: hourlyForm.operation_id,
      hour_slot: new Date(hourlyForm.hour_slot).toISOString(),
      target: Number(hourlyForm.target),
      actual: Number(hourlyForm.actual),
      operators: Number(hourlyForm.operators),
      working_minutes: Number(hourlyForm.working_minutes),
      created_by: userId,
    };
    const { error } = await supabase.from("hourly_output").insert(payload);
    setSaving(false);
    if (error) setPageError(error.message);
    else {
      setSuccessMessage("Hourly production record saved.");
      setOpenHourlyModal(false);
      setHourlyForm({ ...EMPTY_HOURLY, line_id: selectedLine?.id ?? "", hour_slot: localDateTimeInput() });
      await loadData(true);
    }
  };

  const handleDowntimeSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setSaving(true); setPageError(""); setSuccessMessage("");
    const { error } = await supabase.from("downtime_logs").insert({
      line_id: String(data.get("line_id") || selectedLine?.id || ""),
      po_id: String(data.get("po_id") || "") || null,
      operation_id: String(data.get("operation_id") || "") || null,
      reason: String(data.get("reason") || "other"),
      description: String(data.get("description") || "").trim() || null,
      started_at: new Date(String(data.get("started_at"))).toISOString(),
      created_by: userId,
    });
    setSaving(false);
    if (error) setPageError(error.message);
    else { setSuccessMessage("Downtime event recorded."); form.reset(); await loadData(true); }
  };

  const handleEndDowntime = async (id: string) => {
    setSaving(true); setPageError("");
    const { error } = await supabase.from("downtime_logs").update({ ended_at: new Date().toISOString() }).eq("id", id);
    setSaving(false);
    if (error) setPageError(error.message);
    else { setSuccessMessage("Downtime marked as ended."); await loadData(true); }
  };

  const handleAvailability = async (workerId: string, status: Availability["status"]) => {
    setPageError(""); setSuccessMessage("");
    const { error } = await supabase.from("worker_availability").upsert({
      worker_id: workerId, work_date: today, status, updated_by: userId,
    }, { onConflict: "worker_id,work_date" });
    if (error) setPageError(error.message);
    else { setSuccessMessage("Worker availability updated."); await loadData(true); }
  };

  const candidates = useMemo(() => {
    if (!candidateOperationId) return [];
    return currentLineWorkers
      .filter((worker) => {
        const attendance = currentAvailability.get(worker.id);
        const isPresent = attendance?.status === "present";
        const notOnAnotherOperation = !worker.current_operation_id || worker.current_operation_id === candidateOperationId;
        const skill = skills.find((item) => item.worker_id === worker.id && item.operation_id === candidateOperationId);
        return isPresent && notOnAnotherOperation && Boolean(skill && skill.skill_level >= 2);
      })
      .map((worker) => ({ worker, skill: skills.find((item) => item.worker_id === worker.id && item.operation_id === candidateOperationId)! }))
      .sort((a, b) => b.skill.skill_level - a.skill.skill_level || Number(b.skill.efficiency_pct || 0) - Number(a.skill.efficiency_pct || 0));
  }, [candidateOperationId, currentLineWorkers, currentAvailability, skills]);

  const handleAssignWorker = async (worker: Worker) => {
    if (!candidateOperationId) return;
    setSaving(true); setPageError(""); setSuccessMessage("");
    const { error } = await supabase.from("workers").update({ current_operation_id: candidateOperationId }).eq("id", worker.id);
    setSaving(false);
    if (error) setPageError(error.message);
    else { setSuccessMessage(`${worker.full_name} assigned to ${operationMap.get(candidateOperationId)?.name ?? "the selected operation"}.`); await loadData(true); }
  };

  const handleBundleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setSaving(true); setPageError(""); setSuccessMessage("");
    const po = orderMap.get(bundleForm.po_id);
    const safePo = po?.po_number.replace(/[^a-zA-Z0-9]/g, "") || "PO";
    const qrCode = `RMG-${safePo}-${bundleForm.bundle_no.trim().replace(/\s+/g, "-")}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    const { error } = await supabase.from("bundles").insert({
      line_id: bundleForm.line_id,
      po_id: bundleForm.po_id,
      style_id: bundleForm.style_id,
      bundle_no: bundleForm.bundle_no.trim(),
      qr_code: qrCode,
      quantity: Number(bundleForm.quantity),
      current_operation_id: bundleForm.operation_id,
      status: "ready",
      created_by: userId,
    });
    setSaving(false);
    if (error) setPageError(error.message);
    else {
      setSuccessMessage(`Bundle registered. QR identifier: ${qrCode}`);
      setOpenBundleModal(false); setBundleForm({ ...EMPTY_BUNDLE, line_id: selectedLine?.id ?? "" });
      await loadData(true);
    }
  };

  const handleFindBundle = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const found = bundles.find((bundle) => bundle.qr_code.toLowerCase() === scanCode.trim().toLowerCase() || bundle.bundle_no.toLowerCase() === scanCode.trim().toLowerCase());
    if (!found) { setPageError("No bundle was found for that QR code or bundle number."); setSelectedBundleId(""); return; }
    setSelectedBundleId(found.id);
    setScanWorkerId(currentLineWorkers[0]?.id ?? "");
    setPageError("");
    setSuccessMessage(`Bundle ${found.bundle_no} found.`);
  };

  const handleBundleScan = async (scanType: "started" | "completed") => {
    if (!selectedBundle) return;
    const operationId = selectedBundle.current_operation_id;
    if (!operationId) { setPageError("This bundle has no current operation assigned."); return; }
    if (!scanWorkerId) { setPageError("Select the worker performing this operation."); return; }
    setSaving(true); setPageError(""); setSuccessMessage("");
    const { error: scanError } = await supabase.from("bundle_scans").insert({
      bundle_id: selectedBundle.id,
      operation_id: operationId,
      worker_id: scanWorkerId,
      scan_type: scanType,
      quantity: selectedBundle.quantity,
      scanned_by: userId,
    });
    if (scanError) { setSaving(false); setPageError(scanError.message); return; }

    if (scanType === "started") {
      const { error } = await supabase.from("bundles").update({ status: "in_progress", assigned_worker_id: scanWorkerId }).eq("id", selectedBundle.id);
      setSaving(false);
      if (error) setPageError(error.message);
      else { setSuccessMessage(`Operation started for bundle ${selectedBundle.bundle_no}.`); await loadData(true); }
      return;
    }

    const current = operationMap.get(operationId);
    const styleOperations = operations
      .filter((operation) => operation.style_id === selectedBundle.style_id || operation.style_id === null)
      .filter((operation) => current ? operation.sequence > current.sequence : false)
      .sort((a, b) => a.sequence - b.sequence);
    const nextOperation = styleOperations[0];
    const { error } = await supabase.from("bundles").update({
      status: nextOperation ? "ready" : "completed",
      current_operation_id: nextOperation?.id ?? null,
      assigned_worker_id: null,
    }).eq("id", selectedBundle.id);
    setSaving(false);
    if (error) setPageError(error.message);
    else {
      setSuccessMessage(nextOperation
        ? `Operation completed. Bundle ${selectedBundle.bundle_no} moved to ${nextOperation.name}.`
        : `All configured operations are complete for bundle ${selectedBundle.bundle_no}.`);
      await loadData(true);
    }
  };

  const handleRetry = () => { void loadData(true); };

  const renderOverview = () => (
    <>
      <div className="sv-line-toolbar">
        <div><span className="sv-eyebrow">ASSIGNED PRODUCTION LINE</span><strong>{selectedLine?.name ?? "No line assigned"}</strong></div>
        {lines.length > 1 && (
          <select value={selectedLineId} onChange={(event) => setSelectedLineId(event.target.value)} aria-label="Select production line">
            {lines.map((line) => <option key={line.id} value={line.id}>{line.line_code} · {line.name}</option>)}
          </select>
        )}
      </div>
      <div className="sv-metric-grid">
        <Metric icon={<Package size={18} />} label="Today's output" value={todayOutput.toLocaleString()} note={`${todayTarget.toLocaleString()} target pieces`} tone="orange" />
        <Metric icon={<Gauge size={18} />} label="SMV efficiency" value={`${efficiency.toFixed(1)}%`} note="Earned minutes ÷ available minutes" tone="blue" />
        <Metric icon={<Users size={18} />} label="Workers present" value={currentLineWorkers.filter((worker) => currentAvailability.get(worker.id)?.status === "present").length.toString()} note={`${currentLineWorkers.length} active workers on this line`} tone="green" />
        <Metric icon={<Clock3 size={18} />} label="Active downtime" value={activeDowntimeCount.toString()} note="Events not yet marked ended" tone="amber" />
      </div>
      {dbErrors.length > 0 && <DatabaseAlert errors={dbErrors} onRetry={handleRetry} />}
      <div className="sv-grid-two">
        <section className="sv-panel">
          <PanelHeading title="Production orders" subtitle="Confirmed orders ready to start or currently in production" action={<button className="sv-text-button" onClick={() => navigate("production")}>View production <ArrowRight size={14} /></button>} />
          {scopedOrders.filter((order) => ["confirmed", "in_production"].includes(order.status)).length === 0
            ? <EmptyState icon={<Package size={20} />} title="No active production orders" detail="Confirmed purchase orders will appear here when the Production Manager approves them." />
            : <div className="sv-order-list">
              {scopedOrders.filter((order) => ["confirmed", "in_production"].includes(order.status)).slice(0, 5).map((order) => (
                <div className="sv-order-row" key={order.id}>
                  <div><strong>{order.po_number}</strong><span>{Number(order.quantity).toLocaleString()} pieces · Due {formatDate(order.ex_factory_date)}</span></div>
                  <div className="sv-order-actions"><StatusPill value={order.status} />{order.status === "confirmed" && <button className="sv-small-button" disabled={startingOrderId === order.id} onClick={() => void handleStartProduction(order)}>{startingOrderId === order.id ? "Starting…" : "Start production"}</button>}</div>
                </div>
              ))}
            </div>}
        </section>
        <section className="sv-panel">
          <PanelHeading title="Quality snapshot" subtitle="Results from QC inspection records" action={<button className="sv-text-button" onClick={() => navigate("quality")}>View quality <ArrowRight size={14} /></button>} />
          <div className="sv-quality-mini">
            <div><span>DHU</span><strong>{dhu.toFixed(2)}</strong><small>Defects per 100 inspected garments</small></div>
            <div><span>RFT</span><strong>{rft.toFixed(1)}%</strong><small>Passed first inspection</small></div>
          </div>
          <p className="sv-panel-footnote">Inspected: {inspectedCount.toLocaleString()} garments · Defects: {defectCount.toLocaleString()}</p>
        </section>
      </div>
      <section className="sv-panel">
        <PanelHeading title="Recent hourly output" subtitle="Latest production entries recorded for your assigned line" action={<button className="sv-primary-button sv-primary-button--small" onClick={() => setOpenHourlyModal(true)}><Plus size={15} /> Add hourly output</button>} />
        <HourlyTable rows={currentLineHourly.slice(0, 8)} orders={orderMap} operations={operationMap} lines={lines} />
      </section>
      <section className="sv-panel">
        <PanelHeading title="Workforce availability" subtitle="Today's attendance status for workers on this line" action={<button className="sv-text-button" onClick={() => navigate("workforce")}>Manage workforce <ArrowRight size={14} /></button>} />
        <WorkerAvailabilityTable workers={currentLineWorkers.slice(0, 7)} availability={currentAvailability} operations={operationMap} onChange={handleAvailability} />
      </section>
    </>
  );

  const renderProduction = () => (
    <>
      <div className="sv-page-actions"><p>Record output by hour, operation and purchase order. Efficiency is calculated using the operation's SMV.</p><button className="sv-primary-button" onClick={() => setOpenHourlyModal(true)}><Plus size={16} /> Record hourly output</button></div>
      <section className="sv-panel">
        <PanelHeading title="Orders awaiting production" subtitle="A Supervisor can start production after the Production Manager confirms an order." />
        <div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>PO number</th><th>Quantity</th><th>Ex-factory</th><th>Status</th><th>Action</th></tr></thead><tbody>
          {scopedOrders.filter((order) => ["confirmed", "in_production"].includes(order.status)).map((order) => <tr key={order.id}><td className="sv-strong">{order.po_number}</td><td>{Number(order.quantity).toLocaleString()}</td><td>{formatDate(order.ex_factory_date)}</td><td><StatusPill value={order.status} /></td><td>{order.status === "confirmed" ? <button className="sv-small-button" disabled={startingOrderId === order.id} onClick={() => void handleStartProduction(order)}>{startingOrderId === order.id ? "Starting…" : "Start production"}</button> : <span className="sv-muted">Production started</span>}</td></tr>)}
          {scopedOrders.filter((order) => ["confirmed", "in_production"].includes(order.status)).length === 0 && <tr><td colSpan={5}><EmptyState icon={<ClipboardList size={20} />} title="No confirmed orders" detail="The Production Manager must confirm a submitted PO before production starts." /></td></tr>}
        </tbody></table></div>
      </section>
      <section className="sv-panel"><PanelHeading title="Hourly production log" subtitle="Target, actual output and calculated SMV efficiency" /><HourlyTable rows={currentLineHourly} orders={orderMap} operations={operationMap} lines={lines} /></section>
    </>
  );

  const renderQrTracking = () => (
    <>
      <div className="sv-page-actions"><p>Use a handheld QR scanner or type the QR identifier printed on the bundle label. The scanner sends the code into the field below.</p><button className="sv-primary-button" onClick={() => { setBundleForm({ ...EMPTY_BUNDLE, line_id: selectedLine?.id ?? "" }); setOpenBundleModal(true); }}><Plus size={16} /> Register bundle</button></div>
      <section className="sv-panel sv-scan-panel">
        <PanelHeading title="Find a bundle" subtitle="Scan the QR label or enter the bundle number manually" />
        <form className="sv-scan-form" onSubmit={handleFindBundle}><div className="sv-scan-input"><QrCode size={20} /><input value={scanCode} onChange={(event) => setScanCode(event.target.value)} placeholder="Scan or enter QR code / bundle number" autoComplete="off" /><button type="submit" className="sv-primary-button">Find bundle</button></div></form>
        {selectedBundle && <div className="sv-selected-bundle">
          <div className="sv-selected-bundle-head"><div><span className="sv-eyebrow">BUNDLE FOUND</span><h3>{selectedBundle.bundle_no}</h3><p>{orderMap.get(selectedBundle.po_id)?.po_number ?? "Purchase order"} · {styleMap.get(selectedBundle.style_id)?.style_no ?? "Style"} · {selectedBundle.quantity} pieces</p></div><StatusPill value={selectedBundle.status} /></div>
          <div className="sv-scan-meta"><div><span>Current operation</span><strong>{operationMap.get(selectedBundle.current_operation_id ?? "")?.name ?? "No operation assigned"}</strong></div><div><span>QR identifier</span><strong>{selectedBundle.qr_code}</strong></div></div>
          <label className="sv-field"><span>Worker performing this operation</span><select value={scanWorkerId} onChange={(event) => setScanWorkerId(event.target.value)}><option value="">Select worker</option>{currentLineWorkers.map((worker) => <option key={worker.id} value={worker.id}>{worker.employee_code} · {worker.full_name}</option>)}</select></label>
          <div className="sv-scan-actions"><button type="button" className="sv-secondary-button" disabled={saving || selectedBundle.status === "completed"} onClick={() => void handleBundleScan("started")}><Clock3 size={15} /> Record operation start</button><button type="button" className="sv-primary-button" disabled={saving || selectedBundle.status === "completed"} onClick={() => void handleBundleScan("completed")}><CheckCircle2 size={15} /> Record operation completion</button></div>
        </div>}
      </section>
      <section className="sv-panel"><PanelHeading title="Recent bundles" subtitle="Bundle status and current operation for your assigned line" /><BundleTable bundles={currentLineBundles} orders={orderMap} styles={styleMap} operations={operationMap} /></section>
    </>
  );

  const renderWorkforce = () => (
    <>
      <section className="sv-panel"><PanelHeading title="Today's worker availability" subtitle="Mark workers present, absent or unavailable. Only present workers are suggested as replacements." /><WorkerAvailabilityTable workers={currentLineWorkers} availability={currentAvailability} operations={operationMap} onChange={handleAvailability} /></section>
      <section className="sv-panel">
        <PanelHeading title="Replacement suggestions" subtitle="Choose a delayed operation to find present workers with a suitable skill rating." />
        <div className="sv-candidate-controls"><label className="sv-field"><span>Operation with a bottleneck</span><select value={candidateOperationId} onChange={(event) => setCandidateOperationId(event.target.value)}><option value="">Select operation</option>{operations.map((operation) => <option key={operation.id} value={operation.id}>{operation.name} · SMV {operation.smv}</option>)}</select></label>{selectedOperation && <div className="sv-candidate-threshold"><ShieldCheck size={16} /> Suggested candidates have skill level 2 or higher and are not assigned to another operation.</div>}</div>
        {candidateOperationId && <div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>Worker</th><th>Machine</th><th>Skill level</th><th>Efficiency rating</th><th>Availability</th><th>Action</th></tr></thead><tbody>
          {candidates.map(({ worker, skill }) => <tr key={worker.id}><td><span className="sv-strong">{worker.full_name}</span><small className="sv-cell-sub">{worker.employee_code}</small></td><td>{worker.machine_type ?? "—"}</td><td>{skill.skill_level}/5</td><td>{skill.efficiency_pct == null ? "—" : `${Number(skill.efficiency_pct).toFixed(1)}%`}</td><td><StatusPill value="present" /></td><td><button className="sv-small-button" disabled={saving} onClick={() => void handleAssignWorker(worker)}>Assign to operation</button></td></tr>)}
          {candidates.length === 0 && <tr><td colSpan={6}><EmptyState icon={<Users size={20} />} title="No suitable available worker" detail="Mark attendance and make sure the skill matrix contains ratings for this operation." /></td></tr>}
        </tbody></table></div>}
      </section>
      <section className="sv-panel"><PanelHeading title="Worker skill summary" subtitle="Skill ratings stored for workers on your assigned line" /><div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>Worker</th><th>Operation</th><th>Skill</th><th>Efficiency rating</th></tr></thead><tbody>
        {skills.filter((skill) => currentLineWorkers.some((worker) => worker.id === skill.worker_id)).slice(0, 40).map((skill) => <tr key={skill.id}><td className="sv-strong">{workerMap.get(skill.worker_id)?.full_name ?? "Worker"}</td><td>{operationMap.get(skill.operation_id)?.name ?? "Operation"}</td><td>{skill.skill_level}/5</td><td>{skill.efficiency_pct == null ? "—" : `${Number(skill.efficiency_pct).toFixed(1)}%`}</td></tr>)}
        {skills.filter((skill) => currentLineWorkers.some((worker) => worker.id === skill.worker_id)).length === 0 && <tr><td colSpan={4}><EmptyState icon={<Users size={20} />} title="No skill ratings found" detail="The Production Manager or HR must add worker skill ratings before replacement suggestions are available." /></td></tr>}
      </tbody></table></div></section>
    </>
  );

  const renderDowntime = () => (
    <>
      <section className="sv-panel">
        <PanelHeading title="Record downtime" subtitle="Log a stoppage when a line or operation cannot continue." />
        <form className="sv-form-grid" onSubmit={handleDowntimeSubmit}>
          <label className="sv-field"><span>Production line</span><select name="line_id" defaultValue={selectedLine?.id ?? ""} required>{lines.map((line) => <option key={line.id} value={line.id}>{line.line_code} · {line.name}</option>)}</select></label>
          <label className="sv-field"><span>Purchase order (optional)</span><select name="po_id" defaultValue=""><option value="">Select PO</option>{orders.map((order) => <option key={order.id} value={order.id}>{order.po_number}</option>)}</select></label>
          <label className="sv-field"><span>Operation (optional)</span><select name="operation_id" defaultValue=""><option value="">Select operation</option>{operations.map((operation) => <option key={operation.id} value={operation.id}>{operation.name}</option>)}</select></label>
          <label className="sv-field"><span>Reason</span><select name="reason" defaultValue="machine_breakdown"><option value="machine_breakdown">Machine breakdown</option><option value="material_shortage">Material shortage</option><option value="power_interruption">Power interruption</option><option value="worker_unavailability">Worker unavailability</option><option value="quality_issue">Quality issue</option><option value="other">Other</option></select></label>
          <label className="sv-field"><span>Started at</span><input name="started_at" type="datetime-local" defaultValue={localDateTimeInput()} required /></label>
          <label className="sv-field sv-field--wide"><span>Description</span><textarea name="description" rows={2} placeholder="Add short details about the stoppage…" /></label>
          <div className="sv-form-actions"><button className="sv-primary-button" type="submit" disabled={saving}><Plus size={15} /> {saving ? "Saving…" : "Save downtime"}</button></div>
        </form>
      </section>
      <section className="sv-panel"><PanelHeading title="Downtime history" subtitle="End an active downtime entry when the line resumes." /><div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>Reason</th><th>Operation</th><th>Started</th><th>Ended</th><th>Status</th><th>Action</th></tr></thead><tbody>
        {currentLineDowntime.map((row) => <tr key={row.id}><td className="sv-strong">{humanStatus(row.reason)}</td><td>{operationMap.get(row.operation_id ?? "")?.name ?? "Line-wide"}</td><td>{formatTime(row.started_at)}</td><td>{formatTime(row.ended_at)}</td><td><StatusPill value={row.ended_at ? "completed" : "active downtime"} /></td><td>{!row.ended_at && <button className="sv-small-button" disabled={saving} onClick={() => void handleEndDowntime(row.id)}>Mark ended</button>}</td></tr>)}
        {currentLineDowntime.length === 0 && <tr><td colSpan={6}><EmptyState icon={<Clock3 size={20} />} title="No downtime recorded" detail="New downtime events will appear here." /></td></tr>}
      </tbody></table></div></section>
    </>
  );

  const renderQuality = () => (
    <>
      <div className="sv-metric-grid sv-metric-grid--two">
        <Metric icon={<ShieldCheck size={18} />} label="DHU" value={inspectedCount ? dhu.toFixed(2) : "—"} note={`${defectCount} defects / ${inspectedCount} inspected`} tone="orange" />
        <Metric icon={<CheckCircle2 size={18} />} label="Right first time" value={inspectedCount ? `${rft.toFixed(1)}%` : "—"} note={`${firstPassCount} garments passed first inspection`} tone="green" />
      </div>
      <section className="sv-panel"><PanelHeading title="Inspection history" subtitle="Quality records entered by the QC Inspector" /><div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>Checkpoint</th><th>PO</th><th>Inspected</th><th>Passed first time</th><th>Date</th></tr></thead><tbody>
        {currentLineInspections.map((row) => <tr key={row.id}><td className="sv-strong">{humanStatus(row.checkpoint)}</td><td>{orderMap.get(row.po_id)?.po_number ?? "—"}</td><td>{row.garments_inspected}</td><td>{row.passed_first_time}</td><td>{formatDate(row.inspected_at)}</td></tr>)}
        {currentLineInspections.length === 0 && <tr><td colSpan={5}><EmptyState icon={<ShieldCheck size={20} />} title="No inspections recorded" detail="QC inspection data will appear here when the QC Inspector submits records." /></td></tr>}
      </tbody></table></div></section>
      <section className="sv-panel"><PanelHeading title="Recent defect records" subtitle="Defect types and quantities linked to inspection records" /><div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>Defect type</th><th>Quantity</th><th>Logged at</th></tr></thead><tbody>
        {defects.filter((defect) => inspectionIds.has(defect.inspection_id)).slice(0, 50).map((defect) => <tr key={defect.id}><td className="sv-strong">{humanStatus(defect.defect_type)}</td><td>{defect.quantity}</td><td>{formatDate(defect.logged_at)}</td></tr>)}
        {defects.filter((defect) => inspectionIds.has(defect.inspection_id)).length === 0 && <tr><td colSpan={3}><EmptyState icon={<AlertCircle size={20} />} title="No defects recorded" detail="Defect details will appear here after inspection records are entered." /></td></tr>}
      </tbody></table></div></section>
    </>
  );

  const activeContent = () => {
    if (loading) return <div className="sv-loading"><RefreshCw size={18} className="sv-spin" /> Loading assigned-line information…</div>;
    if (lines.length === 0) return <div className="sv-panel"><EmptyState icon={<Factory size={24} />} title="No production line assigned" detail="Your Supervisor account is active, but an Admin or Production Manager must assign at least one sewing line before you can view production data." /></div>;
    switch (activePage) {
      case "overview": return renderOverview();
      case "production": return renderProduction();
      case "qr-tracking": return renderQrTracking();
      case "workforce": return renderWorkforce();
      case "downtime": return renderDowntime();
      case "quality": return renderQuality();
      default: return renderOverview();
    }
  };

  const controlPages: Array<{ key: PageKey; label: string; icon: ReactNode}> = [
    { key: "overview", label: "Overview", icon: <Activity size={15} />},
    { key: "production", label: "Production", icon: <Gauge size={15} />},
    { key: "qr-tracking", label: "QR bundle tracking", icon: <QrCode size={15} />},
    { key: "workforce", label: "Workforce", icon: <Users size={15} />},
    { key: "downtime", label: "Downtime", icon: <Clock3 size={15} />},
    { key: "quality", label: "Quality overview", icon: <ShieldCheck size={15} />},
  ];

  return (
    <div className="sv-app">
      <header className="sv-topbar">
        <div className="sv-brand"><div className="sv-brand-mark"><Factory size={20} /></div><div><strong>RMGFLOW</strong><span>SUPERVISOR WORKSPACE</span></div></div>
        <button className="sv-mobile-menu-button" type="button" onClick={() => setMobileMenuOpen((current) => !current)} aria-label="Toggle menu"><Menu size={21} /></button>
        <nav className={`sv-main-nav ${mobileMenuOpen ? "is-open" : ""}`}>
          <div className="sv-nav-dropdown-wrap">
            <button className={`sv-nav-trigger ${activePage !== "quality" ? "is-active" : ""}`} type="button" onClick={() => setOpenMenu(openMenu === "control" ? null : "control")}><ClipboardList size={16} />Control <span className="sv-chevron"></span></button>
            {openMenu === "control" && <div className="sv-nav-dropdown">{controlPages.map((page) => <button key={page.key} type="button" className={activePage === page.key ? "is-current" : ""} onClick={() => navigate(page.key)}>{page.icon}{page.label}</button>)}</div>}
          </div>
          <button className={`sv-nav-trigger ${activePage === "quality" ? "is-active" : ""}`} type="button" onClick={() => navigate("quality")}><ShieldCheck size={16} />Quality</button>
        </nav>
        <AccountMenu
          userId={userId}
          userEmail={userEmail}
          userName={userName}
          userRole="supervisor"
          onLogout={() => {
            setOpenMenu(null);
            setMobileMenuOpen(false);
            onLogout();
          }}
          className="sv-user-area"
          emailClassName="sv-user-email"
          buttonClassName="sv-profile-button"
        />
      </header>

      <main className="sv-main">
        <div className="sv-page-heading">
          <div className="sv-heading-copy">
            {activePage !== "overview" && <button className="sv-back-button" type="button" onClick={() => navigate("overview")} aria-label="Back to supervisor overview" title="Back to overview"><ArrowLeft size={14} /></button>}
            <div><span className="sv-eyebrow">SUPERVISOR WORKSPACE</span><h1>{PAGE_META[activePage].title}</h1><p>{PAGE_META[activePage].subtitle}</p></div>
          </div>
          <div className="sv-heading-actions"><span className="sv-live-indicator"><i /> LIVE WORKSPACE</span><button className="sv-icon-button" type="button" onClick={handleRetry} title="Refresh data" aria-label="Refresh data"><RefreshCw size={17} className={refreshing ? "sv-spin" : ""} /></button></div>
        </div>

        {pageError && <div className="sv-alert sv-alert--error"><AlertCircle size={17} /><span>{pageError}</span><button type="button" onClick={() => setPageError("")}><X size={15} /></button></div>}
        {successMessage && <div className="sv-alert sv-alert--success"><CheckCircle2 size={17} /><span>{successMessage}</span><button type="button" onClick={() => setSuccessMessage("")}><X size={15} /></button></div>}
        {dbErrors.length > 0 && lines.length > 0 && <DatabaseAlert errors={dbErrors} onRetry={handleRetry} />}
        {activeContent()}
        <footer className="sv-footer"><span>RMGFLOW · PRODUCTION CONTROL</span><span>Signed in as {userName || userEmail}</span></footer>
      </main>

      {openHourlyModal && <div className="sv-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpenHourlyModal(false); }}><section className="sv-modal" role="dialog" aria-modal="true" aria-labelledby="sv-hourly-title"><div className="sv-modal-heading"><div><span className="sv-eyebrow">PRODUCTION ENTRY</span><h2 id="sv-hourly-title">Record hourly output</h2><p>Enter the target and actual output for one hour.</p></div><button className="sv-icon-button" type="button" onClick={() => setOpenHourlyModal(false)}><X size={17} /></button></div><form className="sv-form-grid" onSubmit={handleHourlySubmit}>
        <label className="sv-field"><span>Production line</span><select required value={hourlyForm.line_id} onChange={(event) => setHourlyForm((current) => ({ ...current, line_id: event.target.value }))}><option value="">Select line</option>{lines.map((line) => <option key={line.id} value={line.id}>{line.line_code} · {line.name}</option>)}</select></label>
        <label className="sv-field"><span>Purchase order</span><select required value={hourlyForm.po_id} onChange={(event) => setHourlyForm((current) => ({ ...current, po_id: event.target.value }))}><option value="">Select PO</option>{scopedOrders.filter((order) => ["confirmed", "in_production"].includes(order.status)).map((order) => <option key={order.id} value={order.id}>{order.po_number}</option>)}</select></label>
        <label className="sv-field sv-field--wide"><span>Operation</span><select required value={hourlyForm.operation_id} onChange={(event) => setHourlyForm((current) => ({ ...current, operation_id: event.target.value }))}><option value="">Select operation / workstation</option>{operations.map((operation) => <option key={operation.id} value={operation.id}>{operation.name} · SMV {operation.smv}</option>)}</select></label>
        <label className="sv-field"><span>Hour slot</span><input type="datetime-local" required value={hourlyForm.hour_slot} onChange={(event) => setHourlyForm((current) => ({ ...current, hour_slot: event.target.value }))} /></label>
        <label className="sv-field"><span>Target pieces</span><input type="number" min="0" required value={hourlyForm.target} onChange={(event) => setHourlyForm((current) => ({ ...current, target: event.target.value }))} /></label>
        <label className="sv-field"><span>Actual pieces</span><input type="number" min="0" required value={hourlyForm.actual} onChange={(event) => setHourlyForm((current) => ({ ...current, actual: event.target.value }))} /></label>
        <label className="sv-field"><span>Operators working</span><input type="number" min="1" required value={hourlyForm.operators} onChange={(event) => setHourlyForm((current) => ({ ...current, operators: event.target.value }))} /></label>
        <label className="sv-field"><span>Working minutes</span><input type="number" min="1" max="60" required value={hourlyForm.working_minutes} onChange={(event) => setHourlyForm((current) => ({ ...current, working_minutes: event.target.value }))} /></label>
        {hourlyForm.operation_id && hourlyForm.actual && hourlyForm.operators && <div className="sv-calculation-preview sv-field--wide">Estimated SMV efficiency: <strong>{((Number(hourlyForm.actual) * Number(operationMap.get(hourlyForm.operation_id)?.smv || 0)) / (Number(hourlyForm.operators) * Number(hourlyForm.working_minutes || 60)) * 100).toFixed(1)}%</strong></div>}
        <div className="sv-form-actions sv-field--wide"><button className="sv-secondary-button" type="button" onClick={() => setOpenHourlyModal(false)}>Cancel</button><button className="sv-primary-button" type="submit" disabled={saving}>{saving ? "Saving…" : "Save production record"}</button></div>
      </form></section></div>}

      {openBundleModal && <div className="sv-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setOpenBundleModal(false); }}><section className="sv-modal" role="dialog" aria-modal="true" aria-labelledby="sv-bundle-title"><div className="sv-modal-heading"><div><span className="sv-eyebrow">BUNDLE REGISTRATION</span><h2 id="sv-bundle-title">Register a QR bundle</h2><p>Create a unique bundle identifier for scanning.</p></div><button className="sv-icon-button" type="button" onClick={() => setOpenBundleModal(false)}><X size={17} /></button></div><form className="sv-form-grid" onSubmit={handleBundleCreate}>
        <label className="sv-field"><span>Production line</span><select required value={bundleForm.line_id} onChange={(event) => setBundleForm((current) => ({ ...current, line_id: event.target.value }))}><option value="">Select line</option>{lines.map((line) => <option key={line.id} value={line.id}>{line.line_code} · {line.name}</option>)}</select></label>
        <label className="sv-field"><span>Purchase order</span><select required value={bundleForm.po_id} onChange={(event) => setBundleForm((current) => ({ ...current, po_id: event.target.value, style_id: "" }))}><option value="">Select PO</option>{scopedOrders.filter((order) => order.status === "in_production").map((order) => <option key={order.id} value={order.id}>{order.po_number}</option>)}</select></label>
        <label className="sv-field"><span>Style</span><select required value={bundleForm.style_id} onChange={(event) => setBundleForm((current) => ({ ...current, style_id: event.target.value }))}><option value="">Select style</option>{styles.filter((style) => style.po_id === bundleForm.po_id).map((style) => <option key={style.id} value={style.id}>{style.style_no}</option>)}</select></label>
        <label className="sv-field"><span>Starting operation</span><select required value={bundleForm.operation_id} onChange={(event) => setBundleForm((current) => ({ ...current, operation_id: event.target.value }))}><option value="">Select operation</option>{operations.filter((operation) => operation.style_id === bundleForm.style_id || operation.style_id === null).map((operation) => <option key={operation.id} value={operation.id}>{operation.sequence}. {operation.name}</option>)}</select></label>
        <label className="sv-field"><span>Bundle number</span><input required value={bundleForm.bundle_no} onChange={(event) => setBundleForm((current) => ({ ...current, bundle_no: event.target.value }))} placeholder="BUNDLE-001" /></label>
        <label className="sv-field"><span>Pieces in bundle</span><input required type="number" min="1" value={bundleForm.quantity} onChange={(event) => setBundleForm((current) => ({ ...current, quantity: event.target.value }))} placeholder="20" /></label>
        <div className="sv-modal-note sv-field--wide"><QrCode size={16} /> A unique QR identifier will be generated and stored. You can print it as a QR label; this screen currently accepts a QR scanner that types the decoded value into the scan field.</div>
        <div className="sv-form-actions sv-field--wide"><button className="sv-secondary-button" type="button" onClick={() => setOpenBundleModal(false)}>Cancel</button><button className="sv-primary-button" type="submit" disabled={saving}>{saving ? "Saving…" : "Create bundle"}</button></div>
      </form></section></div>}
    </div>
  );
}

function Metric({ icon, label, value, note, tone }: { icon: ReactNode; label: string; value: string; note: string; tone: string }) {
  return <div className="sv-metric-card"><div className={`sv-metric-icon sv-metric-icon--${tone}`}>{icon}</div><span className="sv-metric-label">{label}</span><strong className="sv-metric-value">{value}</strong><span className="sv-metric-note">{note}</span></div>;
}

function PanelHeading({ title, subtitle, action }: { title: string; subtitle: string; action?: ReactNode }) {
  return <div className="sv-panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div>{action}</div>;
}

function HourlyTable({ rows, orders, operations, lines }: { rows: HourlyOutput[]; orders: Map<string, PurchaseOrder>; operations: Map<string, Operation>; lines: Line[] }) {
  const lineMap = new Map(lines.map((line) => [line.id, line]));
  return <div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>Time</th><th>Line</th><th>PO</th><th>Operation</th><th>Target</th><th>Actual</th><th>SMV efficiency</th></tr></thead><tbody>
    {rows.map((row) => { const operation = operations.get(row.operation_id); const minutes = Number(row.operators) * Number(row.working_minutes); const efficiency = minutes > 0 ? (Number(row.actual) * Number(operation?.smv || 0) / minutes) * 100 : 0; return <tr key={row.id}><td>{formatTime(row.hour_slot)}</td><td>{lineMap.get(row.line_id)?.line_code ?? "—"}</td><td>{orders.get(row.po_id)?.po_number ?? "—"}</td><td>{operation?.name ?? "—"}</td><td>{row.target}</td><td className="sv-strong">{row.actual}</td><td><span className={efficiency >= 80 ? "sv-efficiency-good" : "sv-efficiency-low"}>{efficiency.toFixed(1)}%</span></td></tr>; })}
    {rows.length === 0 && <tr><td colSpan={7}><EmptyState icon={<Activity size={20} />} title="No hourly output yet" detail="Use Record hourly output to add the first production entry." /></td></tr>}
  </tbody></table></div>;
}

function WorkerAvailabilityTable({ workers, availability, operations, onChange }: { workers: Worker[]; availability: Map<string, Availability>; operations: Map<string, Operation>; onChange: (workerId: string, status: Availability["status"]) => void }) {
  return <div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>Worker</th><th>Machine type</th><th>Current operation</th><th>Today's status</th><th>Update attendance</th></tr></thead><tbody>
    {workers.map((worker) => { const status = availability.get(worker.id)?.status; return <tr key={worker.id}><td><span className="sv-strong">{worker.full_name}</span><small className="sv-cell-sub">{worker.employee_code}</small></td><td>{worker.machine_type ?? "—"}</td><td>{operations.get(worker.current_operation_id ?? "")?.name ?? "Unassigned"}</td><td><StatusPill value={status ?? "not marked"} /></td><td><select className="sv-inline-select" value={status ?? ""} onChange={(event) => { if (event.target.value) onChange(worker.id, event.target.value as Availability["status"]); }}><option value="" disabled>Set status</option><option value="present">Present</option><option value="absent">Absent</option><option value="unavailable">Unavailable</option></select></td></tr>; })}
    {workers.length === 0 && <tr><td colSpan={5}><EmptyState icon={<Users size={20} />} title="No workers assigned to this line" detail="An Admin or HR user must add workers and assign them to this sewing line." /></td></tr>}
  </tbody></table></div>;
}

function BundleTable({ bundles, orders, styles, operations }: { bundles: Bundle[]; orders: Map<string, PurchaseOrder>; styles: Map<string, StyleRow>; operations: Map<string, Operation> }) {
  return <div className="sv-table-wrap"><table className="sv-table"><thead><tr><th>Bundle</th><th>PO / Style</th><th>Pieces</th><th>Current operation</th><th>QR identifier</th><th>Status</th></tr></thead><tbody>
    {bundles.map((bundle) => <tr key={bundle.id}><td className="sv-strong">{bundle.bundle_no}</td><td>{orders.get(bundle.po_id)?.po_number ?? "—"} / {styles.get(bundle.style_id)?.style_no ?? "—"}</td><td>{bundle.quantity}</td><td>{operations.get(bundle.current_operation_id ?? "")?.name ?? "Completed"}</td><td><code className="sv-code">{bundle.qr_code}</code></td><td><StatusPill value={bundle.status} /></td></tr>)}
    {bundles.length === 0 && <tr><td colSpan={6}><EmptyState icon={<QrCode size={20} />} title="No bundles registered" detail="Register a bundle after cutting to start recording operation scans." /></td></tr>}
  </tbody></table></div>;
}

function DatabaseAlert({ errors, onRetry }: { errors: string[]; onRetry: () => void }) {
  return <div className="sv-database-alert"><AlertCircle size={17} /><div><strong>Some production data could not be loaded.</strong><span>{errors.join(" | ")}</span><small>Run the Supervisor database migration and verify line assignments, table names and RLS policies.</small></div><button type="button" onClick={onRetry}><RefreshCw size={14} /> Retry</button></div>;
}

export default SupervisorDashboard;
