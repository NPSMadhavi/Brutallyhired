import { useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useResetAdminPassword } from "@/api/hooks";
import { useTenantCtx } from "@/components/layout/TenantContext";
import { Button } from "@/components/ui/Button";
import { InlineError, Notice } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form";
import { initials } from "@/lib/format";

export function AdminResetPasswordPage() {
  const tenant = useTenantCtx();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const reset = useResetAdminPassword();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [localError, setLocalError] = useState("");
  const token = params.get("token") ?? "";
  const returnTo = window.location.pathname === "/admin/reset-password" ? "/admin" : `/${tenant.slug}/admin`;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password !== confirmation) {
      setLocalError("Passwords do not match.");
      return;
    }
    setLocalError("");
    reset.mutate({ token, password }, { onSuccess: () => navigate(returnTo, { replace: true }) });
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
            Set a new password
          </h1>
          <p className="mx-auto mt-2 text-center text-sm leading-relaxed text-[#697b75]">
            Enter your new password below.
          </p>
          {!token ? (
            <div className="mt-6 space-y-4">
              <Notice tone="warn">This password reset link is invalid or incomplete.</Notice>
              <Button type="button" block onClick={() => navigate(returnTo, { replace: true })}>
                Return to sign in
              </Button>
            </div>
          ) : (
            <form className="mt-7 flex flex-col gap-4" onSubmit={handleSubmit}>
              <Field label="NEW PASSWORD" htmlFor="new-password">
                <div className="relative">
                  <Input
                    id="new-password"
                    type={showPassword ? "text" : "password"}
                    name="new-password"
                    autoComplete="new-password"
                    maxLength={128}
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
              <Field label="CONFIRM PASSWORD" htmlFor="confirm-password">
                <div className="relative">
                  <Input
                    id="confirm-password"
                    type={showConfirmation ? "text" : "password"}
                    name="confirm-password"
                    autoComplete="new-password"
                    maxLength={128}
                    value={confirmation}
                    onChange={(event) => setConfirmation(event.target.value)}
                    className="pr-16"
                    required
                  />
                  <button
                    type="button"
                    className="absolute inset-y-0 right-3 text-xs font-semibold text-[#687771] hover:text-[#0b624d]"
                    onClick={() => setShowConfirmation((visible) => !visible)}
                    aria-label={showConfirmation ? "Hide password" : "Show password"}
                  >
                    {showConfirmation ? "Hide" : "Show"}
                  </button>
                </div>
              </Field>
              {localError && <p className="text-sm text-danger" role="alert">{localError}</p>}
              <InlineError error={reset.error} />
              <Button
                type="submit"
                block
                size="lg"
                loading={reset.isPending}
                className="rounded-[11px] bg-[#0b624d] shadow-[0_8px_16px_rgba(11,98,77,0.22)] hover:bg-[#09553f]"
              >
                Save new password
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
