import { useTranslation } from "react-i18next";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { useEffect, useState } from "react";
import { useLogout, useMe, useNotifications, useProfile } from "@/api/hooks";
import { Bell, LogOut } from "@/components/ui/icons";
import { Avatar } from "@/components/ui/misc";
import { useRealtime } from "@/hooks/useRealtime";
import { pullSharedAdminState } from "@/lib/sharedStateSync";
import { BrandMark } from "./BrandMark";
import { Footer } from "./Footer";
import { useTenantCtx } from "./TenantContext";

export function PortalLayout() {
  const tenant = useTenantCtx();
  const { t } = useTranslation();
  const me = useMe();
  const navigate = useNavigate();
  const location = useLocation();
  const logout = useLogout();
  const basePrefix = location.pathname.startsWith(`/${tenant.slug}/`) ? `/${tenant.slug}` : "";
  const notifications = useNotifications(tenant.slug, Boolean(me.data));
  const [, setNotifVersion] = useState(0);

  useEffect(() => {
    void pullSharedAdminState(tenant.slug);
    const onFocus = () => void pullSharedAdminState(tenant.slug);
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [tenant.slug]);

  useEffect(() => {
    const onUpdate = () => setNotifVersion((v) => v + 1);
    window.addEventListener("storage", onUpdate);
    window.addEventListener("bh_application_updated", onUpdate);
    return () => {
      window.removeEventListener("storage", onUpdate);
      window.removeEventListener("bh_application_updated", onUpdate);
    };
  }, []);

  const localUnread = (() => {
    try {
      const rawEv = localStorage.getItem("bh_application_events");
      if (!rawEv) return 0;
      const parsedEv = JSON.parse(rawEv);
      if (!Array.isArray(parsedEv)) return 0;
      const rawRead = localStorage.getItem("bh_read_notifications");
      const readSet = new Set(rawRead ? JSON.parse(rawRead) : []);
      const userEmail = me.data?.email?.toLowerCase();
      return parsedEv.filter(
        (item: any) =>
          (!userEmail || !item.email || item.email.toLowerCase() === userEmail) &&
          item.event?.id &&
          !readSet.has(item.event.id)
      ).length;
    } catch {
      return 0;
    }
  })();

  const unread = (notifications.data?.pages[0]?.unread ?? 0) + localUnread;
  useRealtime(tenant.slug, Boolean(me.data));

  const profile = useProfile(tenant.slug);
  const candidateName =
    [profile.data?.profile?.firstName, profile.data?.profile?.lastName].filter(Boolean).join(" ") ||
    profile.data?.displayName ||
    me.data?.displayName ||
    me.data?.email;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-line bg-white">
        <div className="page flex min-h-[76px] flex-wrap items-center justify-between gap-x-6 gap-y-3 py-3">
          <Link to={`/${tenant.slug}/applications`} className="min-h-[44px] no-underline">
            <BrandMark />
          </Link>
          <div className="flex items-center gap-2.5">
            <Link
              to={`/${tenant.slug}/notifications`}
              className="relative flex h-11 w-11 items-center justify-center rounded-full border border-line text-ink-2 hover:bg-canvas"
              aria-label={unread ? t("common.notificationsUnread", { count: unread }) : t("common.notifications")}
            >
              <Bell />
              {unread > 0 && (
                <span className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full border-2 border-white bg-brand px-1 text-[11px] font-bold text-brand-fg">
                  {unread}
                </span>
              )}
            </Link>
            <Link to={`${basePrefix}/profile`} aria-label={t("common.myProfile")} className="rounded-full no-underline">
              <Avatar name={candidateName} />
            </Link>
            <button
              type="button"
              className="flex h-11 w-11 items-center justify-center rounded-full border border-line text-ink-2 hover:bg-canvas"
              aria-label={t("common.signOut")}
              onClick={() => {
                const jobLink = sessionStorage.getItem("bh_candidate_job_link");
                logout.mutate(undefined, {
                  onSuccess: () => navigate(jobLink ? `/signin?${new URLSearchParams({ returnTo: jobLink })}` : "/", { replace: true }),
                });
              }}
            >
              <LogOut />
            </button>
          </div>
        </div>
      </header>
      <main className="page flex flex-1 flex-col gap-6 py-10">
        <div key={location.pathname} className="rise flex flex-col gap-6">
          <Outlet />
        </div>
      </main>
      <Footer />
    </div>
  );
}
