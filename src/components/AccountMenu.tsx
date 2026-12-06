import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  LockKeyhole,
  LogOut,
  Mail,
  Moon,
  Phone,
  Settings,
  Sun,
  Upload,
  UserRound,
  X,
} from "lucide-react";
import { supabase } from "../lib/supabase";
import "./AccountMenu.css";

type ThemeMode = "dark" | "light";

type ProfileSettings = {
  full_name: string | null;
  phone_number: string | null;
  avatar_url: string | null;
};

type AccountSettingsMenuProps = {
  userId: string;
  userEmail: string;
  userName?: string;
  userRole: string;
  onLogout: () => void;
  /** Optional existing header classes keep the account control aligned with each dashboard. */
  className?: string;
  emailClassName?: string;
  buttonClassName?: string;
  onProfileUpdated?: (fullName: string) => void;
};

function getInitialTheme(): ThemeMode {
  if (typeof window === "undefined") return "dark";
  try {
    return window.localStorage.getItem("rmgflow-theme") === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

function formatRole(role: string) {
  return role
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export default function AccountSettingsMenu({
  userId,
  userEmail,
  userName,
  userRole,
  onLogout,
  className = "",
  emailClassName = "",
  buttonClassName = "",
  onProfileUpdated,
}: AccountSettingsMenuProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [menuOpen, setMenuOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);
  const [fullName, setFullName] = useState(userName ?? "");
  const [phoneNumber, setPhoneNumber] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [newEmail, setNewEmail] = useState(userEmail);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const avatarPreview = useMemo(() => {
    if (avatarFile) return URL.createObjectURL(avatarFile);
    return avatarUrl;
  }, [avatarFile, avatarUrl]);

  // Apply the theme before the browser paints the next frame. The global theme
  // stylesheet listens to this attribute and updates every workspace, not only
  // the account popover.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.body.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
    document.body.style.colorScheme = theme;
    try {
      window.localStorage.setItem("rmgflow-theme", theme);
    } catch {
      // Theme remains active for this browser session if storage is unavailable.
    }
  }, [theme]);

  useEffect(() => {
    return () => {
      if (avatarPreview?.startsWith("blob:")) URL.revokeObjectURL(avatarPreview);
    };
  }, [avatarPreview]);

  useEffect(() => {
    setFullName(userName ?? "");
    setNewEmail(userEmail);
  }, [userName, userEmail]);

  useEffect(() => {
    if (!settingsOpen) return;
    let cancelled = false;

    const loadProfile = async () => {
      setLoadingProfile(true);
      setError("");
      const { data, error: profileError } = await supabase
        .from("profiles")
        .select("full_name, phone_number, avatar_url")
        .eq("id", userId)
        .maybeSingle();

      if (cancelled) return;
      if (profileError) {
        setError(`Could not load profile details: ${profileError.message}`);
      } else if (data) {
        const profile = data as ProfileSettings;
        setFullName(profile.full_name ?? userName ?? "");
        setPhoneNumber(profile.phone_number ?? "");
        setAvatarUrl(profile.avatar_url);
      }
      setLoadingProfile(false);
    };

    void loadProfile();
    return () => {
      cancelled = true;
    };
  }, [settingsOpen, userId, userName]);

  useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        setSettingsOpen(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const chooseAvatar = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file for your profile picture.");
      event.target.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError("The profile picture must be 5 MB or smaller.");
      event.target.value = "";
      return;
    }
    setError("");
    setAvatarFile(file);
  };

  const handleSaveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!fullName.trim()) {
      setError("Enter your name before saving your profile.");
      return;
    }

    setSavingProfile(true);
    try {
      let nextAvatarUrl = avatarUrl;
      if (avatarFile) {
        const extension = avatarFile.name.split(".").pop()?.toLowerCase() || "jpg";
        const safeExtension = /^[a-z0-9]+$/.test(extension) ? extension : "jpg";
        const objectPath = `${userId}/${Date.now()}.${safeExtension}`;
        const { error: uploadError } = await supabase.storage
          .from("profile-avatars")
          .upload(objectPath, avatarFile, {
            cacheControl: "3600",
            contentType: avatarFile.type,
            upsert: true,
          });
        if (uploadError) throw uploadError;
        const { data: publicUrlData } = supabase.storage
          .from("profile-avatars")
          .getPublicUrl(objectPath);
        nextAvatarUrl = publicUrlData.publicUrl;
      }

      const { error: updateError } = await supabase.rpc("update_own_profile_settings", {
        p_full_name: fullName.trim(),
        p_phone_number: phoneNumber.trim() || null,
        p_avatar_url: nextAvatarUrl,
      });

      if (updateError) throw updateError;
      setAvatarUrl(nextAvatarUrl);
      setAvatarFile(null);
      setMessage("Profile details saved successfully.");
      onProfileUpdated?.(fullName.trim());
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "Unable to save profile details.");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangeEmail = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    const cleanEmail = newEmail.trim().toLowerCase();
    if (!cleanEmail || cleanEmail === userEmail.toLowerCase()) {
      setError("Enter a different email address.");
      return;
    }

    setSavingEmail(true);
    const { error: emailError } = await supabase.auth.updateUser({ email: cleanEmail });
    setSavingEmail(false);
    if (emailError) {
      setError(emailError.message);
    } else {
      setMessage("A confirmation link has been requested. Check your email and complete the confirmation before using the new address to sign in.");
    }
  };

  const handleChangePassword = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    setMessage("");
    if (newPassword.length < 6) {
      setError("Your new password must contain at least 6 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("The new passwords do not match.");
      return;
    }

    setSavingPassword(true);
    const { error: passwordError } = await supabase.auth.updateUser({ password: newPassword });
    setSavingPassword(false);
    if (passwordError) {
      setError(passwordError.message);
    } else {
      setNewPassword("");
      setConfirmPassword("");
      setMessage("Password updated successfully.");
    }
  };

  const openSettings = () => {
    setMenuOpen(false);
    setMessage("");
    setError("");
    setSettingsOpen(true);
  };

  const displayName = fullName.trim() || userName?.trim() || userEmail.split("@")[0] || "RMGFlow user";

  return (
    <div ref={rootRef} className={`rmg-account-widget ${className}`.trim()}>
      {emailClassName ? (
        <span className={emailClassName} title={userEmail}>{userEmail}</span>
      ) : (
        <span className="rmg-account-email" title={userEmail}>{userEmail}</span>
      )}

      <div className="rmg-account-anchor">
        <button
          type="button"
          className={`rmg-account-trigger ${buttonClassName}`.trim()}
          aria-label="Open account menu"
          aria-expanded={menuOpen}
          aria-haspopup="menu"
          onClick={() => setMenuOpen((current) => !current)}
        >
          {avatarUrl ? <img src={avatarUrl} alt="Profile" /> : <UserRound size={19} />}
          <ChevronDown className="rmg-account-trigger-chevron" size={13} />
        </button>

        {menuOpen && (
          <div className="rmg-account-popover" role="menu">
            <div className="rmg-account-summary">
              <strong>{displayName}</strong>
              <span>{formatRole(userRole)}</span>
              <small>{userEmail}</small>
            </div>
            <button
              type="button"
              role="menuitem"
              className="rmg-account-menu-action"
              onClick={() => setTheme((current) => current === "dark" ? "light" : "dark")}
            >
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
              <span>{theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}</span>
              <span className={`rmg-theme-switch ${theme === "light" ? "is-light" : ""}`} aria-hidden="true"><i /></span>
            </button>
            <button type="button" role="menuitem" className="rmg-account-menu-action" onClick={openSettings}>
              <Settings size={17} />
              <span>Settings</span>
            </button>
            <div className="rmg-account-divider" />
            <button type="button" role="menuitem" className="rmg-account-menu-action is-danger" onClick={onLogout}>
              <LogOut size={17} />
              <span>Sign out</span>
            </button>
          </div>
        )}
      </div>

      {settingsOpen && (
        <div className="rmg-settings-overlay" onClick={() => setSettingsOpen(false)}>
          <section
            className="rmg-settings-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="rmg-settings-title"
            onClick={(event) => event.stopPropagation()}
          >
            <header className="rmg-settings-header">
              <div>
                <span className="rmg-settings-eyebrow">RMGFLOW ACCOUNT</span>
                <h2 id="rmg-settings-title">Settings</h2>
                <p>Manage your profile and sign-in information.</p>
              </div>
              <button type="button" className="rmg-settings-close" aria-label="Close settings" onClick={() => setSettingsOpen(false)}>
                <X size={19} />
              </button>
            </header>

            {loadingProfile ? (
              <div className="rmg-settings-loading">Loading account details…</div>
            ) : (
              <div className="rmg-settings-body">
                <section className="rmg-settings-section">
                  <div className="rmg-settings-section-heading">
                    <div><h3>Profile</h3><p>Update the name, picture and phone number shown in RMGFlow.</p></div>
                  </div>
                  <form onSubmit={handleSaveProfile} className="rmg-settings-form">
                    <div className="rmg-avatar-editor">
                      <div className="rmg-avatar-preview">
                        {avatarPreview ? <img src={avatarPreview} alt="Profile preview" /> : <UserRound size={30} />}
                      </div>
                      <div className="rmg-avatar-upload-copy">
                        <strong>Profile picture</strong>
                        <span>JPG, PNG, GIF or WebP · up to 5 MB</span>
                        <input ref={fileInputRef} type="file" accept="image/*" onChange={chooseAvatar} hidden />
                        <button type="button" className="rmg-secondary-button" onClick={() => fileInputRef.current?.click()}>
                          <Camera size={15} /> {avatarFile ? "Choose another" : "Upload photo"}
                        </button>
                      </div>
                    </div>
                    <label className="rmg-settings-field">
                      <span>Full name</span>
                      <div className="rmg-settings-input-wrap"><UserRound size={16} /><input value={fullName} onChange={(event) => setFullName(event.target.value)} placeholder="Enter your full name" autoComplete="name" required /></div>
                    </label>
                    <label className="rmg-settings-field">
                      <span>Phone number</span>
                      <div className="rmg-settings-input-wrap"><Phone size={16} /><input value={phoneNumber} onChange={(event) => setPhoneNumber(event.target.value)} placeholder="Enter your phone number" autoComplete="tel" /></div>
                    </label>
                    <button className="rmg-primary-button" type="submit" disabled={savingProfile}>
                      {savingProfile ? "Saving profile…" : "Save profile"}
                      <Upload size={15} />
                    </button>
                  </form>
                </section>

                <section className="rmg-settings-section">
                  <div className="rmg-settings-section-heading"><div><h3>Email address</h3><p>Changing your email may require confirmation before it becomes active.</p></div></div>
                  <form onSubmit={handleChangeEmail} className="rmg-settings-form">
                    <label className="rmg-settings-field">
                      <span>Current email</span>
                      <div className="rmg-settings-input-wrap is-readonly"><Mail size={16} /><input value={userEmail} readOnly /></div>
                    </label>
                    <label className="rmg-settings-field">
                      <span>New email address</span>
                      <div className="rmg-settings-input-wrap"><Mail size={16} /><input type="email" value={newEmail} onChange={(event) => setNewEmail(event.target.value)} placeholder="name@company.com" autoComplete="email" required /></div>
                    </label>
                    <button className="rmg-secondary-button" type="submit" disabled={savingEmail}>{savingEmail ? "Requesting change…" : "Update email"}</button>
                  </form>
                </section>

                <section className="rmg-settings-section">
                  <div className="rmg-settings-section-heading"><div><h3>Password</h3><p>Choose a new password for your RMGFlow account.</p></div></div>
                  <form onSubmit={handleChangePassword} className="rmg-settings-form">
                    <label className="rmg-settings-field">
                      <span>New password</span>
                      <div className="rmg-settings-input-wrap"><LockKeyhole size={16} /><input type="password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} placeholder="At least 6 characters" autoComplete="new-password" minLength={6} required /></div>
                    </label>
                    <label className="rmg-settings-field">
                      <span>Confirm new password</span>
                      <div className="rmg-settings-input-wrap"><LockKeyhole size={16} /><input type="password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} placeholder="Re-enter your new password" autoComplete="new-password" minLength={6} required /></div>
                    </label>
                    <button className="rmg-secondary-button" type="submit" disabled={savingPassword}>{savingPassword ? "Updating password…" : "Update password"}</button>
                  </form>
                </section>

                {error && <div className="rmg-settings-message is-error" role="alert">{error}</div>}
                {message && <div className="rmg-settings-message is-success" role="status"><CheckCircle2 size={16} />{message}</div>}
              </div>
            )}
            <footer className="rmg-settings-footer">
              <span>Signed in as {userEmail}</span>
              <button type="button" className="rmg-secondary-button" onClick={() => setSettingsOpen(false)}>Close</button>
            </footer>
          </section>
        </div>
      )}
    </div>
  );
}
