import {
  useEffect,
  useState,
  type FormEvent,
} from "react";
import {
  Activity,
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Factory,
  LockKeyhole,
  Mail,
  Package,
  ScanLine,
  ShieldCheck,
  Truck,
  UserRound,
  Users,
} from "lucide-react";
import type { Session } from "@supabase/supabase-js";

import { supabase } from "./lib/supabase";
import { DEMO_ACCOUNT_EMAILS } from "./demoAccountEmails";
import Dashboard from "./pages/Dashboard";
import MerchandiserDashboard from "./pages/MerchandiserDashboard";
import AdminDashboard from "./pages/AdminDashboard";
import SupervisorDashboard from "./pages/SupervisorDashboard";
import OperatorDashboard from "./pages/OperatorDashboard";
import QCInspectorDashboard from "./pages/QCInspectorDashboard";
import CFandDashboard from "./pages/CFandDashboard";
import HRPayrollDashboard from "./pages/HRPayrollDashboard";
import ProductionManagerDashboard from "./pages/ProductionManagerDashboard";
import FreightForwarderDashboard from "./pages/FreightForwarderDashboard";
import CustomsAuthorityDashboard from "./pages/CustomsAuthorityDashboard";
import "./App.css";

/**
 * Roles that can be requested during public registration.
 * Admin accounts must be created/approved separately by an authorized admin.
 */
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

type Profile = {
  id: string;
  full_name: string | null;
  requested_role: string | null;
  role: string;
  is_active: boolean;
  approval_status: string;
};

const ROLE_OPTIONS: Array<{ value: Exclude<AppRole, "admin">; label: string }> = [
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

// Local-only quick access to the 300 accounts created by scripts/seed-demo-accounts.mjs.
// This helper is shown only while running Vite in development mode.
const DEMO_ACCOUNT_GROUPS = [
  { value: "supervisor", label: "Supervisor", accountPrefix: "SUP", passwordCode: "SUP", count: 20 },
  { value: "operator", label: "Operator / Worker", accountPrefix: "WRK", passwordCode: "WRK", count: 270 },
  { value: "production_manager", label: "Production Manager", accountPrefix: "PM", passwordCode: "PM", count: 3 },
  { value: "qc_inspector", label: "QC Inspector", accountPrefix: "QC", passwordCode: "QC", count: 2 },
  { value: "merchandiser", label: "Merchandiser", accountPrefix: "MER", passwordCode: "MER", count: 2 },
  { value: "hr", label: "HR / Payroll", accountPrefix: "HR", passwordCode: "HR", count: 1 },
  { value: "freight_forwarder", label: "Freight Forwarder", accountPrefix: "FF", passwordCode: "FF", count: 1 },
  { value: "c_and_f_agent", label: "C&F Agent", accountPrefix: "CF", passwordCode: "CF", count: 1 },
  { value: "customs_authority", label: "Customs Authority (Demo)", accountPrefix: "CUS", passwordCode: "CUS", count: 1 },
] as const;

const FLOW_STEPS = [
  {
    code: "ORD",
    title: "ORDER MANAGEMENT",
    description: "Purchase orders and buyer requirements",
    status: "ORDER",
    tone: "green",
    Icon: Package,
  },
  {
    code: "PRD",
    title: "PRODUCTION TRACKING",
    description: "QR bundles, operations and hourly output",
    status: "FACTORY",
    tone: "orange",
    Icon: Factory,
  },
  {
    code: "QLT",
    title: "QUALITY CONTROL",
    description: "Defect recording, DHU and RFT",
    status: "INSPECTION",
    tone: "blue",
    Icon: ShieldCheck,
  },
  {
    code: "WRK",
    title: "WORKFORCE",
    description: "Worker skills and incentive records",
    status: "PEOPLE",
    tone: "green",
    Icon: Users,
  },
  {
    code: "LOG",
    title: "EXPORT LOGISTICS",
    description: "Freight booking and customs updates",
    status: "LOGISTICS",
    tone: "orange",
    Icon: Truck,
  },
  {
    code: "DLV",
    title: "FINAL DELIVERY",
    description: "Shipment confirmation and OTIF",
    status: "DELIVERY",
    tone: "blue",
    Icon: CheckCircle2,
  },
];

function isKnownRole(value: string): value is AppRole {
  return Object.prototype.hasOwnProperty.call(ROLE_LABELS, value);
}
function getAuthRedirectUrl(): string {
  const productionUrl = import.meta.env.VITE_APP_URL?.trim();

  const redirectBase = import.meta.env.DEV
    ? window.location.origin
    : productionUrl || window.location.origin;

  return new URL("/", redirectBase).toString();
}

const EMAIL_ADDRESS_PATTERN = /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/;

const COMMON_EMAIL_DOMAIN_TYPOS: Record<string, string> = {
  "gmial.com": "gmail.com",
  "gmai.com": "gmail.com",
  "gamil.com": "gmail.com",
  "gmail.con": "gmail.com",
  "gmail.coom": "gmail.com",
  "yaho.com": "yahoo.com",
  "yahooo.com": "yahoo.com",
  "hotnail.com": "hotmail.com",
  "outlok.com": "outlook.com",
};

function getEmailValidationMessage(value: string): string | null {
  const normalized = value.trim().toLowerCase();

  if (!normalized || !EMAIL_ADDRESS_PATTERN.test(normalized)) {
    return "Enter a valid email address, for example name@example.com.";
  }

  const domain = normalized.split("@")[1];
  const suggestedDomain = COMMON_EMAIL_DOMAIN_TYPOS[domain];

  if (suggestedDomain) {
    return `Check the email domain. Did you mean @${suggestedDomain}?`;
  }

  return null;
}
function App() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [selectedRole, setSelectedRole] =
    useState<Exclude<AppRole, "admin">>("supervisor");

  const [showPassword, setShowPassword] = useState(false);
  const [isRegistering, setIsRegistering] = useState(false);
  const [isRecoveryMode, setIsRecoveryMode] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [demoRole, setDemoRole] = useState<string>("supervisor");
  const [demoAccountNumber, setDemoAccountNumber] = useState("1");

  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [profileError, setProfileError] = useState("");

  // Restore an existing session and listen for sign-in, sign-out and recovery events.
  useEffect(() => {
    let mounted = true;

    const loadSession = async () => {
      const { data, error: sessionError } = await supabase.auth.getSession();

      if (!mounted) return;

      if (sessionError) {
        setError(sessionError.message);
      }

      setSession(data.session);
      setAuthReady(true);
    };

    void loadSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      setError("");

      if (event === "PASSWORD_RECOVERY") {
  setIsRegistering(false);
  setIsRecoveryMode(true);
  setNewPassword("");
  setConfirmPassword("");
  setError("");
  setNotice("Choose a new password for your account.");
}
      if (event === "SIGNED_OUT") {
        setProfile(null);
        setIsRecoveryMode(false);
        setNewPassword("");
        setConfirmPassword("");
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Load the approved role from the protected profiles table for the signed-in user.
  useEffect(() => {
    if (!authReady) return;

    if (!session?.user.id) {
      // Initial state and the SIGNED_OUT auth event already clear profile data.
      return;
    }

    let cancelled = false;

    const loadProfile = async () => {
      setProfileLoading(true);
      setProfileError("");

      const { data, error: queryError } = await supabase
        .from("profiles")
        .select("id, full_name, requested_role, role, is_active, approval_status")
        .eq("id", session.user.id)
        .maybeSingle();

      if (cancelled) return;

      if (queryError) {
        setProfile(null);
        setProfileError(queryError.message);
      } else if (!data) {
        setProfile(null);
        setProfileError(
          "Your profile was not found. Please contact the RMGFlow administrator."
        );
      } else {
        setProfile(data as Profile);
      }

      setProfileLoading(false);
    };

    void loadProfile();

    return () => {
      cancelled = true;
    };
  }, [authReady, session?.user.id]);

  const clearMessages = () => {
    setError("");
    setNotice("");
    setProfileError("");
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearMessages();

    const cleanEmail = email.trim().toLowerCase();
    const emailValidationMessage = getEmailValidationMessage(cleanEmail);

    if (emailValidationMessage) {
      setError(emailValidationMessage);
      return;
    }

    if (password.length < 6) {
      setError("Your password must contain at least 6 characters.");
      return;
    }

    if (isRegistering && !name.trim()) {
      setError("Please enter your full name.");
      return;
    }

    setBusy(true);

    try {
      if (isRegistering) {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              name: name.trim(),
              requested_role: selectedRole,
            },
            emailRedirectTo: getAuthRedirectUrl(),
          },
        });

        if (signUpError) {
          setError(signUpError.message);
          return;
        }

        setPassword("");
        setName("");

        if (data.session) {
          // A session returned from signUp means Supabase email confirmation is
          // disabled (or unverified sign-in is allowed). Never keep that
          // registration session in the public app.
          const { error: signOutError } = await supabase.auth.signOut({
            scope: "local",
          });
          setSession(null);
          setProfile(null);

          if (signOutError) {
            setError(
              "The new account was created, but this browser session could not be cleared. Please sign out and ask the administrator to enable email confirmation in Supabase."
            );
            return;
          }

          setIsRegistering(false);
          setNotice(
            "Your registration was created, but this Supabase project allowed sign-in before email verification. RMGFlow has signed out this session. The administrator must enable Confirm email in Supabase Authentication settings before public registration is used."
          );
        } else {
          setIsRegistering(false);
          setNotice(
            "Registration request received. Check your inbox to verify the email address before signing in. If no email arrives, check the spelling and spam folder. Your requested role must also be approved by an administrator."
          );
        }
      } else {
        const { data: signInData, error: signInError } =
          await supabase.auth.signInWithPassword({
            email: cleanEmail,
            password,
          });

        if (signInError) {
          // Clear any stale local session so a failed attempt cannot leave a
          // previously stored account visible as if this login succeeded.
          await supabase.auth.signOut({ scope: "local" });
          setSession(null);
          setProfile(null);
          setError(
            "Sign-in failed. Check that the email address and password are correct and that the email has been verified."
          );
          return;
        }

        if (!signInData.session) {
          await supabase.auth.signOut({ scope: "local" });
          setSession(null);
          setProfile(null);
          setError(
            "No sign-in session was created. Verify your email address and try again."
          );
          return;
        }

        if (!(signInData.user.email_confirmed_at ?? signInData.user.confirmed_at)) {
          await supabase.auth.signOut({ scope: "local" });
          setSession(null);
          setProfile(null);
          setError(
            "Please verify your email address before signing in. Open the confirmation email from RMGFlow, then try again."
          );
        }
      }
    } catch (unexpectedError) {
      setError(
        unexpectedError instanceof Error
          ? unexpectedError.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleFillDemoAccount = () => {
    const group = DEMO_ACCOUNT_GROUPS.find((item) => item.value === demoRole);
    if (!group) return;

    const parsedNumber = Number.parseInt(demoAccountNumber, 10);
    const accountNumber = Number.isFinite(parsedNumber)
      ? Math.min(group.count, Math.max(1, parsedNumber))
      : 1;
    const paddedNumber = String(accountNumber).padStart(3, "0");
    const accountCode = `${group.accountPrefix}${paddedNumber}`;
    const demoEmail = DEMO_ACCOUNT_EMAILS[accountCode];

    if (!demoEmail) {
      setError("That demo account was not found. Check data/demo_accounts.csv and run npm run seed:demo.");
      return;
    }

    setIsRegistering(false);
    setEmail(demoEmail);
    setPassword(`RmgDemo!${group.passwordCode}${paddedNumber}`);
    setShowPassword(false);
    setError("");
    setProfileError("");
    setNotice(
      demoRole === "customs_authority"
        ? "Demo credentials filled. "
        : "Demo credentials filled."
    );
  };

  const handleForgotPassword = async () => {
    clearMessages();

    const cleanEmail = email.trim().toLowerCase();
    const emailValidationMessage = getEmailValidationMessage(cleanEmail);

    if (emailValidationMessage) {
      setError(emailValidationMessage);
      return;
    }

    setBusy(true);

    try {
      const redirectTo = getAuthRedirectUrl();

      const { error: resetError } =
        await supabase.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo,
        });

      if (resetError) {
        setError(`Password reset could not be requested: ${resetError.message}`);
        return;
      }

      setNotice(
        "We cannot confirm whether this email is registered. If it belongs to an RMGFlow account, Supabase will send a password-reset email. If no email arrives, check the spelling and spam folder."
      );
    } catch (unexpectedError) {
      setError(
        unexpectedError instanceof Error
          ? unexpectedError.message
          : "Unable to request a password reset. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  const handlePasswordUpdate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    clearMessages();

    if (newPassword.length < 6) {
      setError("Your new password must contain at least 6 characters.");
      return;
    }

    if (newPassword !== confirmPassword) {
      setError("The passwords do not match.");
      return;
    }

    setBusy(true);

    try {
      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (updateError) {
        setError(updateError.message);
        return;
      }

      await supabase.auth.signOut();
      setIsRecoveryMode(false);
      setNewPassword("");
      setConfirmPassword("");
      setNotice("Password updated successfully. You can now sign in.");
    } catch (unexpectedError) {
      setError(
        unexpectedError instanceof Error
          ? unexpectedError.message
          : "Unable to update your password. Please try again."
      );
    } finally {
      setBusy(false);
    }
  };

  const handleLogout = async () => {
    setBusy(true);
    const { error: signOutError } = await supabase.auth.signOut();
    setBusy(false);

    if (signOutError) {
      setError(signOutError.message);
    } else {
      setSession(null);
      setProfile(null);
      setIsRegistering(false);
      setIsRecoveryMode(false);
      setPassword("");
      setNotice("You have been signed out.");
    }
  };

  // Initial session check.
  if (!authReady) {
    return (
      <main className="auth-loading-screen">
        <div className="auth-loading-card">
          <div className="loading-mark"><Factory size={24} /></div>
          <strong>RMGFLOW</strong>
          <span>Checking your secure session...</span>
          <div className="loading-bar"><span /></div>
        </div>
      </main>
    );
  }

  // A password-reset link opens this dedicated password update screen.
  if (isRecoveryMode && session) {
    return (
      <main className="auth-page auth-page--single">
        <section className="auth-panel auth-panel--center">
          <div className="auth-card">
            <BrandHeader />
            <div className="welcome-block">
              <span className="eyebrow">ACCOUNT SECURITY</span>
              <h2>Set a new password</h2>
              <p>Choose a new password for your RMGFlow account.</p>
            </div>

            <form className="auth-form" onSubmit={handlePasswordUpdate}>
              <label htmlFor="new-password">NEW PASSWORD</label>
              <div className="input-wrap">
                <LockKeyhole size={17} aria-hidden="true" />
                <input
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(event) => setNewPassword(event.target.value)}
                  placeholder="Enter a new password"
                  minLength={6}
                  required
                />
              </div>

              <label htmlFor="confirm-password">CONFIRM NEW PASSWORD</label>
              <div className="input-wrap">
                <LockKeyhole size={17} aria-hidden="true" />
                <input
                  id="confirm-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  placeholder="Re-enter your new password"
                  minLength={6}
                  required
                />
              </div>

              {error && <div className="form-message form-message--error">{error}</div>}
              {notice && <div className="form-message form-message--success">{notice}</div>}

              <button className="primary-button" type="submit" disabled={busy}>
                {busy ? "UPDATING..." : "UPDATE PASSWORD"}
                <ArrowRight size={17} />
              </button>
            </form>
          </div>
        </section>
      </main>
    );
  }

  // A signed-in account must have a valid, approved profile before entering the app.
  if (session) {
    if (profileLoading) {
      return (
        <main className="auth-loading-screen">
          <div className="auth-loading-card">
            <div className="loading-mark"><ShieldCheck size={24} /></div>
            <strong>VERIFYING ACCESS</strong>
            <span>Loading your approved RMGFlow role...</span>
            <div className="loading-bar"><span /></div>
          </div>
        </main>
      );
    }

    if (profileError) {
      return (
        <PendingAccessScreen
          title="Profile unavailable"
          description={profileError}
          detail="Please contact the RMGFlow administrator. Your access will remain blocked until your profile is configured correctly."
          onLogout={handleLogout}
          busy={busy}
        />
      );
    }

    if (profile?.approval_status === "rejected") {
      const requestedLabel = profile.requested_role
        ? ROLE_OPTIONS.find((role) => role.value === profile.requested_role)?.label ?? profile.requested_role
        : "Not specified";
      return (
        <PendingAccessScreen
          title="Access request declined"
          description={`Your requested position: ${requestedLabel}.`}
          detail="Your account request was not approved. Please contact the RMGFlow administrator if you believe this decision needs review."
          onLogout={handleLogout}
          busy={busy}
        />
      );
    }

    if (!profile || !profile.is_active || profile.role === "pending") {
      const requestedLabel = profile?.requested_role
        ? ROLE_OPTIONS.find((role) => role.value === profile.requested_role)?.label ??
          profile.requested_role
        : "Not specified";

      return (
        <PendingAccessScreen
          title="Account awaiting approval"
          description={`Your requested position: ${requestedLabel}.`}
          detail="Your account has been created, but an administrator must verify your employment or partner details and approve your role before you can access the system."
          onLogout={handleLogout}
          busy={busy}
        />
      );
    }

    if (!isKnownRole(profile.role)) {
      return (
        <PendingAccessScreen
          title="Role not recognized"
          description="Your account has an unrecognized role configuration."
          detail="Please contact the RMGFlow administrator. Access is blocked until the role is corrected."
          onLogout={handleLogout}
          busy={busy}
        />
      );
    }

    if (profile.role === "admin") {
      return (
        <AdminDashboard
          userEmail={session.user.email ?? email}
          userName={profile.full_name ?? undefined}
          userId={session.user.id}
          onLogout={() => void handleLogout()}
        />
      );
    }

    if (profile.role === "merchandiser") {
      return (
        <MerchandiserDashboard
          userId={session.user.id}
          userEmail={session.user.email ?? email}
          userName={profile.full_name ?? undefined}
          onLogout={() => void handleLogout()}
        />
      );
    }

    if (profile.role === "production_manager") {
      return (
        <ProductionManagerDashboard
          userEmail={session.user.email ?? email}
          userName={profile.full_name ?? undefined}
          userId={session.user.id}
          onLogout={() => void handleLogout()}
        />
      );
    }

    if (profile.role === "freight_forwarder") {
      return (
        <FreightForwarderDashboard
          userEmail={session.user.email ?? email}
          userName={profile.full_name ?? undefined}
          userId={session.user.id}
          onLogout={() => void handleLogout()}
        />
      );
    }

    if (profile.role === "supervisor") {
      return (
        <SupervisorDashboard
          userEmail={session.user.email ?? email}
          userName={profile.full_name ?? undefined}
          userId={session.user.id}
          onLogout={() => void handleLogout()}
        />
      );
    }

    if (profile.role === "qc_inspector") {
      return (
        <QCInspectorDashboard
          userEmail={session.user.email ?? email}
          userName={profile.full_name ?? undefined}
          userId={session.user.id}
          onLogout={() => void handleLogout()}
        />
      );
    }

    if (profile.role === "operator") {
      return (
        <OperatorDashboard
          userEmail={session.user.email ?? email}
          userName={profile.full_name ?? undefined}
          userId={session.user.id}
          onLogout={() => void handleLogout()}
        />
      );
    }

    if (profile.role === "c_and_f_agent") {
      return (
        <CFandDashboard
          userEmail={session.user.email ?? email}
          userName={profile.full_name ?? undefined}
          userId={session.user.id}
          onLogout={() => void handleLogout()}
        />
      );
    }

    if (profile.role === "customs_authority") {
      return (
        <CustomsAuthorityDashboard
          userEmail={session.user.email ?? email}
          userName={profile.full_name ?? undefined}
          userId={session.user.id}
          onLogout={() => void handleLogout()}
        />
      );
    }

    if (profile.role === "hr") {
      return (
        <HRPayrollDashboard
          userEmail={session.user.email ?? email}
          userName={profile.full_name ?? undefined}
          userId={session.user.id}
          onLogout={() => void handleLogout()}
        />
      );
    }

    return (
      <Dashboard
        userEmail={session.user.email ?? email}
        userRole={profile.role}
        userId={session.user.id}
        userName={profile.full_name ?? undefined}
        onLogout={() => void handleLogout()}
      />
    );
  }

  return (
    <main className="auth-page">
      <section className="operations-panel" aria-label="RMGFlow workflow overview">
        <div className="operations-inner">
          <div className="brand-lockup">
            <div className="brand-symbol"><Factory size={19} /></div>
            <div>
              <div className="brand-name">RMGFLOW</div>
              <div className="brand-subtitle">PRODUCTION &amp; EXPORT CONTROL</div>
            </div>
          </div>

          <div className="operations-intro">
            <span className="eyebrow">ONE CONNECTED WORKFLOW</span>
            <h1>From the factory floor to final delivery.</h1>
            <p>
              Connect production, workforce, quality and export logistics
              through one role-based workspace.
            </p>
          </div>

          <div className="pipeline-heading">
            <span>ORDER-TO-DELIVERY PIPELINE</span>
            <span className="pipeline-heading-line" />
          </div>

          <div className="pipeline-list">
            {FLOW_STEPS.map(({ code, title, description, status, tone, Icon }) => (
              <div className="pipeline-card" key={code}>
                <span className={`pipeline-node ${tone}`} aria-hidden="true" />
                <div className="pipeline-card-main">
                  <div className="pipeline-card-heading">
                    <span className="pipeline-code">{code}</span>
                    <Icon size={15} aria-hidden="true" />
                    <strong>{title}</strong>
                  </div>
                  <span className="pipeline-description">{description}</span>
                </div>
                <span className={`pipeline-status ${tone}`}>{status}</span>
              </div>
            ))}
          </div>

          <div className="operations-footer">
            <div className="footer-chip">
              <Activity size={14} />
              <span>PRODUCTION VISIBILITY</span>
            </div>
            <div className="footer-chip">
              <ScanLine size={14} />
              <span>QR BUNDLE TRACKING</span>
            </div>
            <div className="footer-chip">
              <Building2 size={14} />
              <span>ROLE-BASED ACCESS</span>
            </div>
          </div>
          <div className="panel-version">RMGFLOW · FACTORY OPERATIONS PLATFORM</div>
        </div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <BrandHeader />

          <div className="welcome-block">
            <span className="eyebrow">{isRegistering ? "JOIN YOUR WORKSPACE" : "SECURE WORKSPACE ACCESS"}</span>
            <h2>{isRegistering ? "Create your account" : "Welcome back"}</h2>
            <p>
              {isRegistering
                ? "Request access using your assigned RMGFlow workspace role."
                : "Sign in to access your RMGFlow operations workspace."}
            </p>
          </div>

          <form className="auth-form" onSubmit={handleSubmit}>
            {isRegistering && (
              <>
                <label htmlFor="employee-name">FULL NAME</label>
                <div className="input-wrap">
                  <UserRound size={17} aria-hidden="true" />
                  <input
                    id="employee-name"
                    type="text"
                    autoComplete="name"
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Enter your full name"
                    required
                  />
                </div>

                <label htmlFor="requested-role">YOUR POSITION</label>
                <div className="input-wrap select-wrap">
                  <Users size={17} aria-hidden="true" />
                  <select
                    id="requested-role"
                    value={selectedRole}
                    onChange={(event) =>
                      setSelectedRole(
                        event.target.value as Exclude<AppRole, "admin">
                      )
                    }
                    required
                  >
                    {ROLE_OPTIONS.map((role) => (
                      <option key={role.value} value={role.value}>
                        {role.label}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="field-hint">
                  Your requested role must be verified and approved by an administrator before access is granted.
                </p>
              </>
            )}

            <label htmlFor="email-address">EMAIL ADDRESS</label>
            <div className="input-wrap">
              <Mail size={17} aria-hidden="true" />
              <input
                id="email-address"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@company.com"
                required
              />
            </div>

            <label htmlFor="account-password">PASSWORD</label>
            <div className="input-wrap password-wrap">
              <LockKeyhole size={17} aria-hidden="true" />
              <input
                id="account-password"
                type={showPassword ? "text" : "password"}
                autoComplete={isRegistering ? "new-password" : "current-password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={isRegistering ? "Create a password" : "Enter your password"}
                minLength={6}
                required
              />
              <button
                className="password-toggle"
                type="button"
                onClick={() => setShowPassword((current) => !current)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
              </button>
            </div>

            {!isRegistering && (
              <div className="form-utility-row">
                <span className="secure-note"><ShieldCheck size={14} /> Role-based access</span>
                <button
                  className="text-button"
                  type="button"
                  onClick={() => void handleForgotPassword()}
                  disabled={busy}
                >
                  Forgot password?
                </button>
              </div>
            )}

            {error && <div className="form-message form-message--error">{error}</div>}
            {notice && <div className="form-message form-message--success">{notice}</div>}

            <button className="primary-button" type="submit" disabled={busy}>
              {busy
                ? "PLEASE WAIT..."
                : isRegistering
                  ? "REQUEST ACCOUNT"
                  : "SIGN IN"}
              <ArrowRight size={17} />
            </button>

            <div className="register-option">
              {isRegistering ? "Already have an account?" : "Need access to RMGFlow?"}
              <button
                type="button"
                onClick={() => {
                  setIsRegistering((current) => !current);
                  setShowPassword(false);
                  clearMessages();
                }}
              >
                {isRegistering ? "SIGN IN" : "REQUEST AN ACCOUNT"}
              </button>
            </div>

            {!isRegistering && (import.meta.env.DEV || import.meta.env.VITE_ENABLE_DEMO_LOGIN === "true") && (
              <section className="demo-login-panel" aria-label="Demo account quick login">
                <div className="demo-login-heading">
                  <span className="demo-login-icon"><Users size={18} /></span>
                  <div className="demo-login-title">
                    <div className="demo-login-title-row">
                      <strong>QUICK LOGIN</strong>
                      <span className="demo-dev-tag">
                          {import.meta.env.DEV ? "LOCAL" : "PUBLIC"}
                              </span>
                    </div>
                    <span>Choose a seeded role and account to fill the sign-in fields.</span>
                  </div>
                </div>

                <div className="demo-login-controls">
                  <label className="demo-control demo-role-control">
                    <span className="demo-control-label">
                      ACCOUNT ROLE
                      <small>{DEMO_ACCOUNT_GROUPS.find((group) => group.value === demoRole)?.count ?? 1} seeded</small>
                    </span>
                    <span className="demo-role-select-wrap">
                      <select
                        value={demoRole}
                        onChange={(event) => { setDemoRole(event.target.value); setDemoAccountNumber("1"); }}
                      >
                        {DEMO_ACCOUNT_GROUPS.map((group) => (
                          <option key={group.value} value={group.value}>{group.label} ({group.count})</option>
                        ))}
                      </select>
                    </span>
                  </label>

                  <label className="demo-control demo-number-control">
                    <span className="demo-control-label">ACCOUNT NO.</span>
                    <span className="demo-number-input">
                      <span aria-hidden="true">#</span>
                      <input
                        type="number"
                        min="1"
                        max={DEMO_ACCOUNT_GROUPS.find((group) => group.value === demoRole)?.count ?? 1}
                        value={demoAccountNumber}
                        onChange={(event) => setDemoAccountNumber(event.target.value)}
                      />
                    </span>
                  </label>
                </div>

                <button className="demo-login-button" type="button" onClick={handleFillDemoAccount}>
                  <span>Fill sign-in credentials</span>
                  <ArrowRight size={16} />
                </button>

                <div className="demo-security-note">
                  <ShieldCheck size={14} />
                  
                </div>
              </section>
            )}
          </form>

          <div className="auth-security-note">
            <LockKeyhole size={14} />
            Access is granted according to your approved position and permissions.
          </div>
        </div>
      </section>
    </main>
  );
}

function BrandHeader() {
  return (
    <div className="auth-brand">
      <div className="auth-brand-mark"><Factory size={22} /></div>
      <div>
        <div className="auth-brand-name">RMGFLOW</div>
        <span>PRODUCTION &amp; EXPORT CONTROL</span>
      </div>
    </div>
  );
}

type PendingAccessScreenProps = {
  title: string;
  description: string;
  detail: string;
  onLogout: () => void;
  busy: boolean;
};

function PendingAccessScreen({
  title,
  description,
  detail,
  onLogout,
  busy,
}: PendingAccessScreenProps) {
  return (
    <main className="auth-page auth-page--single">
      <section className="auth-panel auth-panel--center">
        <div className="pending-card">
          <div className="pending-icon"><ShieldCheck size={28} /></div>
          <BrandHeader />
          <span className="eyebrow">ACCOUNT ACCESS</span>
          <h2>{title}</h2>
          <p className="pending-description">{description}</p>
          <p className="pending-detail">{detail}</p>
          <button className="primary-button" type="button" onClick={onLogout} disabled={busy}>
            {busy ? "PLEASE WAIT..." : "SIGN OUT"}
            <ArrowRight size={17} />
          </button>
        </div>
      </section>
    </main>
  );
}

export default App;
