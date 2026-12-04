import { initials } from "@/lib/format";
import { useTenant } from "@/components/layout/TenantContext";

export function AdminLoginPage() {
  const { tenant } = useTenant();
  const returnTo = `/${tenant.slug}/admin`;
  const signInUrl = `/${tenant.slug}/signin?${new URLSearchParams({ returnTo })}`;

  return (
    <div className="relative isolate flex min-h-screen flex-col overflow-hidden bg-white text-ink">
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-[560px] w-[min(700px,100vw)] -translate-x-1/2 -translate-y-1/2 bg-[radial-gradient(ellipse_at_center,rgba(188,235,220,0.72)_0%,rgba(188,235,220,0.32)_50%,transparent_72%)]" aria-hidden="true" />
      <main className="relative z-10 flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
        <section className="w-full max-w-[450px] rounded-[22px] border border-white/80 bg-white/85 px-6 py-8 text-center shadow-[0_24px_70px_rgba(16,87,68,0.12)] backdrop-blur-xl sm:px-9 sm:py-10">
          <span className="mx-auto flex h-[50px] w-[50px] items-center justify-center rounded-[14px] bg-[#0b624d] font-display text-sm font-bold text-white shadow-[0_8px_16px_rgba(11,98,77,0.28)]" aria-hidden="true">
            {initials(tenant.name)}
          </span>
          <h1 className="mt-5 font-display text-[25px] font-bold tracking-tight text-[#172a25]">Admin Sign In</h1>
          <p className="mx-auto mt-2 max-w-[340px] text-sm leading-relaxed text-[#697b75]">
            Sign in with your organization account. Admin access is granted only to authorized team members.
          </p>
          <a
            href={signInUrl}
            className="mt-7 flex min-h-[50px] w-full items-center justify-center rounded-[11px] bg-[#0b624d] px-4 py-3 font-display text-sm font-bold text-white shadow-[0_8px_16px_rgba(11,98,77,0.22)] transition hover:bg-[#09553f]"
          >
            Continue to secure sign in
          </a>
        </section>
      </main>
      <footer className="relative z-10 px-4 pb-7 text-center text-xs text-[#71817b]">
        © {new Date().getFullYear()} {tenant.name} · Admin Control Center
      </footer>
    </div>
  );
}
