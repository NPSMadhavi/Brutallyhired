import { useTranslation } from "react-i18next";
import { Link, Navigate } from "react-router-dom";
import { useApplications } from "@/api/hooks";
import { useTenantCtx } from "@/components/layout/TenantContext";
import { Pill } from "@/components/ui/Card";
import { EmptyState, ErrorState, PageLoader } from "@/components/ui/feedback";
import { Arrow, File } from "@/components/ui/icons";
import { useFormat } from "@/lib/format";
import { stageTone } from "./stageTone";

export function ApplicationsListPage() {
  const tenant = useTenantCtx();
  const { t } = useTranslation();
  const f = useFormat();
  const apps = useApplications(tenant.slug);
  const items = apps.data ?? [];

  if (apps.isPending) return <PageLoader />;
  if (apps.isError) return <ErrorState error={apps.error} onRetry={() => void apps.refetch()} />;

  // Only auto-redirect to an in-progress draft application, never trap candidate on a rejected screen
  if (items.length === 1 && items[0]?.stage === "DRAFT") {
    const a = items[0]!;
    return <Navigate to={`/${tenant.slug}/applications/${a.id}/apply/details`} replace />;
  }
  if (items.length === 0) {
    return (
      <EmptyState
        icon={<File size={26} />}
        title="No applications yet"
        body="To start an application, open the job-specific link from the company's careers page."
      />
    );
  }

  return (
    <div className="space-y-10">
      {/* Active Applications Section */}
      <section aria-labelledby="apps-heading">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h1 id="apps-heading" className="text-[28px] font-bold text-ink">
              {t("applications.title")}
            </h1>
            <p className="mt-1 text-sm text-ink-muted">
              Track your active applications, assessments, and interview round status.
            </p>
          </div>
          <span className="rounded-full bg-line-soft px-3 py-1 text-xs font-semibold text-ink-2">
            {items.length} {items.length === 1 ? "Application" : "Applications"}
          </span>
        </div>
        <ul className="grid gap-4 md:grid-cols-2">
          {items.map((a) => (
            <li key={a.id}>
              <Link
                to={a.stage === "DRAFT" ? `/${tenant.slug}/applications/${a.id}/apply/details` : `/${tenant.slug}/applications/${a.id}`}
                className="card flex items-center gap-4 text-ink no-underline transition-shadow hover:shadow-lift"
              >
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <span className="label-caps text-[11px]">{a.reference}</span>
                  <span className="font-display text-lg font-bold leading-snug">{a.jobTitle}</span>
                  <span className="text-[13px] text-ink-muted">
                    {a.jobLocation} · {a.submittedAt ? t("applications.applied", { date: f.date(a.submittedAt) }) : t("applications.draft")}
                  </span>
                </div>
                <Pill tone={stageTone(a.stage)} dot>{t(`stage.${a.stage}`)}</Pill>
                <Arrow className="text-ink-muted" />
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
