import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { initials } from "@/lib/format";
import { useTenant } from "@/components/layout/TenantContext";

export function AdminLoginPage() {
  const { tenant } = useTenant();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const login = useMutation({
    mutationFn: (v: { email: string; password: string; tenantSlug: string }) =>
      api<{ ok: true }>("/auth/password/login", { method: "POST", json: v }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["me"] });
    },
  });

  const handleLogin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    login.mutate({ email, password, tenantSlug: tenant.slug });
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
            Admin Sign In
          </h1>
          <p className="mx-auto mt-2 max-w-[340px] text-center text-sm leading-relaxed text-[#697b75]">
            Enter your administrator credentials to access the recruitment &amp; management dashboard.
          </p>

          <form className="mt-7 flex flex-col gap-4" onSubmit={handleLogin}>
            <div className="space-y-1.5">
              <label htmlFor="admin-email" className="block text-xs font-semibold uppercase tracking-wider text-[#687771]">
                ADMIN EMAIL
              </label>
              <input
                id="admin-email"
                type="email"
                name="email"
                autoComplete="username"
                placeholder="name@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 text-sm text-ink focus:border-[#0b624d] focus:outline-none"
                required
              />
            </div>

            <div className="space-y-1.5">
              <label htmlFor="admin-password" className="block text-xs font-semibold uppercase tracking-wider text-[#687771]">
                PASSWORD
              </label>
              <div className="relative">
                <input
                  id="admin-password"
                  type={showPassword ? "text" : "password"}
                  name="password"
                  autoComplete="current-password"
                  placeholder="Enter your password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full rounded-xl border border-line bg-white px-3.5 py-2.5 pr-16 text-sm text-ink focus:border-[#0b624d] focus:outline-none"
                  required
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-3 text-xs font-semibold text-[#687771] hover:text-[#0b624d]"
                  onClick={() => setShowPassword((visible) => !visible)}
                >
                  {showPassword ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            {login.isError && (
              <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700" role="alert">
                The email or password is incorrect, or this account does not have admin access.
              </p>
            )}

            <button
              type="submit"
              disabled={login.isPending}
              className="mt-1 flex min-h-[46px] w-full items-center justify-center rounded-[11px] bg-[#0b624d] px-4 py-3 font-display text-sm font-bold text-white shadow-[0_8px_16px_rgba(11,98,77,0.22)] transition hover:bg-[#09553f] disabled:opacity-60"
            >
              {login.isPending ? "Signing in..." : "Sign In as Admin"}
            </button>
          </form>
        </section>
      </main>
      <footer className="relative z-10 px-4 pb-7 text-center text-xs text-[#71817b]">
        © {new Date().getFullYear()} {tenant.name} · Admin Control Center
      </footer>
    </div>
  );
}
