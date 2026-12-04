import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useAdminPasswordLogin, useRequestAdminPasswordReset } from "@/api/hooks";
import { useTenantCtx } from "@/components/layout/TenantContext";
import { Button } from "@/components/ui/Button";
import { InlineError, Notice } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form";
import { initials } from "@/lib/format";

export function AdminLoginPage() {
  const tenant = useTenantCtx();
  const navigate = useNavigate();
  const returnTo = window.location.pathname === "/admin" ? "/admin" : `/${tenant.slug}/admin`;
  const login = useAdminPasswordLogin();
  const reset = useRequestAdminPasswordReset();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [forgotPassword, setForgotPassword] = useState(false);
  const [resetSent, setResetSent] = useState(false);

  const handleLogin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    login.mutate(
      { email, password, tenantSlug: tenant.slug },
      { onSuccess: () => navigate(returnTo, { replace: true }) },
    );
  };

  const handleResetRequest = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    reset.mutate(
      { email, tenantSlug: tenant.slug },
      { onSuccess: () => setResetSent(true) },
    );
  };

  return (
    <div className="relative isolate flex min-h-screen flex-col overflow-hidden bg-white text-ink">
      <div
        className="pointer-events-none absolute left-1/2 top-1/2 h-[560px] w-[min(700px,100vw)] -translate-x-1/2 -translate-y-1/2 bg-[radial-gradient(ellipse_at_center,rgba(188,235,220,0.72)_0%,rgba(188,235,220,0.32)_50%,transparent_72%)]"
        aria-hidden="true"
      />
      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
        <section className="w-full max-w-[405px] rounded-[22px] border border-white/80 bg-white/85 px-6 py-8 shadow-[0_24px_70px_rgba(16,87,68,0.12)] backdrop-blur-xl sm:px-8 sm:py-9">
          <span
            className="mx-auto flex h-[46px] w-[46px] items-center justify-center rounded-[13px] bg-[#0b624d] font-display text-sm font-bold text-white shadow-[0_8px_16px_rgba(11,98,77,0.28)]"
            aria-hidden="true"
          >
            {initials(tenant.name)}
          </span>
          <h1 className="mt-5 text-center font-display text-[23px] font-bold tracking-tight text-[#172a25]">
            {forgotPassword ? "Reset your password" : "Admin Sign In"}
          </h1>
          <p className="mx-auto mt-2 max-w-[340px] text-center text-sm leading-relaxed text-[#697b75]">
            {forgotPassword
              ? "Enter your administrator email and we’ll send you a password reset link."
              : "Enter your administrator credentials to access the recruitment & management dashboard."}
          </p>

          {forgotPassword ? (
            <form className="mt-7 flex flex-col gap-4" onSubmit={handleResetRequest}>
              {resetSent ? (
                <Notice tone="ok">
                  If an administrator account matches this email, a password reset link will be sent shortly.
                </Notice>
              ) : (
                <Field label="ADMIN EMAIL" htmlFor="admin-email">
                  <Input
                    id="admin-email"
                    type="email"
                    name="email"
                    autoComplete="email"
                    placeholder="name@company.com"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    required
                  />
                </Field>
              )}
              <InlineError error={reset.error} />
              {!resetSent && (
                <Button type="submit" block size="lg" loading={reset.isPending} className="rounded-[11px] bg-[#0b624d] shadow-[0_8px_16px_rgba(11,98,77,0.22)] hover:bg-[#09553f]">
                  Send reset link
                </Button>
              )}
              <Button
                type="button"
                variant="text"
                className="self-center text-sm"
                onClick={() => {
                  setForgotPassword(false);
                  setResetSent(false);
                  reset.reset();
                }}
              >
                Back to sign in
              </Button>
            </form>
          ) : (
            <form className="mt-7 flex flex-col gap-4" onSubmit={handleLogin}>
              <Field label="ADMIN EMAIL" htmlFor="admin-email">
                <Input
                  id="admin-email"
                  type="email"
                  name="email"
                  autoComplete="username"
                  placeholder="name@company.com"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  required
                />
              </Field>
              <Field
                label={
                  <div className="flex items-center justify-between gap-2">
                    <span>PASSWORD</span>
                    <button
                      type="button"
                      className="font-semibold text-[#0b624d] hover:underline"
                      onClick={() => {
                        setForgotPassword(true);
                        login.reset();
                      }}
                    >
                      Forgot password?
                    </button>
                  </div>
                }
                htmlFor="admin-password"
              >
                <div className="relative">
                  <Input
                    id="admin-password"
                    type={showPassword ? "text" : "password"}
                    name="password"
                    autoComplete="current-password"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    className="pr-16"
                    required
                  />
                  <button
                    type="button"
                    className="absolute inset-y-0 right-3 text-xs font-semibold text-[#687771] hover:text-[#0b624d]"
                    onClick={() => setShowPassword((visible) => !visible)}
                    aria-label={showPassword ? "Hide password" : "Show password"}
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
              </Field>
              <InlineError error={login.error} />
              <Button
                type="submit"
                block
                size="lg"
                loading={login.isPending}
                className="mt-1 rounded-[11px] bg-[#0b624d] shadow-[0_8px_16px_rgba(11,98,77,0.22)] hover:bg-[#09553f]"
              >
                Sign In as Admin
              </Button>
            </form>
          )}
        </section>
      </main>
      <footer className="relative z-10 px-4 pb-7 text-center text-xs text-[#71817b]">
        © {new Date().getFullYear()} {tenant.name} · Admin Control Center
      </footer>
    </div>
  );
}
