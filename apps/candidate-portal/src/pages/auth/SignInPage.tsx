import { returnToSchema, type AuthProviderKey } from "@verity/shared";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useJob, useMe, useProviders } from "@/api/hooks";
import { BrandMark } from "@/components/layout/BrandMark";
import { Footer } from "@/components/layout/Footer";
import { useTenantCtx } from "@/components/layout/TenantContext";
import { ButtonAnchor } from "@/components/ui/Button";
import { ErrorState, PageLoader } from "@/components/ui/feedback";
import { Clipboard, Shield, ProviderLogo } from "@/components/ui/icons";
import { oidcStartUrl } from "@/lib/api";
import { applyBrand } from "@/lib/brand";
import { NotFoundPage } from "@/pages/RootPages";
import { EmailCodeForm } from "./EmailCodeForm";

function ApplyingFor({ jobRef }: { jobRef: string }) {
  const tenant = useTenantCtx();
  const { t } = useTranslation();
  const job = useJob(tenant.slug, jobRef);
  if (job.isPending) {
    return <aside className="w-full max-w-[360px]"><PageLoader /></aside>;
  }
  if (job.isError || !job.data) {
    return (
      <aside className="w-full max-w-[360px] space-y-3">
        <ErrorState error={job.error || new Error("This job link is invalid or no longer open.")} />
        <p className="text-center text-xs text-ink-muted">Ask the employer for a current job-specific application link.</p>
      </aside>
    );
  }

  const meta = [tenant.name, job.data.location, job.data.employmentType].filter(Boolean).join(" · ");

  return (
    <aside className="w-full max-w-[360px] rounded-[22px] border border-white/80 bg-white/80 p-5 shadow-[0_18px_48px_rgba(27,74,60,0.08)] backdrop-blur-xl">
      <span className="label-caps">{t("auth.applyingFor")}</span>
      <div className="mt-3 flex items-start gap-3">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[15px] bg-[#0b624d] text-white shadow-[0_7px_14px_rgba(11,98,77,0.2)]">
          <Clipboard size={21} />
        </div>
        <div className="flex flex-col">
          <p className="font-display text-[17px] font-bold leading-snug text-ink">{job.data.title}</p>
          <p className="mt-0.5 text-[13px] text-ink-muted">{meta}</p>
        </div>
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

      <main className="relative z-10 w-full flex-1 px-5 pb-10 pt-5 sm:px-8 lg:pt-6">
        <div className="mx-auto flex w-full max-w-[1120px] flex-col items-center gap-5 lg:flex-row lg:items-start lg:justify-start lg:gap-6">
          <section
            className="w-full max-w-[590px] flex-1 rounded-[25px] border border-white/80 bg-white/80 p-6 shadow-[0_22px_60px_rgba(27,74,60,0.09)] backdrop-blur-xl sm:p-8 lg:p-10"
            aria-labelledby="signin-h"
          >
            <div className="flex flex-col gap-2">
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
            {(tenant.termsUrl || tenant.privacyNoticeUrl) && (
              <p className="mt-4 text-[13px] leading-relaxed text-ink-muted">
                {t("auth.agree")}{" "}
                {tenant.termsUrl && <a href={tenant.termsUrl} target="_blank" rel="noreferrer">{t("common.terms")}</a>}
                {tenant.termsUrl && tenant.privacyNoticeUrl && ` ${t("auth.and")} `}
                {tenant.privacyNoticeUrl && <a href={tenant.privacyNoticeUrl} target="_blank" rel="noreferrer">{t("common.privacyNotice")}</a>}.
              </p>
            )}
          </section>
          <ApplyingFor jobRef={jobRef} />
        </div>
      </main>
      <Footer />
    </div>
  );
}
