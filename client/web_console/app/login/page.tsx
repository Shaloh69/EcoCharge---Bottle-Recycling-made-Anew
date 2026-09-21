"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button, PasswordInput, TextInput } from "@mantine/core";
import { AlertCircle, Eye, EyeOff } from "lucide-react";

import s from "./login.module.css";

import { Logo } from "@/components/admin/brand/Logo";
import { Mascot } from "@/components/admin/brand/Mascot";
import { ThemeToggle } from "@/components/admin/ThemeToggle";
import { addToast } from "@/lib/toast";
import { adminAuth, auth, probeApiHealth } from "@/lib/api";

/**
 * Admin console - sign in. Redone 2026-09-22 (brief 16, admin page 1).
 *
 * Reference: shadcn-admin's /sign-in-2 (satnaing/shadcn-admin, MIT): a form
 * column beside a panel that shows the product. Its /sign-in is the centred
 * logo-card-two-fields-button that mandate §2 bans, so only the field
 * structure was taken from that one.
 *
 * The panel is Buer on a curved sheet (her waist cut is hidden behind it, brief
 * §3.2), the image's organic blob behind her, and a REAL door status: the API's
 * `/health`, probed every 15 s, so a person sees "unreachable" before they
 * spend a login attempt.
 *
 * Failures are designed, not passed through (B7, B11): a wrong password, a
 * non-admin account, an empty form and an unreachable server each get their own
 * sentence, in place, and focus goes back to the field to fix.
 */

/** A `fetch` that never reached a server throws a TypeError (any browser). */
function isNetworkError(e: unknown) {
  return e instanceof TypeError;
}

export default function LoginPage() {
  const router = useRouter();
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({ email: "", password: "" });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [health, setHealth] = useState<{
    ok: boolean;
    ms: number;
    ts?: string;
  } | null>(null);

  useEffect(() => {
    let alive = true;
    const run = () =>
      probeApiHealth().then((h) => {
        if (alive) setHealth(h);
      });

    run();
    const id = setInterval(run, 15000);

    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    // An empty form is a mistake to point at, not a request to send.
    if (!form.email.trim() || !form.password) {
      setError("Enter your email and password.");
      (form.email.trim() ? passwordRef : emailRef).current?.focus();

      return;
    }

    setLoading(true);
    try {
      const res = await adminAuth.login(form.email, form.password);

      if (!res.user.is_admin) {
        setError("This account isn't an admin account.");
        addToast({
          title: "Access denied",
          description: "This account does not have admin privileges.",
          color: "danger",
        });
        emailRef.current?.focus();

        return;
      }
      auth.setToken(res.access_token);
      auth.setUser(res.user);
      addToast({ title: "Welcome back", color: "success" });
      router.push("/dashboard");
    } catch (e) {
      const raw = (e as Error).message ?? "";
      /* The server's own words are terse and lowercase ("invalid credentials"),
         and the browser's are worse ("Failed to fetch"). */
      const msg = isNetworkError(e)
        ? "We can't reach the server right now. Check your connection and try again."
        : raw === "invalid credentials"
          ? "That email and password don't match. Try again."
          : raw || "We couldn't sign you in. Try again.";

      setError(msg);
      addToast({
        title: "Couldn't sign in",
        description: msg,
        color: "danger",
      });
      passwordRef.current?.focus();
    } finally {
      setLoading(false);
    }
  };

  const state = health === null ? "probing" : health.ok ? "ok" : "down";
  const statusLabel =
    state === "probing"
      ? "Checking…"
      : state === "ok"
        ? "Operational"
        : "Unreachable";

  return (
    <main className={s.page}>
      <section className={s.formCol}>
        <div className={s.top}>
          <Logo height={36} />
          <ThemeToggle />
        </div>

        <div className={s.formWrap}>
          <form
            noValidate
            aria-labelledby="signin-title"
            className={`${s.form} ec-stagger`}
            onSubmit={handleLogin}
          >
            <p className={s.kicker}>Admin console</p>
            <h1 className={s.title} id="signin-title">
              Sign in
            </h1>
            <p className={s.lede}>Sign in to see how your kiosks are doing.</p>

            <TextInput
              ref={emailRef}
              required
              autoComplete="username"
              label="Email"
              placeholder="you@ecocharge.example"
              size="lg"
              type="email"
              value={form.email}
              onChange={(e) =>
                setForm({ ...form, email: e.currentTarget.value })
              }
            />
            <PasswordInput
              ref={passwordRef}
              required
              autoComplete="current-password"
              label="Password"
              size="lg"
              value={form.password}
              visibilityToggleButtonProps={{
                "aria-label": showPassword ? "Hide password" : "Show password",
                "aria-pressed": showPassword,
                tabIndex: 0,
              }}
              visibilityToggleIcon={({ reveal }) =>
                reveal ? (
                  <EyeOff aria-hidden size={18} strokeWidth={1.75} />
                ) : (
                  <Eye aria-hidden size={18} strokeWidth={1.75} />
                )
              }
              visible={showPassword}
              onChange={(e) =>
                setForm({ ...form, password: e.currentTarget.value })
              }
              onVisibilityChange={setShowPassword}
            />
            <Button fullWidth loading={loading} mt={8} size="lg" type="submit">
              Sign in
            </Button>

            {/* Below the button, so a banner never pushes the fields (or the
                button under the cursor) out from under a person. */}
            {error && (
              <div className={s.error} role="alert">
                <AlertCircle aria-hidden size={16} strokeWidth={1.75} />
                <span>{error}</span>
              </div>
            )}

            <p className={s.hint}>
              Admin accounts only. Everyone else uses the kiosk or the app.
            </p>
          </form>
        </div>
      </section>

      <aside aria-label="EcoCharge and service status" className={s.panel}>
        <svg
          aria-hidden
          className={s.blob}
          focusable="false"
          preserveAspectRatio="xMinYMin slice"
          viewBox="0 0 720 900"
        >
          {/* The drift is on the path, not the svg: moving the whole box slid
              it off its own edge and showed a strip of ground (found by the
              design review). The path overshoots the viewBox by design. */}
          <path
            className="ec-drift"
            d="M-60 -60 L520 -60 C548 70 470 160 380 206 C286 254 240 302 200 374 C150 464 40 472 -60 412 Z"
          />
        </svg>

        <p className={`${s.statement} ec-fade`}>
          <span className={s.line}>Watch every bottle counted.</span>{" "}
          <span className={s.line}>Keep every kiosk in view.</span>
        </p>

        <div aria-hidden className={s.halo} />
        <Mascot className={`${s.mascot} ec-rise`} />

        <div aria-hidden className={s.sheet}>
          <svg
            focusable="false"
            preserveAspectRatio="none"
            viewBox="0 0 720 132"
          >
            <path d="M0 44 C150 6 330 0 360 0 C390 0 570 6 720 44 L720 132 L0 132 Z" />
          </svg>
        </div>

        <div className={s.status}>
          <div className={s.cell}>
            <span className={s.cellLabel}>API</span>
            {/* Only the state is announced; the time changes every poll. */}
            <span aria-live="polite" className={s.cellValue}>
              <i aria-hidden className={s.dot} data-state={state} />
              {statusLabel}
            </span>
          </div>
          <div className={s.cell}>
            <span className={s.cellLabel}>Response</span>
            <span className={s.cellValue}>
              {health?.ok ? `${health.ms} ms` : "—"}
            </span>
          </div>
          <div className={s.cell}>
            <span className={s.cellLabel}>Server time</span>
            <span className={s.cellValue}>
              {health?.ts
                ? `${new Date(health.ts).toISOString().slice(11, 19)} UTC`
                : "—"}
            </span>
          </div>
        </div>
      </aside>
    </main>
  );
}
