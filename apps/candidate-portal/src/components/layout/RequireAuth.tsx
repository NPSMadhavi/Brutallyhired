import { Navigate, Outlet, useLocation, useParams } from "react-router-dom";
import { useMe } from "@/api/hooks";
import { PageLoader } from "@/components/ui/feedback";

export function RequireAuth() {
  const me = useMe();
  const loc = useLocation();
  if (me.isPending) return <PageLoader />;
  if (!me.data) {
    const savedJobLink = sessionStorage.getItem("bh_candidate_job_link");
    const returnTo = `${loc.pathname}${loc.search}`;
    if (returnTo.includes("/apply/")) {
      return <Navigate to={`/signin?${new URLSearchParams({ returnTo })}`} replace />;
    }
    if (savedJobLink) {
      return <Navigate to={`/signin?${new URLSearchParams({ returnTo: savedJobLink })}`} replace />;
    }
    return <Navigate to="/" replace />;
  }
  return <Outlet />;
}
