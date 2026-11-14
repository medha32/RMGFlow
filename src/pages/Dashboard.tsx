import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ChevronDown,
  UserRound,
  User,
  Settings,
  LogOut,
  Sun,
  Moon,
} from "lucide-react";

import { supabase } from "../lib/supabase";

import {
  formatShortDhakaDate,
  getDhakaDateKey,
  getRecentDhakaDateKeys,
  type ProductionRecord,
} from "../lib/production";

import Production from "./Production";
import "./Dashboard.css";

type DashboardPage =
  | "overview"
  | "production"
  | "quality"
  | "workforce"
  | "shipments"
  | "export"
  | "inventory"
  | "downtime";

type DashboardProps = {
  userEmail: string;
  userRole: string;
  onLogout: () => void;
};

type OpenMenu = "control" | "logistics" | "profile" | null;
type ProfileModal = "account" | "settings" | null;
type ThemeMode = "dark" | "light";

type NavigationItem = {
  id: DashboardPage;
  label: string;
};

const controlItems: NavigationItem[] = [
  { id: "overview", label: "Overview" },
  { id: "production", label: "Production" },
  { id: "quality", label: "Quality" },
  { id: "workforce", label: "Workforce" },
];

const logisticsItems: NavigationItem[] = [
  { id: "shipments", label: "Shipments" },
  { id: "export", label: "C&F / Export" },
  { id: "inventory", label: "Inventory" },
  { id: "downtime", label: "Downtime" },
];

function getInitialTheme(): ThemeMode {
  if (typeof window === "undefined") return "dark";

  try {
    return window.localStorage.getItem("rmgflow-theme") === "light"
      ? "light"
      : "dark";
  } catch {
    return "dark";
  }
}

function Dashboard({ userEmail, onLogout, }: DashboardProps) {
  const [activePage, setActivePage] = useState<DashboardPage>("overview");
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [activeModal, setActiveModal] = useState<ProfileModal>(null);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);

  const [records, setRecords] = useState<ProductionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Apply the selected theme and remember it between visits.
  useEffect(() => {
    document.documentElement.dataset.theme = theme;

    try {
      window.localStorage.setItem("rmgflow-theme", theme);
    } catch {
      // The theme still works for this session if storage is unavailable.
    }
  }, [theme]);

  // Close dropdowns and dialogs using Escape.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpenMenu(null);
        setActiveModal(null);
      }
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  // Navigate to a page and close the dropdown.
  const selectPage = (page: DashboardPage) => {
    setActivePage(page);
    setOpenMenu(null);
  };

  // Fetch Supabase production data.
  const fetchDashboardData = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const { data, error: fetchError } = await supabase
        .from("production_records")
        .select("*")
        .order("production_date", { ascending: false })
        .order("created_at", { ascending: false });

      if (fetchError) throw fetchError;

      setRecords((data ?? []) as ProductionRecord[]);
    } catch (err) {
      console.error("Dashboard data error:", err);

      setError(
        err instanceof Error
          ? err.message
          : "Unable to load production records."
      );

      setRecords([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // Initial data fetch and realtime subscription.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void fetchDashboardData();

    const channel = supabase
      .channel("rmgflow-dashboard")
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "production_records",
        },
        () => void fetchDashboardData()
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [fetchDashboardData]);

  // Bangladesh date.
  const today = getDhakaDateKey();

  const todayRecords = useMemo(
    () => records.filter((record) => record.production_date === today),
    [records, today]
  );

  const todayTarget = todayRecords.reduce(
    (total, record) => total + Number(record.target_quantity || 0),
    0
  );

  const todayOutput = todayRecords.reduce(
    (total, record) => total + Number(record.actual_quantity || 0),
    0
  );

  const targetAchievement =
    todayTarget > 0
      ? `${((todayOutput / todayTarget) * 100).toFixed(1)}%`
      : "—";

  const activeLines = new Set(
    todayRecords
      .filter((record) => ["RUNNING", "WARNING"].includes(record.status))
      .map((record) => record.line)
  ).size;

  // Seven-day production chart.
  const dailyData = useMemo(() => {
    return getRecentDhakaDateKeys(7).map((date) => {
      const dayRecords = records.filter(
        (record) => record.production_date === date
      );

      return {
        date,
        actual: dayRecords.reduce(
          (total, record) => total + Number(record.actual_quantity || 0),
          0
        ),
      };
    });
  }, [records]);

  const maxDailyOutput = Math.max(
    1,
    ...dailyData.map((item) => item.actual)
  );

  // Group production by purchase order.
  const orders = useMemo(() => {
    const grouped = new Map<
      string,
      {
        po: string;
        style: string;
        line: string;
        target: number;
        actual: number;
      }
    >();

    records.forEach((record) => {
      if (!record.po_number) return;

      const existing = grouped.get(record.po_number);

      if (existing) {
        existing.target += Number(record.target_quantity || 0);
        existing.actual += Number(record.actual_quantity || 0);
      } else {
        grouped.set(record.po_number, {
          po: record.po_number,
          style: record.style || "—",
          line: record.line,
          target: Number(record.target_quantity || 0),
          actual: Number(record.actual_quantity || 0),
        });
      }
    });

    return Array.from(grouped.values())
      .map((order) => ({
        ...order,
        progress:
          order.target > 0
            ? Math.min(
                100,
                Math.round((order.actual / order.target) * 100)
              )
            : 0,
      }))
      .sort((a, b) => a.po.localeCompare(b.po))
      .slice(0, 5);
  }, [records]);

  // Module placeholder.
  const renderPlaceholder = (label: string) => (
    <section className="dashboard-card module-placeholder">
      <span className="section-code">// MODULE NOT CONNECTED YET</span>

      <h2>{label}</h2>

      <p>
        The {label.toLowerCase()} module is planned for a future RMGFlow
        development increment. Its database functionality has not been
        implemented yet.
      </p>

      <button
        type="button"
        className="refresh-button"
        onClick={() => selectPage("overview")}
      >
        BACK TO OVERVIEW
      </button>
    </section>
  );

  const isControlActive = controlItems.some(
    (item) => item.id === activePage
  );
  const isLogisticsActive = logisticsItems.some(
    (item) => item.id === activePage
  );

  return (
    <div className="dashboard-page">
      {/* TOP HEADER */}
      <header className="dashboard-topbar">
        {/* BRAND */}
        <div className="dashboard-brand">
          <span className="dashboard-brand-dot" />

          <div>
            <strong>RMGFLOW</strong>
            <span>PRODUCTION &amp; EXPORT CONTROL</span>
          </div>
        </div>

        {/* EMAIL, CONTROL, LOGISTICS, AND PROFILE ICON */}
        <div className="header-profile">
         
          {/* CONTROL AND LOGISTICS MENUS */}
          <nav className="top-navigation" aria-label="Main navigation">
            {/* CONTROL MENU */}
            <div className="top-nav-item">
              <button
                type="button"
                className={`top-nav-button ${
                  isControlActive ? "active" : ""
                } ${openMenu === "control" ? "menu-open" : ""}`}
                onClick={() =>
                  setOpenMenu(openMenu === "control" ? null : "control")
                }
                aria-expanded={openMenu === "control"}
                aria-haspopup="true"
              >
                CONTROL
                <ChevronDown size={15} />
              </button>

              {openMenu === "control" && (
                <div className="top-dropdown">
                  <span className="dropdown-heading">CONTROL CENTER</span>

                  {controlItems.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      className={
                        activePage === item.id
                          ? "dropdown-option selected"
                          : "dropdown-option"
                      }
                      onClick={() => selectPage(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* LOGISTICS MENU */}
            <div className="top-nav-item">
              <button
                type="button"
                className={`top-nav-button ${
                  isLogisticsActive ? "active" : ""
                } ${openMenu === "logistics" ? "menu-open" : ""}`}
                onClick={() =>
                  setOpenMenu(openMenu === "logistics" ? null : "logistics")
                }
                aria-expanded={openMenu === "logistics"}
                aria-haspopup="true"
              >
                LOGISTICS
                <ChevronDown size={15} />
              </button>

              {openMenu === "logistics" && (
                <div className="top-dropdown">
                  <span className="dropdown-heading">LOGISTICS CENTER</span>

                  {logisticsItems.map((item) => (
                    <button
                      type="button"
                      key={item.id}
                      className={
                        activePage === item.id
                          ? "dropdown-option selected"
                          : "dropdown-option"
                      }
                      onClick={() => selectPage(item.id)}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
             <span className="header-user-email" title={userEmail}>
            {userEmail}
          </span>

          </nav>

          {/* PROFILE ICON AND DROPDOWN */}
          <div className="profile-menu-container">
            <button
              type="button"
              className={`profile-icon-button ${
                openMenu === "profile" ? "menu-open" : ""
              }`}
              aria-label="Open account menu"
              aria-expanded={openMenu === "profile"}
              aria-haspopup="true"
              onClick={() =>
                setOpenMenu(openMenu === "profile" ? null : "profile")
              }
            >
              <UserRound size={20} />
            </button>

            {openMenu === "profile" && (
              <div className="profile-dropdown">
                <div className="profile-dropdown-header">
                  <span>ACCOUNT MENU</span>
                  <strong>{userEmail}</strong>
                </div>

                {/* ONE-BUTTON DARK/LIGHT THEME TOGGLE */}
                <button
                  type="button"
                  className="theme-toggle"
                  onClick={() =>
                    setTheme((current) =>
                      current === "dark" ? "light" : "dark"
                    )
                  }
                  aria-label={`Switch to ${
                    theme === "dark" ? "light" : "dark"
                  } mode`}
                >
                  {theme === "dark" ? (
                    <Sun size={16} />
                  ) : (
                    <Moon size={16} />
                  )}
                  <span>
                    {theme === "dark" ? "LIGHT MODE" : "DARK MODE"}
                  </span>
                </button>

                <div className="profile-dropdown-divider" />

                {/* ACCOUNT */}
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    setActiveModal("account");
                  }}
                >
                  <User size={16} />
                  ACCOUNT
                </button>

                {/* SETTINGS */}
                <button
                  type="button"
                  onClick={() => {
                    setOpenMenu(null);
                    setActiveModal("settings");
                  }}
                >
                  <Settings size={16} />
                  SETTINGS
                </button>

                <div className="profile-dropdown-divider" />

                {/* SIGN OUT */}
                <button
                  type="button"
                  className="profile-signout"
                  onClick={() => {
                    setOpenMenu(null);
                    onLogout();
                  }}
                >
                  <LogOut size={16} />
                  SIGN OUT
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* MAIN CONTENT */}
      <main className="dashboard-content">
        {activePage === "production" ? (
          <Production />
        ) : activePage !== "overview" ? (
          renderPlaceholder(
            [...controlItems, ...logisticsItems].find(
              (item) => item.id === activePage
            )?.label ?? "Module"
          )
        ) : (
          <>
            {/* PAGE HEADING */}
            <div className="page-heading">
              <div>
                
                <h1>Operations Control Center</h1>
                <p>
                  Production overview based on saved production records.
                </p>
              </div>

              <div className="dashboard-heading-actions">
                <span className="live-indicator">
                  <span />
                  {error ? "CONNECTION ERROR" : "DATABASE DATA"}
                </span>

                <button
                  type="button"
                  className="refresh-button"
                  onClick={() => void fetchDashboardData()}
                  disabled={loading}
                >
                  {loading ? "LOADING..." : "REFRESH"}
                </button>
              </div>
            </div>

            {/* ERROR */}
            {error && (
              <div className="dashboard-error" role="alert">
                Supabase error: {error}
              </div>
            )}

            {/* KPIs */}
            <section className="kpi-grid">
              <div className="kpi-card">
                <span className="kpi-label">
                  TODAY'S TARGET ACHIEVEMENT
                </span>
                <strong>{loading ? "…" : targetAchievement}</strong>
                <small>Actual output ÷ target</small>
              </div>

              <div className="kpi-card">
                <span className="kpi-label">DHU</span>
                <strong>—</strong>
                <small>Requires QC defect records</small>
              </div>

              <div className="kpi-card">
                <span className="kpi-label">OTIF</span>
                <strong>—</strong>
                <small>Requires shipment records</small>
              </div>

              <div className="kpi-card">
                <span className="kpi-label">ACTIVE LINES TODAY</span>
                <strong>
                  {loading ? "…" : String(activeLines).padStart(2, "0")}
                </strong>
                <small>{todayRecords.length} production records today</small>
              </div>
            </section>

            {/* CHART AND ORDERS */}
            <section className="dashboard-grid">
              <div className="dashboard-card production-card">
                <div className="card-header">
                  <h2>Daily Output · Last 7 Days</h2>
                  <span className="card-status">SUPABASE</span>
                </div>

                <div className="chart-placeholder">
                  {loading ? (
                    <p className="dashboard-empty">
                      Loading production data...
                    </p>
                  ) : (
                    <div className="chart-bars">
                      {dailyData.map((item) => (
                        <span
                          key={item.date}
                          title={`${item.date}: ${item.actual.toLocaleString()} pieces`}
                          style={{
                            height:
                              item.actual > 0
                                ? `${Math.max(
                                    4,
                                    (item.actual / maxDailyOutput) * 100
                                  )}%`
                                : "0%",
                          }}
                        />
                      ))}
                    </div>
                  )}

                  <div className="chart-labels">
                    {dailyData.map((item) => (
                      <span key={item.date}>
                        {formatShortDhakaDate(item.date)}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="dashboard-card">
                <div className="card-header">
                  <h2>Production Status by PO</h2>
                  <span>{orders.length} ORDERS</span>
                </div>

                {loading ? (
                  <p className="dashboard-empty">
                    Loading purchase orders...
                  </p>
                ) : orders.length === 0 ? (
                  <p className="dashboard-empty">
                    No PO data yet. Add a PO number to a production record.
                  </p>
                ) : (
                  <div className="order-list">
                    {orders.map((order) => (
                      <div className="order-row" key={order.po}>
                        <div>
                          <strong>{order.po}</strong>
                          <span>
                            {order.style} / {order.line}
                          </span>
                        </div>

                        <div
                          className="progress"
                          title={`${order.actual} of ${order.target} pieces`}
                        >
                          <span
                            style={{ width: `${order.progress}%` }}
                          />
                        </div>

                        <strong>{order.progress}%</strong>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* SHIPMENT PREVIEW */}
            <section className="dashboard-card export-card module-placeholder">
              <div className="card-header">
                <h2>Production → Shipment</h2>
                <span>INCREMENT 3C</span>
              </div>

              <p>
                Shipment counts and export status will appear here after the
                shipments and shipment_documents tables are implemented.
              </p>
            </section>
          </>
        )}
      </main>

      {/* ACCOUNT AND SETTINGS MODALS */}
      {activeModal && (
        <div
          className="profile-modal-overlay"
          onClick={() => setActiveModal(null)}
        >
          <section
            className="profile-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="profile-modal-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="profile-modal-header">
              <div>
                <span className="section-code">// USER PROFILE</span>
                <h2 id="profile-modal-title">
                  {activeModal === "account" ? "Account" : "Settings"}
                </h2>
              </div>

              <button
                type="button"
                className="profile-modal-close"
                onClick={() => setActiveModal(null)}
                aria-label="Close"
              >
                ×
              </button>
            </div>

            {activeModal === "account" ? (
              <div className="account-details">
                <div className="account-avatar">
                  <UserRound size={30} />
                </div>

                <span>REGISTERED EMAIL</span>
                <strong>{userEmail}</strong>

                <p>
                  You are currently signed in to RMGFlow. Your account is
                  authenticated through Supabase.
                </p>
              </div>
            ) : (
              <div className="settings-details">
                <Settings size={32} />
                <h3>Application Settings</h3>
                <p>
                  Account preferences and application settings will be added
                  in a future development increment.
                </p>
              
              </div>
            )}

            <div className="profile-modal-actions">
              <button
                type="button"
                onClick={() => setActiveModal(null)}
              >
                CLOSE
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

export default Dashboard;
