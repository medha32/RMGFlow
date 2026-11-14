import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  FileCheck2,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Plane,
  Plus,
  RefreshCw,
  Search,
  Ship,
  Truck,
  UserRound,
  X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import "./MerchandiserDashboard.css";

type MerchandiserDashboardProps = {
  userEmail: string;
  userName?: string;
  onLogout: () => void;
};

type Buyer = { id: string; name: string };
type PurchaseOrder = {
  id: string;
  po_number: string;
  buyer_id: string;
  quantity: number;
  ex_factory_date: string;
  status: string;
};
type Shipment = {
  id: string;
  po_id: string;
  status: string;
  booking_ref: string | null;
  etd: string | null;
  bl_number: string | null;
};
type ShipmentDocument = {
  id: string;
  shipment_id: string;
  doc_type: string;
  status: string;
  file_path: string | null;
  due_date: string | null;
};
type PageKey = "overview" | "purchase-orders" | "shipments" | "documents";

type OrderForm = {
  po_number: string;
  buyer_id: string;
  style_no: string;
  quantity: string;
  smv: string;
  ex_factory_date: string;
};

const EMPTY_FORM: OrderForm = {
  po_number: "",
  buyer_id: "",
  style_no: "",
  quantity: "",
  smv: "",
  ex_factory_date: "",
};

const PAGE_TITLES: Record<PageKey, { title: string; subtitle: string }> = {
  overview: {
    title: "Merchandiser overview",
    subtitle: "A live view of buyer orders, production readiness and export progress.",
  },
  "purchase-orders": {
    title: "Purchase orders",
    subtitle: "Submit buyer orders and follow confirmation, production readiness and export progress.",
  },
  shipments: {
    title: "Shipments",
    subtitle: "Coordinate freight booking and monitor the order-to-delivery process.",
  },
  documents: {
    title: "Export documents",
    subtitle: "Review document status and identify paperwork that needs attention.",
  },
};

const DOC_LABELS: Record<string, string> = {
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

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  const date = new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

function normalizedStatus(value: string | null | undefined) {
  return (value || "pending").toLowerCase().replaceAll("_", " ").replaceAll("-", " ");
}

function statusTone(value: string | null | undefined) {
  const status = normalizedStatus(value);
  if (["delivered", "successfully delivered", "completed", "customs cleared", "verified", "ready for shipment", "confirmed"].includes(status)) return "success";
  if (["at risk", "late", "rejected", "on hold", "missing"].includes(status)) return "danger";
  if (["submitted", "booking requested", "booking pending", "documents pending", "under inspection", "in production", "processing"].includes(status)) return "warning";
  return "neutral";
}

function StatusPill({ value }: { value: string | null | undefined }) {
  return <span className={`md-status md-status--${statusTone(value)}`}>{normalizedStatus(value)}</span>;
}

function MerchandiserDashboard({
  userEmail,
  userName,
  onLogout,
}: MerchandiserDashboardProps) {
  const [activePage, setActivePage] = useState<PageKey>("overview");
  const [openMenu, setOpenMenu] = useState<"control" | "logistics" | "profile" | null>(null);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [buyers, setBuyers] = useState<Buyer[]>([]);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [shipments, setShipments] = useState<Shipment[]>([]);
  const [documents, setDocuments] = useState<ShipmentDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [dbErrors, setDbErrors] = useState<string[]>([]);
  const [pageError, setPageError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [search, setSearch] = useState("");
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [savingOrder, setSavingOrder] = useState(false);
  const [markingReadyId, setMarkingReadyId] = useState<string | null>(null);
  const [form, setForm] = useState<OrderForm>(EMPTY_FORM);

  const loadData = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setDbErrors([]);

    const [buyerResult, orderResult, shipmentResult, documentResult] = await Promise.all([
      supabase.from("buyers").select("id, name").order("name"),
      supabase
        .from("purchase_orders")
        .select("id, po_number, buyer_id, quantity, ex_factory_date, status")
        .order("ex_factory_date", { ascending: true }),
      supabase
        .from("shipments")
        .select("id, po_id, status, booking_ref, etd, bl_number")
        .order("etd", { ascending: true }),
      supabase
        .from("shipment_documents")
        .select("id, shipment_id, doc_type, status, file_path, due_date")
        .order("due_date", { ascending: true }),
    ]);

    const errors: string[] = [];
    if (buyerResult.error) errors.push(`Buyers: ${buyerResult.error.message}`);
    if (orderResult.error) errors.push(`Purchase orders: ${orderResult.error.message}`);
    if (shipmentResult.error) errors.push(`Shipments: ${shipmentResult.error.message}`);
    if (documentResult.error) errors.push(`Shipment documents: ${documentResult.error.message}`);

    setBuyers((buyerResult.data ?? []) as Buyer[]);
    setOrders((orderResult.data ?? []) as PurchaseOrder[]);
    setShipments((shipmentResult.data ?? []) as Shipment[]);
    setDocuments((documentResult.data ?? []) as ShipmentDocument[]);
    setDbErrors(errors);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Refresh the merchandiser's lists when another authorized role changes an order or shipment.
  useEffect(() => {
    const channel = supabase
      .channel("merchandiser-dashboard-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "purchase_orders" }, () => {
        void loadData(true);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "shipments" }, () => {
        void loadData(true);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "shipment_documents" }, () => {
        void loadData(true);
      })
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [loadData]);

  const buyerNameById = useMemo(
    () => new Map(buyers.map((buyer) => [buyer.id, buyer.name])),
    [buyers]
  );
  const orderById = useMemo(
    () => new Map(orders.map((order) => [order.id, order])),
    [orders]
  );

  const today = new Date();
  const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const openOrders = orders.filter((order) => !["delivered", "cancelled", "closed"].includes(normalizedStatus(order.status)));
  const totalPieces = openOrders.reduce((sum, order) => sum + Number(order.quantity || 0), 0);
  const bookingRequests = shipments.filter((shipment) => ["booking requested", "booking pending"].includes(normalizedStatus(shipment.status))).length;
  const pendingDocuments = documents.filter((document) => !["verified", "complete", "completed"].includes(normalizedStatus(document.status))).length;
  const sevenDaysAhead = new Date(today);
  sevenDaysAhead.setDate(today.getDate() + 7);
  const sevenDaysAheadKey = `${sevenDaysAhead.getFullYear()}-${String(sevenDaysAhead.getMonth() + 1).padStart(2, "0")}-${String(sevenDaysAhead.getDate()).padStart(2, "0")}`;
  const dueSoon = orders.filter((order) => order.ex_factory_date >= todayKey && order.ex_factory_date <= sevenDaysAheadKey);

  const filteredOrders = orders.filter((order) => {
    const term = search.toLowerCase().trim();
    if (!term) return true;
    return (
      order.po_number.toLowerCase().includes(term) ||
      (buyerNameById.get(order.buyer_id) ?? "").toLowerCase().includes(term) ||
      normalizedStatus(order.status).includes(term)
    );
  });

  const filteredShipments = shipments.filter((shipment) => {
    const term = search.toLowerCase().trim();
    const order = orderById.get(shipment.po_id);
    if (!term) return true;
    return (
      (order?.po_number ?? "").toLowerCase().includes(term) ||
      (buyerNameById.get(order?.buyer_id ?? "") ?? "").toLowerCase().includes(term) ||
      (shipment.booking_ref ?? "").toLowerCase().includes(term) ||
      normalizedStatus(shipment.status).includes(term)
    );
  });

  const filteredDocuments = documents.filter((document) => {
    const term = search.toLowerCase().trim();
    const shipment = shipments.find((item) => item.id === document.shipment_id);
    const order = shipment ? orderById.get(shipment.po_id) : undefined;
    if (!term) return true;
    return (
      (DOC_LABELS[document.doc_type] ?? document.doc_type).toLowerCase().includes(term) ||
      (order?.po_number ?? "").toLowerCase().includes(term) ||
      normalizedStatus(document.status).includes(term)
    );
  });

  const changePage = (page: PageKey) => {
    setActivePage(page);
    setSearch("");
    setOpenMenu(null);
    setMobileMenuOpen(false);
    setPageError("");
    setSuccessMessage("");
  };

  const handleCreateOrder = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPageError("");
    setSuccessMessage("");

    if (!form.buyer_id) {
      setPageError("Please select a buyer before creating the purchase order.");
      return;
    }

    const quantity = Number(form.quantity);
    const smv = Number(form.smv);
    if (!Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(smv) || smv <= 0) {
      setPageError("Enter a valid order quantity and SMV greater than zero.");
      return;
    }

    setSavingOrder(true);
    try {
      const { data: createdOrder, error: orderError } = await supabase
        .from("purchase_orders")
        .insert({
          po_number: form.po_number.trim(),
          buyer_id: form.buyer_id,
          quantity,
          ex_factory_date: form.ex_factory_date,
          status: "submitted",
        })
        .select("id")
        .single();

      if (orderError || !createdOrder) {
        setPageError(orderError?.message ?? "The purchase order could not be created.");
        return;
      }

      const { error: styleError } = await supabase.from("styles").insert({
        po_id: createdOrder.id,
        style_no: form.style_no.trim(),
        smv,
        quantity,
      });

      if (styleError) {
        setPageError(`PO ${form.po_number} was created, but its style details could not be saved: ${styleError.message}. Please ask the administrator to check the styles table.`);
      } else {
        setSuccessMessage(`Purchase order ${form.po_number} was submitted successfully and is awaiting factory confirmation.`);
        setShowOrderModal(false);
        setForm(EMPTY_FORM);
      }
      await loadData(true);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Unable to create the purchase order.");
    } finally {
      setSavingOrder(false);
    }
  };

  const handleMarkReady = async (order: PurchaseOrder) => {
    const confirmed = window.confirm(
      `Confirm that PO ${order.po_number} has completed production, inspection and packing and is ready for freight booking?`
    );
    if (!confirmed) return;

    setMarkingReadyId(order.id);
    setPageError("");
    setSuccessMessage("");

    try {
      const { error: updateError } = await supabase
        .from("purchase_orders")
        .update({ status: "ready_for_shipment" })
        .eq("id", order.id);

      if (updateError) {
        setPageError(updateError.message);
        return;
      }

      const { data: existingShipment, error: findError } = await supabase
        .from("shipments")
        .select("id")
        .eq("po_id", order.id)
        .maybeSingle();

      if (findError) {
        setPageError(`The PO is marked ready, but the shipment record could not be checked: ${findError.message}`);
        await loadData(true);
        return;
      }

      if (existingShipment) {
        const { error: shipmentUpdateError } = await supabase
          .from("shipments")
          .update({ status: "booking_requested" })
          .eq("id", existingShipment.id);
        if (shipmentUpdateError) {
          setPageError(`The PO is ready, but the shipment request could not be updated: ${shipmentUpdateError.message}`);
          await loadData(true);
          return;
        }
      } else {
        const { error: shipmentInsertError } = await supabase
          .from("shipments")
          .insert({ po_id: order.id, status: "booking_requested" });
        if (shipmentInsertError) {
          setPageError(`The PO is ready, but the freight booking request could not be created: ${shipmentInsertError.message}`);
          await loadData(true);
          return;
        }
      }

      setSuccessMessage(`PO ${order.po_number} is marked ready. A booking request is now visible in the shipment workflow.`);
      await loadData(true);
    } catch (error) {
      setPageError(error instanceof Error ? error.message : "Unable to update shipment readiness.");
    } finally {
      setMarkingReadyId(null);
    }
  };

  const renderPageTitle = () => (
    <div className="md-page-heading">
      <div>
        <span className="md-eyebrow">MERCHANDISER WORKSPACE</span>
        <h1>{PAGE_TITLES[activePage].title}</h1>
        <p>{PAGE_TITLES[activePage].subtitle}</p>
      </div>
      <div className="md-heading-actions">
        <button className="md-icon-button" type="button" onClick={() => void loadData(true)} aria-label="Refresh dashboard" title="Refresh">
          <RefreshCw size={17} className={refreshing ? "md-spin" : ""} />
        </button>
        {activePage === "purchase-orders" && (
          <button className="md-primary-button" type="button" onClick={() => setShowOrderModal(true)}>
            <Plus size={17} /> New purchase order
          </button>
        )}
      </div>
    </div>
  );

  const renderOverview = () => (
    <>
      <div className="md-metric-grid">
        <MetricCard icon={<Package size={19} />} label="Open purchase orders" value={String(openOrders.length)} note="Orders not yet closed" tone="orange" />
        <MetricCard icon={<Activity size={19} />} label="Pieces on open orders" value={totalPieces.toLocaleString()} note="Across active purchase orders" tone="blue" />
        <MetricCard icon={<Truck size={19} />} label="Booking requests" value={String(bookingRequests)} note="Awaiting freight coordination" tone="green" />
        <MetricCard icon={<FileCheck2 size={19} />} label="Documents to review" value={String(pendingDocuments)} note="Not yet marked verified" tone="amber" />
      </div>

      <div className="md-content-grid">
        <section className="md-panel md-panel--large">
          <div className="md-panel-heading">
            <div>
              <h2>Orders needing attention</h2>
              <p>Upcoming ex-factory deadlines and open orders.</p>
            </div>
            <button className="md-link-button" type="button" onClick={() => changePage("purchase-orders")}>View all <ArrowRight size={14} /></button>
          </div>
          {dueSoon.length === 0 ? (
            <EmptyState icon={<CalendarDays size={21} />} title="No orders due in the next 7 days" detail="New and upcoming purchase orders will appear here." />
          ) : (
            <div className="md-table-wrap">
              <table className="md-table">
                <thead><tr><th>PO number</th><th>Buyer</th><th>Quantity</th><th>Ex-factory</th><th>Status</th></tr></thead>
                <tbody>
                  {dueSoon.slice(0, 5).map((order) => (
                    <tr key={order.id}>
                      <td className="md-strong-cell">{order.po_number}</td>
                      <td>{buyerNameById.get(order.buyer_id) ?? "Unknown buyer"}</td>
                      <td>{Number(order.quantity).toLocaleString()}</td>
                      <td>{formatDate(order.ex_factory_date)}</td>
                      <td><StatusPill value={order.status} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="md-panel">
          <div className="md-panel-heading">
            <div><h2>Shipment pipeline</h2><p>Latest logistics updates.</p></div>
            <button className="md-link-button" type="button" onClick={() => changePage("shipments")}>View all <ArrowRight size={14} /></button>
          </div>
          {shipments.length === 0 ? (
            <EmptyState icon={<Truck size={21} />} title="No shipment records yet" detail="A booking request appears here after an order is marked ready." />
          ) : (
            <div className="md-compact-list">
              {shipments.slice(0, 5).map((shipment) => {
                const order = orderById.get(shipment.po_id);
                return (
                  <div className="md-compact-row" key={shipment.id}>
                    <div className="md-compact-icon"><Ship size={17} /></div>
                    <div className="md-compact-copy">
                      <strong>{order?.po_number ?? "Unlinked shipment"}</strong>
                      <span>{shipment.booking_ref || "Booking reference pending"}</span>
                    </div>
                    <StatusPill value={shipment.status} />
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>

      <section className="md-panel md-process-panel">
        <div className="md-panel-heading">
          <div><h2>Your order-to-delivery workflow</h2><p>Key activities managed from the Merchandiser workspace.</p></div>
        </div>
        <div className="md-workflow">
          <WorkflowStep icon={<ClipboardIcon />} title="Purchase order" detail="Create buyer order" />
          <WorkflowStep icon={<Package size={18} />} title="Production" detail="Monitor progress" />
          <WorkflowStep icon={<CheckCircle2 size={18} />} title="Readiness" detail="Confirm packed order" />
          <WorkflowStep icon={<Plane size={18} />} title="Freight booking" detail="Coordinate transport" />
          <WorkflowStep icon={<FileCheck2 size={18} />} title="Customs & delivery" detail="Track final status" />
        </div>
      </section>
    </>
  );

  const renderPurchaseOrders = () => (
    <section className="md-panel">
      <div className="md-panel-heading md-panel-heading--table">
        <div><h2>Purchase order register</h2><p>Create and track orders received from buyers.</p></div>
        <div className="md-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search PO, buyer or status" /></div>
      </div>
      {buyers.length === 0 && !loading && (
        <div className="md-inline-note"><AlertCircle size={16} /> No buyer records were found. Ask an administrator to add buyers before creating a purchase order.</div>
      )}
      <div className="md-table-wrap">
        <table className="md-table">
          <thead><tr><th>PO number</th><th>Buyer</th><th>Order quantity</th><th>Ex-factory date</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            {filteredOrders.map((order) => (
              <tr key={order.id}>
                <td className="md-strong-cell">{order.po_number}</td>
                <td>{buyerNameById.get(order.buyer_id) ?? "Unknown buyer"}</td>
                <td>{Number(order.quantity).toLocaleString()} pcs</td>
                <td>{formatDate(order.ex_factory_date)}</td>
                <td><StatusPill value={order.status} /></td>
                <td>
                  {normalizedStatus(order.status) === "in production" ? (
                    <button className="md-small-button" type="button" onClick={() => void handleMarkReady(order)} disabled={markingReadyId === order.id}>
                      {markingReadyId === order.id ? "Updating..." : "Mark ready"}
                    </button>
                  ) : <span className="md-muted">{normalizedStatus(order.status) === "submitted" ? "Awaiting confirmation" : normalizedStatus(order.status) === "confirmed" ? "Awaiting production" : "—"}</span>}
                </td>
              </tr>
            ))}
            {!loading && filteredOrders.length === 0 && <tr><td colSpan={6}><EmptyState icon={<Package size={20} />} title="No purchase orders found" detail="Create a new PO or change your search." /></td></tr>}
          </tbody>
        </table>
      </div>
      <div className="md-table-footnote">Mark an order ready only after production, quality checks and packing have been confirmed.</div>
    </section>
  );

  const renderShipments = () => (
    <section className="md-panel">
      <div className="md-panel-heading md-panel-heading--table">
        <div><h2>Shipment register</h2><p>Freight booking, transportation and delivery updates.</p></div>
        <div className="md-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search PO or booking reference" /></div>
      </div>
      <div className="md-table-wrap">
        <table className="md-table">
          <thead><tr><th>PO number</th><th>Buyer</th><th>Booking reference</th><th>ETD</th><th>Bill of Lading</th><th>Shipment status</th></tr></thead>
          <tbody>
            {filteredShipments.map((shipment) => {
              const order = orderById.get(shipment.po_id);
              return (
                <tr key={shipment.id}>
                  <td className="md-strong-cell">{order?.po_number ?? "—"}</td>
                  <td>{order ? buyerNameById.get(order.buyer_id) ?? "Unknown buyer" : "—"}</td>
                  <td>{shipment.booking_ref || <span className="md-muted">Awaiting forwarder</span>}</td>
                  <td>{formatDate(shipment.etd)}</td>
                  <td>{shipment.bl_number || <span className="md-muted">Not issued</span>}</td>
                  <td><StatusPill value={shipment.status} /></td>
                </tr>
              );
            })}
            {!loading && filteredShipments.length === 0 && <tr><td colSpan={6}><EmptyState icon={<Truck size={20} />} title="No shipment records found" detail="Shipment records appear after a purchase order is marked ready for freight booking." /></td></tr>}
          </tbody>
        </table>
      </div>
      <div className="md-info-banner"><Plane size={17} /><span>The assigned freight forwarder should update the transport mode, booking reference, estimated departure and shipment milestones from their own authorized workspace.</span></div>
    </section>
  );

  const renderDocuments = () => (
    <section className="md-panel">
      <div className="md-panel-heading md-panel-heading--table">
        <div><h2>Export document checklist</h2><p>Review required documents for each shipment.</p></div>
        <div className="md-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search document, PO or status" /></div>
      </div>
      <div className="md-table-wrap">
        <table className="md-table">
          <thead><tr><th>Document</th><th>PO number</th><th>Due date</th><th>File</th><th>Status</th></tr></thead>
          <tbody>
            {filteredDocuments.map((document) => {
              const shipment = shipments.find((item) => item.id === document.shipment_id);
              const order = shipment ? orderById.get(shipment.po_id) : undefined;
              return (
                <tr key={document.id}>
                  <td className="md-strong-cell">{DOC_LABELS[document.doc_type] ?? document.doc_type}</td>
                  <td>{order?.po_number ?? "—"}</td>
                  <td>{formatDate(document.due_date)}</td>
                  <td>{document.file_path ? <span className="md-file-indicator"><FileText size={15} /> Attached</span> : <span className="md-muted">Not attached</span>}</td>
                  <td><StatusPill value={document.status} /></td>
                </tr>
              );
            })}
            {!loading && filteredDocuments.length === 0 && <tr><td colSpan={5}><EmptyState icon={<FileText size={20} />} title="No shipment documents found" detail="Document checklist entries will appear when they are created for a shipment." /></td></tr>}
          </tbody>
        </table>
      </div>
      <div className="md-info-banner"><CircleHelp size={17} /><span>This page currently displays document metadata and verification status. File upload requires a configured private Supabase Storage bucket and matching access policies.</span></div>
    </section>
  );

  const currentName = userName?.trim() || userEmail.split("@")[0] || "Merchandiser";

  return (
    <div className="md-app-shell">
      <header className="md-topbar">
        <div className="md-topbar-brand">
          <div className="md-brand-mark"><Building2 size={19} /></div>
          <div><strong>RMGFLOW</strong><span>MERCHANDISER WORKSPACE</span></div>
        </div>

        <button className="md-mobile-menu-button" type="button" onClick={() => setMobileMenuOpen((value) => !value)} aria-label="Toggle navigation">
          {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
        </button>

        <nav className={`md-main-nav ${mobileMenuOpen ? "is-open" : ""}`} aria-label="Main navigation">
          <div className="md-nav-group">
            <button className={`md-nav-trigger ${["overview", "purchase-orders"].includes(activePage) ? "is-active" : ""}`} type="button" onClick={() => setOpenMenu(openMenu === "control" ? null : "control")}>
              <LayoutDashboard size={16} /> Control <ChevronDown size={14} />
            </button>
            {openMenu === "control" && <div className="md-nav-dropdown">
              <button type="button" onClick={() => changePage("overview")}>Overview</button>
              <button type="button" onClick={() => changePage("purchase-orders")}>Purchase Orders</button>
            </div>}
          </div>
          <div className="md-nav-group">
            <button className={`md-nav-trigger ${["shipments", "documents"].includes(activePage) ? "is-active" : ""}`} type="button" onClick={() => setOpenMenu(openMenu === "logistics" ? null : "logistics")}>
              <Truck size={16} /> Logistics <ChevronDown size={14} />
            </button>
            {openMenu === "logistics" && <div className="md-nav-dropdown">
              <button type="button" onClick={() => changePage("shipments")}>Shipments</button>
              <button type="button" onClick={() => changePage("documents")}>Documents</button>
            </div>}
          </div>
        </nav>

        <div className="md-topbar-user">
          <span className="md-user-email">{userEmail}</span>
          <div className="md-nav-group">
            <button className="md-avatar-button" type="button" onClick={() => setOpenMenu(openMenu === "profile" ? null : "profile")} aria-label="Open account menu">
              <UserRound size={18} />
            </button>
            {openMenu === "profile" && <div className="md-nav-dropdown md-profile-dropdown">
              <div className="md-profile-summary"><strong>{currentName}</strong><span>Merchandiser</span><small>{userEmail}</small></div>
              <button type="button" onClick={onLogout}><LogOut size={15} /> Sign out</button>
            </div>}
          </div>
        </div>
      </header>

      <main className="md-main-content">
        <div className="md-content-topline">
          <div className="md-breadcrumb">RMGFlow <span>/</span> Merchandiser <span>/</span> {PAGE_TITLES[activePage].title}</div>
          <div className="md-live-indicator"><span /> LIVE WORKSPACE</div>
        </div>

        {renderPageTitle()}

        {pageError && <div className="md-alert md-alert--error"><AlertCircle size={17} /> <span>{pageError}</span><button type="button" onClick={() => setPageError("")} aria-label="Dismiss"><X size={15} /></button></div>}
        {successMessage && <div className="md-alert md-alert--success"><CheckCircle2 size={17} /> <span>{successMessage}</span><button type="button" onClick={() => setSuccessMessage("")} aria-label="Dismiss"><X size={15} /></button></div>}
        {dbErrors.length > 0 && (
          <div className="md-alert md-alert--warning">
            <AlertCircle size={17} />
            <div><strong>Some database data could not be loaded.</strong><span>{dbErrors.join(" | ")}</span><small>Confirm that the project tables, column names and Row Level Security policies are configured for the merchandiser role.</small></div>
          </div>
        )}

        {loading ? (
          <div className="md-loading"><RefreshCw size={20} className="md-spin" /> Loading your orders and shipment information...</div>
        ) : (
          <>
            {activePage === "overview" && renderOverview()}
            {activePage === "purchase-orders" && renderPurchaseOrders()}
            {activePage === "shipments" && renderShipments()}
            {activePage === "documents" && renderDocuments()}
          </>
        )}

        <footer className="md-footer"><span>RMGFLOW · GARMENT PRODUCTION &amp; EXPORT CONTROL</span><span>Merchandiser access</span></footer>
      </main>

      {showOrderModal && (
        <div className="md-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowOrderModal(false); }}>
          <section className="md-modal" role="dialog" aria-modal="true" aria-labelledby="md-new-po-title">
            <div className="md-modal-heading">
              <div><span className="md-eyebrow">BUYER ORDER ENTRY</span><h2 id="md-new-po-title">Create purchase order</h2><p>Enter the buyer order details and submit them for factory confirmation.</p></div>
              <button className="md-icon-button" type="button" onClick={() => setShowOrderModal(false)} aria-label="Close"><X size={18} /></button>
            </div>
            <form className="md-order-form" onSubmit={handleCreateOrder}>
              <label>PO NUMBER<input value={form.po_number} onChange={(event) => setForm({ ...form, po_number: event.target.value })} placeholder="e.g. PO-2026-001" required /></label>
              <label>BUYER<select value={form.buyer_id} onChange={(event) => setForm({ ...form, buyer_id: event.target.value })} required><option value="">Select buyer</option>{buyers.map((buyer) => <option key={buyer.id} value={buyer.id}>{buyer.name}</option>)}</select></label>
              <label>STYLE NUMBER<input value={form.style_no} onChange={(event) => setForm({ ...form, style_no: event.target.value })} placeholder="e.g. POLO-CLASSIC-01" required /></label>
              <div className="md-form-row">
                <label>ORDER QUANTITY<input type="number" min="1" step="1" value={form.quantity} onChange={(event) => setForm({ ...form, quantity: event.target.value })} placeholder="1000" required /></label>
                <label>STYLE SMV<input type="number" min="0.01" step="0.01" value={form.smv} onChange={(event) => setForm({ ...form, smv: event.target.value })} placeholder="12.5" required /></label>
              </div>
              <label>EX-FACTORY / REQUIRED DATE<input type="date" value={form.ex_factory_date} onChange={(event) => setForm({ ...form, ex_factory_date: event.target.value })} required /></label>
              <div className="md-modal-note"><AlertCircle size={15} /> The buyer must already exist in the Buyers master-data table. Submitting creates a PO in Submitted status; a Production Manager or Admin must confirm it before production begins.</div>
              <div className="md-modal-actions"><button className="md-secondary-button" type="button" onClick={() => setShowOrderModal(false)}>Cancel</button><button className="md-primary-button" type="submit" disabled={savingOrder || buyers.length === 0}>{savingOrder ? "Submitting..." : "Submit purchase order"}<ArrowRight size={16} /></button></div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}

function MetricCard({ icon, label, value, note, tone }: { icon: ReactNode; label: string; value: string; note: string; tone: string }) {
  return (
    <article className="md-metric-card">
      <div className={`md-metric-icon md-metric-icon--${tone}`}>{icon}</div>
      <div className="md-metric-label">{label}</div>
      <div className="md-metric-value">{value}</div>
      <div className="md-metric-note">{note}</div>
    </article>
  );
}

function EmptyState({ icon, title, detail }: { icon: ReactNode; title: string; detail: string }) {
  return <div className="md-empty-state"><div>{icon}</div><strong>{title}</strong><span>{detail}</span></div>;
}

function WorkflowStep({ icon, title, detail }: { icon: ReactNode; title: string; detail: string }) {
  return <div className="md-workflow-step"><div className="md-workflow-icon">{icon}</div><strong>{title}</strong><span>{detail}</span></div>;
}

function ClipboardIcon() {
  return <FileText size={18} />;
}

export default MerchandiserDashboard;
