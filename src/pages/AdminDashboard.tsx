import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  ClipboardList,
  FileCheck2,
  FileText,
  LayoutDashboard,
  Menu,
  Package,
  RefreshCw,
  Search,
  ShieldCheck,
  Ship,
  Truck,
  UserCheck,
  UserRound,
  Users,
  X,
  Plus,
  Pencil,
  Ban,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import AccountMenu from "../components/AccountMenu";
import SupervisorAnalytics from "./SupervisorAnalytics";
import "./AdminDashboard.css";

type AdminDashboardProps = {
  userEmail: string;
  userName?: string;
  userId: string;
  onLogout: () => void;
};

type AppRole =
  | "admin"
  | "production_manager"
  | "supervisor"
  | "qc_inspector"
  | "merchandiser"
  | "hr"
  | "operator"
  | "freight_forwarder"
  | "c_and_f_agent"
  | "customs_authority";

type ProfileRow = {
  id: string;
  full_name: string | null;
  email: string | null;
  requested_role: string | null;
  role: string;
  is_active: boolean;
  approval_status: string;
  created_at: string;
};

type Buyer = {
  id: string;
  name: string;
  country: string | null;
  contact_name: string | null;
  email: string | null;
  created_at?: string;
};

type PurchaseOrder = {
  id: string;
  po_number: string;
  buyer_id: string;
  quantity: number;
  ex_factory_date: string;
  status: string;
  created_at: string;
};

type Shipment = {
  id: string;
  po_id: string;
  status: string;
  transport_mode: string | null;
  carrier_name: string | null;
  booking_ref: string | null;
  etd: string | null;
  eta: string | null;
  bl_number: string | null;
};

type ShipmentDocument = {
  id: string;
  shipment_id: string;
  doc_type: string;
  status: string;
  due_date: string | null;
  file_path: string | null;
};

type PageKey = "overview" | "approvals" | "users" | "buyers" | "orders" | "shipments" | "documents" | "supervisor-performance";

type BuyerForm = {
  name: string;
  country: string;
  contact_name: string;
  email: string;
};

const ROLE_LABELS: Record<AppRole, string> = {
  admin: "Administrator",
  production_manager: "Production Manager",
  supervisor: "Supervisor",
  qc_inspector: "QC Inspector",
  merchandiser: "Merchandiser",
  hr: "HR / Payroll",
  operator: "Operator / Worker",
  freight_forwarder: "Freight Forwarder",
  c_and_f_agent: "C&F Agent",
  customs_authority: "Customs Authority (Demo)",
};

const ASSIGNABLE_ROLES: Array<{ value: Exclude<AppRole, "admin">; label: string }> = [
  { value: "merchandiser", label: "Merchandiser" },
  { value: "production_manager", label: "Production Manager" },
  { value: "supervisor", label: "Supervisor" },
  { value: "qc_inspector", label: "QC Inspector" },
  { value: "hr", label: "HR / Payroll" },
  { value: "operator", label: "Operator / Worker" },
  { value: "freight_forwarder", label: "Freight Forwarder" },
  { value: "c_and_f_agent", label: "C&F Agent" },
  { value: "customs_authority", label: "Customs Authority (Demo)" },
];

const PAGE_META: Record<PageKey, { title: string; subtitle: string }> = {
  overview: { title: "Admin overview", subtitle: "A factory-wide view of users, orders, buyers and shipment activity." },
  approvals: { title: "Account requests", subtitle: "Verify requested positions and approve or reject access to RMGFlow." },
  users: { title: "User management", subtitle: "Review active accounts, update approved positions and manage account access." },
  buyers: { title: "Buyer management", subtitle: "Maintain the buyer directory used by Merchandisers when creating purchase orders." },
  orders: { title: "Purchase orders", subtitle: "Monitor buyer orders and their current production lifecycle status." },
  shipments: { title: "Shipments", subtitle: "Monitor freight bookings, customs progress and delivery milestones." },
  documents: { title: "Export documents", subtitle: "Review document checklist completion across shipment records." },
  "supervisor-performance": { title: "Supervisor performance", subtitle: "Review synthetic supervisor task completion, on-time delivery and ML model evaluation." },
};

const EMPTY_BUYER_FORM: BuyerForm = { name: "", country: "", contact_name: "", email: "" };

const DOCUMENT_LABELS: Record<string, string> = {
  export_lc: "Export LC / Sales Contract",
  back_to_back_lc: "Back-to-back LC",
  proforma_invoice: "Proforma Invoice",
  consumption_report: "Consumption Report",
  ud: "Utilization Declaration (UD)",
  commercial_invoice: "Commercial Invoice",
  packing_list: "Packing List",
  aql_report: "Inspection / AQL Report",
  exp_form: "EXP Form",
  bill_of_export: "Bill of Export",
  certificate_of_origin: "Certificate of Origin",
  bill_of_lading: "Bill of Lading",
};

function roleLabel(role: string | null | undefined) {
  if (!role) return "Not assigned";
  return ROLE_LABELS[role as AppRole] ?? role.replaceAll("_", " ");
}

function humanStatus(value: string | null | undefined) {
  return (value || "unknown").replaceAll("_", " ").replaceAll("-", " ");
}

function statusTone(value: string | null | undefined) {
  const status = (value || "").toLowerCase();
  if (["approved", "active", "confirmed", "delivered", "verified", "customs_cleared", "loaded"].includes(status)) return "success";
  if (["rejected", "inactive", "on_hold", "cancelled", "failed"].includes(status)) return "danger";
  if (["pending", "submitted", "booking_requested", "in_production", "under_inspection"].includes(status)) return "warning";
  return "neutral";
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", year: "numeric" }).format(parsed);
}

function StatusBadge({ value }: { value: string | null | undefined }) {
  return <span className={`ad-status ad-status--${statusTone(value)}`}>{humanStatus(value)}</span>;
}

function EmptyState({ icon, title, detail }: { icon: ReactNode; title: string; detail: string }) {
  return (
    <div className="ad-empty">
      <div className="ad-empty-icon">{icon}</div>
      <strong>{title}</strong>
      <span>{detail}</span>
    </div>
  );
}

function AdminDashboard({ userEmail, userName, userId, onLogout }: AdminDashboardProps) {
  const [activePage, setActivePage] = useState<PageKey>("overview");
  const [openMenu, setOpenMenu] = useState<"control" | "logistics" | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [buyers, setBuyers] = useState<Buyer[]>([]);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [documents, setDocuments] = useState<ShipmentDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmingOrderId, setConfirmingOrderId] = useState<string | null>(null);
  const [dbErrors, setDbErrors] = useState<string[]>([]);
  const [pageError, setPageError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [search, setSearch] = useState("");
  const [showBuyerModal, setShowBuyerModal] = useState(false);
  const [editingBuyer, setEditingBuyer] = useState<Buyer | null>(null);
  const [buyerForm, setBuyerForm] = useState<BuyerForm>(EMPTY_BUYER_FORM);
  const [savingBuyer, setSavingBuyer] = useState(false);

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setDbErrors([]);

    const [profileResult, buyerResult, orderResult, shipmentResult, documentResult] = await Promise.all([
      supabase.from("profiles")
        .select("id, full_name, email, requested_role, role, is_active, approval_status, created_at")
        .order("created_at", { ascending: false }),
      supabase.from("buyers")
        .select("id, name, country, contact_name, email, created_at")
        .order("name", { ascending: true }),
      supabase.from("purchase_orders")
        .select("id, po_number, buyer_id, quantity, ex_factory_date, status, created_at")
        .order("created_at", { ascending: false }),
      supabase.from("shipments")
        .select("id, po_id, status, transport_mode, carrier_name, booking_ref, etd, eta, bl_number")
        .order("created_at", { ascending: false }),
      supabase.from("shipment_documents")
        .select("id, shipment_id, doc_type, status, due_date, file_path")
        .order("created_at", { ascending: false }),
    ]);

    const errors: string[] = [];
    if (profileResult.error) errors.push(`Profiles: ${profileResult.error.message}`);
    if (buyerResult.error) errors.push(`Buyers: ${buyerResult.error.message}`);
    if (orderResult.error) errors.push(`Purchase orders: ${orderResult.error.message}`);
    if (shipmentResult.error) errors.push(`Shipments: ${shipmentResult.error.message}`);
    if (documentResult.error) errors.push(`Shipment documents: ${documentResult.error.message}`);

    setProfiles((profileResult.data ?? []) as ProfileRow[]);
    setBuyers((buyerResult.data ?? []) as Buyer[]);
    setOrders((orderResult.data ?? []) as PurchaseOrder[]);
    setShipments((shipmentResult.data ?? []) as Shipment[]);
    setDocuments((documentResult.data ?? []) as ShipmentDocument[]);
    setDbErrors(errors);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  useEffect(() => {
    const channel = supabase
      .channel("rmgflow-admin-dashboard")
      .on("postgres_changes", { event: "*", schema: "public", table: "profiles" }, () => void loadData(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "buyers" }, () => void loadData(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "purchase_orders" }, () => void loadData(true))
      .on("postgres_changes", { event: "*", schema: "public", table: "shipments" }, () => void loadData(true))
      .subscribe();
    return () => { void supabase.removeChannel(channel); };
  }, [loadData]);

  const buyerById = useMemo(() => new Map(buyers.map((buyer) => [buyer.id, buyer])), [buyers]);
  const orderById = useMemo(() => new Map(orders.map((order) => [order.id, order])), [orders]);
  const pendingProfiles = profiles.filter((profile) => profile.approval_status === "pending");
  const activeProfiles = profiles.filter((profile) => profile.is_active && profile.role !== "pending");
  const openOrders = orders.filter((order) => !["delivered", "cancelled"].includes(order.status));
  const pendingShipments = shipments.filter((shipment) => !["delivered", "cancelled"].includes(shipment.status));
  const docsToReview = documents.filter((document) => !["verified", "complete"].includes(document.status));
  const submittedOrders = orders.filter((order) => order.status === "submitted");
  const readyToShipOrders = orders.filter((order) => order.status === "ready_for_shipment");

  const filteredProfiles = profiles.filter((profile) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return [profile.full_name, profile.email, roleLabel(profile.role), roleLabel(profile.requested_role), profile.approval_status]
      .some((value) => (value ?? "").toLowerCase().includes(term));
  });
  const filteredBuyers = buyers.filter((buyer) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return [buyer.name, buyer.country, buyer.contact_name, buyer.email].some((value) => (value ?? "").toLowerCase().includes(term));
  });
  const filteredOrders = orders.filter((order) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    const buyer = buyerById.get(order.buyer_id);
    return [order.po_number, buyer?.name, order.status].some((value) => (value ?? "").toLowerCase().includes(term));
  });
  const filteredShipments = shipments.filter((shipment) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    const order = orderById.get(shipment.po_id);
    return [order?.po_number, shipment.booking_ref, shipment.carrier_name, shipment.status, shipment.transport_mode]
      .some((value) => (value ?? "").toLowerCase().includes(term));
  });
  const filteredDocuments = documents.filter((document) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    const shipment = shipments.find((item) => item.id === document.shipment_id);
    const order = shipment ? orderById.get(shipment.po_id) : undefined;
    return [DOCUMENT_LABELS[document.doc_type] ?? document.doc_type, order?.po_number, document.status]
      .some((value) => (value ?? "").toLowerCase().includes(term));
  });

  const goTo = (page: PageKey) => {
    setActivePage(page);
    setSearch("");
    setOpenMenu(null);
    setMobileMenuOpen(false);
    setPageError("");
    setSuccessMessage("");
  };

  const handleApprove = async (profile: ProfileRow) => {
    const requestedRole = profile.requested_role as AppRole | null;
    if (!requestedRole || !(requestedRole in ROLE_LABELS) || requestedRole === "admin") {
      setPageError("This account has an invalid requested position. Please review it before approval.");
      return;
    }
    setBusyId(profile.id);
    setPageError("");
    setSuccessMessage("");
    const { error } = await supabase.from("profiles").update({
      role: requestedRole,
      is_active: true,
      approval_status: "approved",
      approved_by: userId,
      approved_at: new Date().toISOString(),
      rejection_reason: null,
      rejected_by: null,
      rejected_at: null,
    }).eq("id", profile.id);
    setBusyId(null);
    if (error) setPageError(`Could not approve ${profile.email ?? profile.full_name ?? "this account"}: ${error.message}`);
    else {
      setSuccessMessage(`${profile.full_name || profile.email || "Account"} was approved as ${roleLabel(requestedRole)}.`);
      await loadData(true);
    }
  };

  const handleReject = async (profile: ProfileRow) => {
    const reason = window.prompt(`Optional reason for declining ${profile.email ?? "this account"}:`, "Position could not be verified.");
    if (reason === null) return;
    setBusyId(profile.id);
    setPageError("");
    setSuccessMessage("");
    const { error } = await supabase.from("profiles").update({
      role: "pending",
      is_active: false,
      approval_status: "rejected",
      rejection_reason: reason.trim() || null,
      rejected_by: userId,
      rejected_at: new Date().toISOString(),
    }).eq("id", profile.id);
    setBusyId(null);
    if (error) setPageError(`Could not decline the account: ${error.message}`);
    else {
      setSuccessMessage(`${profile.full_name || profile.email || "Account"} was declined.`);
      await loadData(true);
    }
  };

  const handleConfirmOrder = async (order: PurchaseOrder) => {
    if (order.status !== "submitted") return;
    setConfirmingOrderId(order.id);
    setPageError("");
    setSuccessMessage("");
    const { error } = await supabase.rpc("confirm_purchase_order", { order_id: order.id });
    setConfirmingOrderId(null);
    if (error) {
      setPageError(`Could not confirm ${order.po_number}: ${error.message}`);
    } else {
      setSuccessMessage(`${order.po_number} was confirmed and is now available to the Production team.`);
      await loadData(true);
    }
  };

  const handleToggleActive = async (profile: ProfileRow) => {
    if (profile.id === userId) {
      setPageError("You cannot deactivate the Admin account currently in use.");
      return;
    }
    const nextActive = !profile.is_active;
    const confirmed = window.confirm(`${nextActive ? "Reactivate" : "Deactivate"} ${profile.email ?? profile.full_name ?? "this account"}?`);
    if (!confirmed) return;
    setBusyId(profile.id);
    setPageError("");
    setSuccessMessage("");
    const { error } = await supabase.from("profiles").update({ is_active: nextActive }).eq("id", profile.id);
    setBusyId(null);
    if (error) setPageError(error.message);
    else {
      setSuccessMessage(`Account ${nextActive ? "reactivated" : "deactivated"}.`);
      await loadData(true);
    }
  };

  const handleRoleChange = async (profile: ProfileRow, nextRole: string) => {
    if (!ASSIGNABLE_ROLES.some((role) => role.value === nextRole)) return;
    if (profile.id === userId) {
      setPageError("Use a different authorized Admin account to change this account's role.");
      return;
    }
    setBusyId(profile.id);
    setPageError("");
    const { error } = await supabase.from("profiles").update({ role: nextRole, requested_role: nextRole }).eq("id", profile.id);
    setBusyId(null);
    if (error) setPageError(error.message);
    else {
      setSuccessMessage(`Position updated to ${roleLabel(nextRole)}.`);
      await loadData(true);
    }
  };

  const openNewBuyer = () => {
    setEditingBuyer(null);
    setBuyerForm(EMPTY_BUYER_FORM);
    setShowBuyerModal(true);
  };

  const openEditBuyer = (buyer: Buyer) => {
    setEditingBuyer(buyer);
    setBuyerForm({
      name: buyer.name,
      country: buyer.country ?? "",
      contact_name: buyer.contact_name ?? "",
      email: buyer.email ?? "",
    });
    setShowBuyerModal(true);
  };

  const handleSaveBuyer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPageError("");
    setSuccessMessage("");
    if (!buyerForm.name.trim()) {
      setPageError("Enter the buyer or brand name.");
      return;
    }
    setSavingBuyer(true);
    const payload = {
      name: buyerForm.name.trim(),
      country: buyerForm.country.trim() || null,
      contact_name: buyerForm.contact_name.trim() || null,
      email: buyerForm.email.trim().toLowerCase() || null,
    };
    const result = editingBuyer
      ? await supabase.from("buyers").update(payload).eq("id", editingBuyer.id)
      : await supabase.from("buyers").insert(payload);
    setSavingBuyer(false);
    if (result.error) {
      setPageError(`Could not save buyer: ${result.error.message}`);
      return;
    }
    setShowBuyerModal(false);
    setEditingBuyer(null);
    setBuyerForm(EMPTY_BUYER_FORM);
    setSuccessMessage(editingBuyer ? "Buyer information updated." : "Buyer added to the directory.");
    await loadData(true);
  };

  const currentName = userName?.trim() || userEmail.split("@")[0] || "Administrator";

 const pageHeading = (
  <div className="ad-page-heading">
    <div className="ad-heading-main">

      {activePage !== "overview" && (
        <button
          className="ad-back-button"
          type="button"
          onClick={() => goTo("overview")}
          title="Back to Admin Dashboard"
          aria-label="Back to Admin Dashboard"
        >
          <ArrowLeft size={14} />
        </button>
      )}

      <div className="ad-heading-copy">
        <span className="ad-eyebrow">
          ADMINISTRATOR WORKSPACE
        </span>

        <h1>{PAGE_META[activePage].title}</h1>

        <p>{PAGE_META[activePage].subtitle}</p>
      </div>

    </div>

    <div className="ad-heading-actions">
      <button
        className="ad-icon-button"
        type="button"
        onClick={() => void loadData(true)}
        title="Refresh data"
        aria-label="Refresh data"
      >
        <RefreshCw
          size={17}
          className={refreshing ? "ad-spin" : ""}
        />
      </button>

      {activePage === "buyers" && (
        <button
          className="ad-primary-button"
          type="button"
          onClick={openNewBuyer}
        >
          <Plus size={16} /> Add buyer
        </button>
      )}
    </div>
  </div>
);
  const renderOverview = () => (
    <>
      <div className="ad-metric-grid">
        <Metric icon={<UserCheck size={19} />} label="Pending account requests" value={String(pendingProfiles.length)} note="Awaiting Admin review" tone="amber" onClick={() => goTo("approvals")} />
        <Metric icon={<Users size={19} />} label="Active users" value={String(activeProfiles.length)} note="Approved accounts" tone="blue" onClick={() => goTo("users")} />
        <Metric icon={<Building2 size={19} />} label="Registered buyers" value={String(buyers.length)} note="Buyer directory" tone="green" onClick={() => goTo("buyers")} />
        <Metric icon={<Package size={19} />} label="Open purchase orders" value={String(openOrders.length)} note={`${orders.length} total orders`} tone="orange" onClick={() => goTo("orders")} />
      </div>
      <div className="ad-metric-grid ad-metric-grid--secondary">
        <Metric icon={<ClipboardList size={18} />} label="Awaiting confirmation" value={String(submittedOrders.length)} note="Submitted by Merchandisers" tone="amber" onClick={() => goTo("orders")} />
        <Metric icon={<Truck size={18} />} label="Open shipments" value={String(pendingShipments.length)} note="Not yet delivered" tone="blue" onClick={() => goTo("shipments")} />
        <Metric icon={<FileCheck2 size={18} />} label="Documents to review" value={String(docsToReview.length)} note="Not yet verified" tone="green" onClick={() => goTo("documents")} />
        <Metric icon={<CheckCircle2 size={18} />} label="Ready for shipment" value={String(readyToShipOrders.length)} note="Waiting for logistics" tone="orange" onClick={() => goTo("orders")} />
      </div>
      <div className="ad-content-grid">
        <section className="ad-panel">
          <PanelHeading title="Pending account requests" subtitle="Review recently registered users." action="View requests" onAction={() => goTo("approvals")} />
          {pendingProfiles.length === 0 ? <EmptyState icon={<UserCheck size={22} />} title="No pending requests" detail="New account requests will appear here." /> : (
            <div className="ad-list">
              {pendingProfiles.slice(0, 5).map((profile) => (
                <div className="ad-list-row" key={profile.id}>
                  <div className="ad-person-icon"><UserRound size={17} /></div>
                  <div className="ad-list-copy"><strong>{profile.full_name || "Unnamed user"}</strong><span>{profile.email || "Email not available"} · {roleLabel(profile.requested_role)}</span></div>
                  <StatusBadge value="pending" />
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="ad-panel">
          <PanelHeading title="Latest purchase orders" subtitle="Recent activity across the factory." action="View orders" onAction={() => goTo("orders")} />
          {orders.length === 0 ? <EmptyState icon={<Package size={22} />} title="No orders yet" detail="Submitted purchase orders will appear here." /> : (
            <div className="ad-table-wrap"><table className="ad-table"><thead><tr><th>PO number</th><th>Buyer</th><th>Quantity</th><th>Status</th></tr></thead><tbody>
              {orders.slice(0, 5).map((order) => <tr key={order.id}><td className="ad-strong">{order.po_number}</td><td>{buyerById.get(order.buyer_id)?.name ?? "—"}</td><td>{Number(order.quantity).toLocaleString()}</td><td><StatusBadge value={order.status} /></td></tr>)}
            </tbody></table></div>
          )}
        </section>
      </div>
      <section className="ad-panel ad-system-panel">
        <div className="ad-panel-heading"><div><h2>Administration responsibilities</h2><p>Maintain accounts and master data while monitoring the order lifecycle.</p></div></div>
        <div className="ad-shortcuts">
          <Shortcut icon={<UserCheck size={18} />} title="Approve accounts" detail="Verify user positions" onClick={() => goTo("approvals")} />
          <Shortcut icon={<Building2 size={18} />} title="Manage buyers" detail="Maintain buyer records" onClick={() => goTo("buyers")} />
          <Shortcut icon={<Package size={18} />} title="Monitor orders" detail="Review PO statuses" onClick={() => goTo("orders")} />
          <Shortcut icon={<Truck size={18} />} title="Track shipments" detail="Review logistics updates" onClick={() => goTo("shipments")} />
          <Shortcut icon={<BarChart3 size={18} />} title="Supervisor performance" detail="Review task completion and ML analysis" onClick={() => goTo("supervisor-performance")} />
        </div>
      </section>
    </>
  );

  const renderApprovals = () => (
    <section className="ad-panel">
      <PanelHeading title="Account approval queue" subtitle="Only approve a role after verifying the person's identity and factory or logistics affiliation." />
      {pendingProfiles.length === 0 ? <EmptyState icon={<CheckCircle2 size={22} />} title="All caught up" detail="There are no pending account requests." /> : (
        <div className="ad-table-wrap"><table className="ad-table"><thead><tr><th>Name</th><th>Email</th><th>Requested position</th><th>Requested on</th><th>Actions</th></tr></thead><tbody>
          {pendingProfiles.map((profile) => <tr key={profile.id}>
            <td className="ad-strong">{profile.full_name || "—"}</td><td>{profile.email || "Email unavailable"}</td><td>{roleLabel(profile.requested_role)}</td><td>{formatDate(profile.created_at)}</td>
            <td><div className="ad-row-actions"><button className="ad-small-button ad-small-button--approve" type="button" onClick={() => void handleApprove(profile)} disabled={busyId === profile.id}><Check size={14} /> {busyId === profile.id ? "Saving..." : "Approve"}</button><button className="ad-small-button ad-small-button--reject" type="button" onClick={() => void handleReject(profile)} disabled={busyId === profile.id}><X size={14} /> Reject</button></div></td>
          </tr>)}
        </tbody></table></div>
      )}
      <div className="ad-note"><ShieldCheck size={16} /> Public registration only requests a position. Approval activates the account and grants its assigned role.</div>
    </section>
  );

  const renderUsers = () => (
    <section className="ad-panel">
      <PanelHeading title="Registered users" subtitle="Review approved and declined accounts. Admin accounts are not assigned through public registration." />
      <div className="ad-table-tools"><div className="ad-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search name, email or role" /></div><span>{filteredProfiles.length} accounts</span></div>
      <div className="ad-table-wrap"><table className="ad-table"><thead><tr><th>Name / Email</th><th>Current role</th><th>Approval</th><th>Access</th><th>Change role</th><th>Action</th></tr></thead><tbody>
        {filteredProfiles.map((profile) => <tr key={profile.id}>
          <td><strong className="ad-strong">{profile.full_name || "Unnamed user"}</strong><small className="ad-subcell">{profile.email || "Email unavailable"}</small></td>
          <td>{roleLabel(profile.role)}</td><td><StatusBadge value={profile.approval_status || (profile.is_active ? "approved" : "pending")} /></td><td><StatusBadge value={profile.is_active ? "active" : "inactive"} /></td>
          <td>{profile.role !== "admin" && profile.is_active ? <select className="ad-inline-select" value={profile.role} onChange={(event) => void handleRoleChange(profile, event.target.value)} disabled={busyId === profile.id}><option value={profile.role}>{roleLabel(profile.role)}</option>{ASSIGNABLE_ROLES.filter((role) => role.value !== profile.role).map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}</select> : <span className="ad-muted">—</span>}</td>
          <td>{profile.id === userId ? <span className="ad-muted">Current account</span> : profile.is_active ? <button className="ad-small-button ad-small-button--reject" type="button" onClick={() => void handleToggleActive(profile)} disabled={busyId === profile.id}><Ban size={14} /> Deactivate</button> : profile.approval_status === "approved" ? <button className="ad-small-button ad-small-button--approve" type="button" onClick={() => void handleToggleActive(profile)} disabled={busyId === profile.id}><Check size={14} /> Reactivate</button> : <StatusBadge value={profile.approval_status} />}</td>
        </tr>)}
        {filteredProfiles.length === 0 && <tr><td colSpan={6}><EmptyState icon={<Users size={22} />} title="No accounts found" detail="Try another search term." /></td></tr>}
      </tbody></table></div>
    </section>
  );

  const renderBuyers = () => (
    <section className="ad-panel">
      <PanelHeading title="Buyer directory" subtitle="Buyers added here become available in the Merchandiser purchase-order form." />
      <div className="ad-table-tools"><div className="ad-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search buyer, country or contact" /></div><span>{filteredBuyers.length} buyers</span></div>
      <div className="ad-table-wrap"><table className="ad-table"><thead><tr><th>Buyer / Brand</th><th>Country</th><th>Contact person</th><th>Email</th><th>Action</th></tr></thead><tbody>
        {filteredBuyers.map((buyer) => <tr key={buyer.id}><td className="ad-strong">{buyer.name}</td><td>{buyer.country || "—"}</td><td>{buyer.contact_name || "—"}</td><td>{buyer.email || "—"}</td><td><button className="ad-small-button" type="button" onClick={() => openEditBuyer(buyer)}><Pencil size={14} /> Edit</button></td></tr>)}
        {filteredBuyers.length === 0 && <tr><td colSpan={5}><EmptyState icon={<Building2 size={22} />} title="No buyers found" detail="Add a buyer to make it available to Merchandisers." /></td></tr>}
      </tbody></table></div>
      <div className="ad-note"><AlertCircle size={16} /> Deleting buyers is intentionally not offered here because existing purchase orders may reference them. Update buyer details instead.</div>
    </section>
  );

  const renderOrders = () => (
    <section className="ad-panel">
      <PanelHeading title="All purchase orders" subtitle="Monitor order quantity, buyer, ex-factory date and current lifecycle status." />
      <div className="ad-table-tools"><div className="ad-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search PO, buyer or status" /></div><span>{filteredOrders.length} orders</span></div>
      <div className="ad-table-wrap"><table className="ad-table"><thead><tr><th>PO number</th><th>Buyer</th><th>Quantity</th><th>Ex-factory</th><th>Status</th><th>Created</th><th>Action</th></tr></thead><tbody>
        {filteredOrders.map((order) => <tr key={order.id}><td className="ad-strong">{order.po_number}</td><td>{buyerById.get(order.buyer_id)?.name ?? "—"}</td><td>{Number(order.quantity).toLocaleString()} pcs</td><td>{formatDate(order.ex_factory_date)}</td><td><StatusBadge value={order.status} /></td><td>{formatDate(order.created_at)}</td><td>{order.status === "submitted" ? <button className="ad-small-button ad-small-button--approve" type="button" onClick={() => void handleConfirmOrder(order)} disabled={confirmingOrderId === order.id}><Check size={14} /> {confirmingOrderId === order.id ? "Confirming..." : "Confirm PO"}</button> : order.status === "confirmed" ? <span className="ad-muted">Ready for production</span> : <span className="ad-muted">—</span>}</td></tr>)}
        {filteredOrders.length === 0 && <tr><td colSpan={7}><EmptyState icon={<Package size={22} />} title="No purchase orders" detail="Submitted buyer orders will appear here." /></td></tr>}
      </tbody></table></div>
    </section>
  );

  const renderShipments = () => (
    <section className="ad-panel">
      <PanelHeading title="Shipment monitoring" subtitle="Review transport mode, booking references and logistics status." />
      <div className="ad-table-tools"><div className="ad-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search PO, carrier or booking reference" /></div><span>{filteredShipments.length} shipments</span></div>
      <div className="ad-table-wrap"><table className="ad-table"><thead><tr><th>PO number</th><th>Transport</th><th>Carrier</th><th>Booking reference</th><th>ETD / ETA</th><th>Status</th></tr></thead><tbody>
        {filteredShipments.map((shipment) => <tr key={shipment.id}><td className="ad-strong">{orderById.get(shipment.po_id)?.po_number ?? "—"}</td><td>{shipment.transport_mode?.toUpperCase() ?? "—"}</td><td>{shipment.carrier_name ?? "—"}</td><td>{shipment.booking_ref ?? "—"}</td><td>{formatDate(shipment.etd)} / {formatDate(shipment.eta)}</td><td><StatusBadge value={shipment.status} /></td></tr>)}
        {filteredShipments.length === 0 && <tr><td colSpan={6}><EmptyState icon={<Ship size={22} />} title="No shipments yet" detail="Shipment records appear after an order is marked ready for shipment." /></td></tr>}
      </tbody></table></div>
    </section>
  );

  const renderDocuments = () => (
    <section className="ad-panel">
      <PanelHeading title="Export document monitoring" subtitle="View missing, attached and verified documents across shipment records." />
      <div className="ad-table-tools"><div className="ad-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search document, PO or status" /></div><span>{filteredDocuments.length} documents</span></div>
      <div className="ad-table-wrap"><table className="ad-table"><thead><tr><th>Document</th><th>PO number</th><th>Due date</th><th>File</th><th>Status</th></tr></thead><tbody>
        {filteredDocuments.map((document) => {
          const shipment = shipments.find((item) => item.id === document.shipment_id);
          const order = shipment ? orderById.get(shipment.po_id) : undefined;
          return <tr key={document.id}><td className="ad-strong">{DOCUMENT_LABELS[document.doc_type] ?? document.doc_type}</td><td>{order?.po_number ?? "—"}</td><td>{formatDate(document.due_date)}</td><td>{document.file_path ? "Attached" : "Not attached"}</td><td><StatusBadge value={document.status} /></td></tr>;
        })}
        {filteredDocuments.length === 0 && <tr><td colSpan={5}><EmptyState icon={<FileText size={22} />} title="No document records" detail="Document checklist entries appear when a shipment is created." /></td></tr>}
      </tbody></table></div>
    </section>
  );

  const renderActivePage = () => {
    if (loading) return <div className="ad-loading"><RefreshCw size={18} className="ad-spin" /> Loading Admin workspace...</div>;
    switch (activePage) {
      case "overview": return renderOverview();
      case "approvals": return renderApprovals();
      case "users": return renderUsers();
      case "buyers": return renderBuyers();
      case "orders": return renderOrders();
      case "shipments": return renderShipments();
      case "documents": return renderDocuments();
      case "supervisor-performance": return <SupervisorAnalytics />;
      default: return renderOverview();
    }
  };

  return (
    <div className="ad-app-shell">
      <header className="ad-topbar">
        <div className="ad-brand-lockup">
          <div className="ad-brand-mark"><Building2 size={19} /></div>
          <div><strong>RMGFLOW</strong><span>ADMIN WORKSPACE</span></div>
        </div>
        <button className="ad-mobile-menu" type="button" onClick={() => setMobileMenuOpen((value) => !value)} aria-label="Toggle navigation">
          {mobileMenuOpen ? <X size={19} /> : <Menu size={19} />}
        </button>
        <nav className={`ad-navigation ${mobileMenuOpen ? "is-open" : ""}`} aria-label="Admin navigation">
          <div className="ad-nav-group">
            <button className={`ad-nav-trigger ${["overview", "approvals", "users", "buyers", "supervisor-performance"].includes(activePage) ? "is-active" : ""}`} type="button" onClick={() => setOpenMenu(openMenu === "control" ? null : "control")}><LayoutDashboard size={16} /> <span className="rmg-nav-emoji">🧭</span>Control <ChevronDown size={14} /></button>
            {openMenu === "control" && <div className="ad-dropdown"><button type="button" onClick={() => goTo("overview")}><span className="rmg-nav-emoji">📊</span>Overview</button><button type="button" onClick={() => goTo("approvals")}><span className="rmg-nav-emoji">📨</span>Account requests <span>{pendingProfiles.length}</span></button><button type="button" onClick={() => goTo("users")}><span className="rmg-nav-emoji">👥</span>Users</button><button type="button" onClick={() => goTo("buyers")}><span className="rmg-nav-emoji">🏷️</span>Buyers</button><button type="button" onClick={() => goTo("supervisor-performance")}><span className="rmg-nav-emoji">📈</span>Supervisor performance</button></div>}
          </div>
          <div className="ad-nav-group">
            <button className={`ad-nav-trigger ${["orders", "shipments", "documents"].includes(activePage) ? "is-active" : ""}`} type="button" onClick={() => setOpenMenu(openMenu === "logistics" ? null : "logistics")}><Truck size={16} /> <span className="rmg-nav-emoji">🚚</span>Logistics <ChevronDown size={14} /></button>
            {openMenu === "logistics" && <div className="ad-dropdown"><button type="button" onClick={() => goTo("orders")}><span className="rmg-nav-emoji">📋</span>Purchase Orders</button><button type="button" onClick={() => goTo("shipments")}><span className="rmg-nav-emoji">🚢</span>Shipments</button><button type="button" onClick={() => goTo("documents")}><span className="rmg-nav-emoji">📄</span>Documents</button></div>}
          </div>
        </nav>
        <AccountMenu
          userId={userId}
          userEmail={userEmail}
          userName={currentName}
          userRole="admin"
          onLogout={() => {
            setOpenMenu(null);
            setMobileMenuOpen(false);
            onLogout();
          }}
          className="ad-topbar-account"
          emailClassName="ad-account-email"
          buttonClassName="ad-avatar"
        />
      </header>

      <main className="ad-main">
        <div className="ad-content-topline"><span>RMGFlow <b>/</b> Administrator <b>/</b> {PAGE_META[activePage].title}</span><span className="ad-live"><i /> LIVE WORKSPACE</span></div>
        {pageHeading}
        {pageError && <div className="ad-alert ad-alert--error"><AlertCircle size={16} /><span>{pageError}</span><button type="button" onClick={() => setPageError("")}><X size={14} /></button></div>}
        {successMessage && <div className="ad-alert ad-alert--success"><CheckCircle2 size={16} /><span>{successMessage}</span><button type="button" onClick={() => setSuccessMessage("")}><X size={14} /></button></div>}
        {dbErrors.length > 0 && <div className="ad-alert ad-alert--warning"><AlertCircle size={16} /><div><strong>Some dashboard data could not be loaded.</strong><span>{dbErrors.join(" | ")}</span><small>Check the Admin profile columns, table permissions and RLS policies in Supabase.</small></div></div>}
        {renderActivePage()}
        <footer className="ad-footer"><span>RMGFLOW · ADMINISTRATION &amp; FACTORY CONTROL</span><span>Signed in as {currentName}</span></footer>
      </main>

      {showBuyerModal && (
        <div className="ad-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowBuyerModal(false); }}>
          <section className="ad-modal" role="dialog" aria-modal="true" aria-labelledby="ad-buyer-modal-title">
            <div className="ad-modal-heading"><div><span className="ad-eyebrow">BUYER DIRECTORY</span><h2 id="ad-buyer-modal-title">{editingBuyer ? "Update buyer" : "Add a buyer"}</h2><p>Buyer details will be available to Merchandisers when creating purchase orders.</p></div><button className="ad-icon-button" type="button" onClick={() => setShowBuyerModal(false)} aria-label="Close"><X size={18} /></button></div>
            <form className="ad-form" onSubmit={(event) => void handleSaveBuyer(event)}>
              <label>BUYER / BRAND NAME<input value={buyerForm.name} onChange={(event) => setBuyerForm((form) => ({ ...form, name: event.target.value }))} placeholder="e.g. Demo Buyer" required /></label>
              <div className="ad-form-row"><label>COUNTRY<input value={buyerForm.country} onChange={(event) => setBuyerForm((form) => ({ ...form, country: event.target.value }))} placeholder="e.g. United Kingdom" /></label><label>CONTACT PERSON<input value={buyerForm.contact_name} onChange={(event) => setBuyerForm((form) => ({ ...form, contact_name: event.target.value }))} placeholder="Contact name" /></label></div>
              <label>CONTACT EMAIL<input type="email" value={buyerForm.email} onChange={(event) => setBuyerForm((form) => ({ ...form, email: event.target.value }))} placeholder="buyer@company.com" /></label>
              <div className="ad-modal-actions"><button className="ad-secondary-button" type="button" onClick={() => setShowBuyerModal(false)}>Cancel</button><button className="ad-primary-button" type="submit" disabled={savingBuyer}>{savingBuyer ? "Saving..." : editingBuyer ? "Save changes" : "Add buyer"}</button></div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

function Metric({ icon, label, value, note, tone, onClick }: { icon: ReactNode; label: string; value: string; note: string; tone: string; onClick: () => void }) {
  return <button type="button" className="ad-metric-card" onClick={onClick}><div className={`ad-metric-icon ad-metric-icon--${tone}`}>{icon}</div><span>{label}</span><strong>{value}</strong><small>{note}</small></button>;
}

function PanelHeading({ title, subtitle, action, onAction }: { title: string; subtitle: string; action?: string; onAction?: () => void }) {
  return <div className="ad-panel-heading"><div><h2>{title}</h2><p>{subtitle}</p></div>{action && onAction && <button className="ad-link-button" type="button" onClick={onAction}>{action}<ArrowRight size={14} /></button>}</div>;
}

function Shortcut({ icon, title, detail, onClick }: { icon: ReactNode; title: string; detail: string; onClick: () => void }) {
  return <button type="button" className="ad-shortcut" onClick={onClick}><div>{icon}</div><span><strong>{title}</strong><small>{detail}</small></span><ArrowUpRight size={15} /></button>;
}

export default AdminDashboard;
