import { returnToSchema, type AuthProviderKey } from "@verity/shared";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useJob, useMe, useProviders } from "@/api/hooks";
import { BrandMark } from "@/components/layout/BrandMark";
import { Footer } from "@/components/layout/Footer";
import { useTenantCtx } from "@/components/layout/TenantContext";
import { ButtonAnchor } from "@/components/ui/Button";
import { ErrorState, PageLoader } from "@/components/ui/feedback";
import { Clipboard, Shield, User, ProviderLogo } from "@/components/ui/icons";
import { oidcStartUrl } from "@/lib/api";
import { applyBrand } from "@/lib/brand";
import { NotFoundPage } from "@/pages/RootPages";
import { EmailCodeForm } from "./EmailCodeForm";

function ApplyingFor({ jobRef }: { jobRef: string | null }) {
  const tenant = useTenantCtx();
  const { t } = useTranslation();
  const job = useJob(tenant.slug, jobRef ?? "");
  if (jobRef && job.isPending) {
    return <aside className="w-full max-w-[360px]"><PageLoader /></aside>;
  }
  if (jobRef && (job.isError || !job.data)) {
    return (
      <aside className="w-full max-w-[360px] space-y-3">
        <ErrorState error={job.error || new Error("This job link is invalid or no longer open.")} />
        <p className="text-center text-xs text-ink-muted">Ask the employer for a current job-specific application link.</p>
      </aside>
    );
  }

  const title = job.data?.title || "Candidate Portal";
  const location = job.data?.location || "";
  const employmentType = job.data?.employmentType || "";

  const meta = [tenant.name, location, employmentType].filter(Boolean).join(" · ");

  const steps = [
    { title: "Sign in", description: "Google, Microsoft, LinkedIn or email", current: true },
    { title: "A few details about you", description: "Name, location and notice period" },
    { title: "Upload your CV", description: "And a cover letter if you like" },
    { title: "Check and submit", description: "About 5 minutes in total" },
  ];

  return (
    <aside className="flex w-full max-w-[360px] flex-col gap-4">
      <div className="rounded-[22px] border border-white/80 bg-white/80 p-5 shadow-[0_18px_48px_rgba(27,74,60,0.08)] backdrop-blur-xl">
        <span className="label-caps">{t("auth.applyingFor")}</span>
        <div className="mt-3 flex items-start gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[15px] bg-[#0b624d] text-white shadow-[0_7px_14px_rgba(11,98,77,0.2)]">
            <Clipboard size={21} />
          </div>
          <div className="flex flex-col">
            <p className="font-display text-[17px] font-bold leading-snug text-ink">{title}</p>
            <p className="text-[13px] text-ink-muted mt-0.5">{meta}</p>
          </div>
        </div>
      </div>
      <div className="rounded-[22px] border border-white/80 bg-white/80 p-5 shadow-[0_18px_48px_rgba(27,74,60,0.08)] backdrop-blur-xl">
        <h2 className="text-[17px] font-bold text-ink">{t("auth.whatNext")}</h2>
        <ol className="mt-4">
          {steps.map((step, index) => (
            <li
              key={step.title}
              aria-current={step.current ? "step" : undefined}
              className="relative flex gap-3 pb-5 last:pb-0"
            >
              {index < steps.length - 1 && (
                <span className="absolute bottom-0 left-[15px] top-8 w-px bg-[#dfe8e4]" aria-hidden="true" />
              )}
              <span
                className={`relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-display text-xs font-bold ${
                  step.current
                    ? "border-[5px] border-[#d8eee6] bg-[#0b624d] text-white"
                    : "border border-[#dbe5e1] bg-white text-[#71817b]"
                }`}
              >
                {step.current ? <span className="sr-only">Current step: </span> : index}
                {step.current && <span className="absolute h-2 w-2 rounded-full bg-white" aria-hidden="true" />}
              </span>
              <div className="min-w-0 flex-1 pt-0.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <p className="text-sm font-semibold text-[#263a33]">{step.title}</p>
                  {step.current && (
                    <span className="rounded-full bg-[#e7f3ee] px-2 py-0.5 text-[10px] font-bold text-[#26705a]">
                      You’re here
                    </span>
                  )}
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">{step.description}</p>
              </div>
            </li>
          ))}
        </ol>
        <p className="mt-4 border-t border-[#e8efec] pt-3.5 text-[13px] leading-relaxed text-ink-muted">
          {t("auth.trackAfter")}
        </p>
      </div>
    </aside>
  );
}

export function SignInPage() {
  const tenant = useTenantCtx();
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const me = useMe();
  const providers = useProviders();
  const rawReturnTo = params.get("returnTo") ?? "";
  const defaultPath = tenant.slug ? `/${tenant.slug}/applications` : "/applications";
  const parsed = returnToSchema.safeParse(rawReturnTo || defaultPath);
  const returnTo = parsed.success ? parsed.data : defaultPath;
  const pathMatch =
    /(?:^|\/)apply\/([^/?#]+)/.exec(rawReturnTo) ||
    /(?:^|\/)apply\/([^/?#]+)/.exec(returnTo) ||
    /(?:^|\/)apply\/([^/?#]+)/.exec(window.location.pathname);
  const jobRef =
    params.get("job") ||
    params.get("jobRef") ||
    params.get("ref") ||
    (pathMatch ? decodeURIComponent(pathMatch[1]!) : null);

  useEffect(() => {
    if (jobRef) {
      sessionStorage.setItem("bh_candidate_job_link", `/apply/${encodeURIComponent(jobRef)}`);
    }
  }, [jobRef]);

  useEffect(() => {
    applyBrand(tenant.brandColor || "#0F5E59");
    document.title = tenant.name ? `${tenant.name} · Candidate Portal` : "Candidate Portal";
  }, [tenant.brandColor, tenant.name]);

  if (!jobRef) return <NotFoundPage />;
  if (me.isPending) return <PageLoader />;
  if (me.data) {
    const target =
      returnTo && returnTo !== "/" && returnTo !== "/signin"
        ? returnTo
        : `/apply/${encodeURIComponent(jobRef)}`;

    if (window.location.pathname !== target) {
      return <Navigate to={target} replace />;
    }
  }

  // Always display Google, Microsoft, and LinkedIn sign-in options
  const oidc: AuthProviderKey[] = ["GOOGLE", "MICROSOFT", "LINKEDIN"];

  return (
    <div className="relative isolate flex min-h-screen flex-col overflow-hidden bg-[#f7faf8]">
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -left-32 top-12 h-[430px] w-[430px] rounded-full bg-[#c4f1df]/75 blur-[125px]" />
        <div className="absolute -right-20 bottom-0 h-[500px] w-[500px] rounded-full bg-[#c3eee5]/75 blur-[135px]" />
      </div>

      <header className="relative z-10 w-full px-5 sm:px-8">
        <div className="mx-auto flex min-h-[72px] w-full max-w-[1120px] items-center justify-between gap-4 py-2.5">
          {tenant.careersUrl ? <a href={tenant.careersUrl} className="no-underline"><BrandMark /></a> : <BrandMark />}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#e3ece8] bg-white/75 px-3.5 py-2 text-xs text-[#71817b] shadow-sm">
            <Shield size={13} className="text-[#54806f]" />
            {t("common.poweredBy")}
          </span>
        </div>
      </header>

      <main className="relative z-10 mx-auto flex w-full max-w-[1120px] flex-1 flex-col items-center gap-5 px-5 pb-10 pt-5 lg:flex-row lg:items-start lg:justify-center lg:gap-6 lg:pt-6">
        <section
          className="w-full max-w-[590px] flex-1 rounded-[25px] border border-white/80 bg-white/80 p-6 shadow-[0_22px_60px_rgba(27,74,60,0.09)] backdrop-blur-xl sm:p-8 lg:p-10"
          aria-labelledby="signin-h"
        >
          <div className="flex items-center justify-between gap-4">
            <span className="inline-flex items-center rounded-full bg-[#e7f2ed] px-3 py-1 text-[11px] font-bold uppercase tracking-[0.12em] text-[#36745f]">
              Candidate Portal
            </span>
            <div className="flex items-center gap-1.5" aria-label="Sign-in step 1 of 3">
              <span className="h-1.5 w-6 rounded-full bg-[#0b624d]" />
              <span className="h-1.5 w-1.5 rounded-full bg-[#d4e0db]" />
              <span className="h-1.5 w-1.5 rounded-full bg-[#d4e0db]" />
            </div>
          </div>
          <div className="mt-5 flex flex-col gap-2">
            <h1 id="signin-h" className="font-display text-[32px] font-bold leading-tight tracking-tight text-[#172a25] sm:text-[36px]">
              Candidate Sign In
            </h1>
            <p className="max-w-[530px] text-[15px] leading-relaxed text-[#6b7b75]">
              Sign in to track your applications, complete proctored assessments, and review offers.
            </p>
          </div>
          <div className="mt-7 flex flex-col gap-2.5">
            {oidc.map((p) => (
              <ButtonAnchor
                key={p}
                href={oidcStartUrl(p, returnTo)}
                variant="ghost"
                size="lg"
                block
                icon={<ProviderLogo provider={p} />}
                className="!justify-start rounded-[13px] border-[#dce7e2] bg-white px-4 font-medium text-[14px] shadow-[0_1px_2px_rgba(20,54,43,0.03)] hover:bg-[#f9fcfa] sm:text-[15px]"
              >
                {p === "GOOGLE"
                  ? "Continue with Google"
                  : p === "MICROSOFT"
                    ? "Continue with Microsoft"
                    : p === "LINKEDIN"
                      ? "Continue with LinkedIn"
                      : t("auth.continueWith", { provider: t(`providers.${p}`) })}
              </ButtonAnchor>
            ))}
          </div>
          <div className="my-5 flex items-center gap-3 text-[13px] text-[#7b8984]">
            <span className="h-px flex-1 bg-line" />
            {t("auth.orEmail")}
            <span className="h-px flex-1 bg-line" />
          </div>
          <EmailCodeForm tenantSlug={tenant.slug || undefined} onDone={(r) => navigate(r ?? returnTo, { replace: true })} />
          <div className="mt-5 flex items-start gap-3 border-t border-[#e8efec] pt-4">
            <User size={18} className="mt-0.5 shrink-0 text-info-ink" />
            <p className="text-[13px] leading-relaxed text-ink-2">{t("auth.oneAccount")}</p>
          </div>
          {(tenant.termsUrl || tenant.privacyNoticeUrl) && (
            <p className="mt-4 text-[13px] leading-relaxed text-ink-muted">
              {t("auth.agree")}{" "}
              {tenant.termsUrl && <a href={tenant.termsUrl} target="_blank" rel="noreferrer">{t("common.terms")}</a>}
              {tenant.termsUrl && tenant.privacyNoticeUrl && ` ${t("auth.and")} `}
              {tenant.privacyNoticeUrl && <a href={tenant.privacyNoticeUrl} target="_blank" rel="noreferrer">{t("common.privacyNotice")}</a>}.
            </p>
          )}

          {/* Differentiating Staff/Admin Login Link */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 border-t border-[#e8efec] pt-4 text-center text-xs text-[#71817b]">
            <span>Recruiter or administrator?</span>
            <Link to="/admin/login" className="font-semibold text-[#176b55] underline-offset-2 hover:underline">
              HR admin sign in
            </Link>
          </div>
        </section>
        <ApplyingFor jobRef={jobRef} />
      </main>
      <Footer />
    </div>
  );
}
