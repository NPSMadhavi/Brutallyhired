import { lazy, Suspense } from "react";
import { createBrowserRouter, Navigate, RouterProvider } from "react-router-dom";
import { PortalLayout } from "@/components/layout/PortalLayout";
import { RequireAuth } from "@/components/layout/RequireAuth";
import { TenantLayout } from "@/components/layout/TenantContext";
import { PageLoader } from "@/components/ui/feedback";
import { AdminDashboard } from "@/pages/admin/AdminDashboard";
import { AdminResetPasswordPage } from "@/pages/admin/AdminResetPasswordPage";
import { ApplicationsListPage } from "@/pages/applications/ApplicationsListPage";
import { OverviewPage } from "@/pages/applications/OverviewPage";
import { ScreeningTestPage } from "@/pages/applications/ScreeningTestPage";
import { ApplyEntry } from "@/pages/apply/ApplyEntry";
import { ApplyLayout } from "@/pages/apply/ApplyLayout";
import { DetailsStep } from "@/pages/apply/DetailsStep";
import { QuestionsStep } from "@/pages/apply/QuestionsStep";
import { ResumeStep } from "@/pages/apply/ResumeStep";
import { ReviewStep } from "@/pages/apply/ReviewStep";
import { SubmittedPage } from "@/pages/apply/SubmittedPage";
import { AssessmentPage } from "@/pages/assessment/AssessmentPage";
import { AssessmentsPage } from "@/pages/assessment/AssessmentsPage";
import { AuthErrorPage } from "@/pages/auth/AuthErrorPage";
import { LinkAccountPage } from "@/pages/auth/LinkAccountPage";
import { SignInPage } from "@/pages/auth/SignInPage";
import { VerifyEmailPage } from "@/pages/auth/VerifyEmailPage";
import { InterviewPage } from "@/pages/interviews/InterviewPage";
import { InterviewsPage } from "@/pages/interviews/InterviewsPage";
import { NotificationsPage } from "@/pages/notifications/NotificationsPage";
import { OfferPage } from "@/pages/offer/OfferPage";
import { OnboardingPage } from "@/pages/onboarding/OnboardingPage";
import { ProfilePage } from "@/pages/profile/ProfilePage";
import { NotFoundPage } from "@/pages/RootPages";

// The video room pulls in LiveKit; load it only when someone joins.
const JoinPage = lazy(() => import("@/pages/interviews/JoinPage").then((m) => ({ default: m.JoinPage })));
const AdminInterviewRoomPage = lazy(() =>
  import("@/pages/admin/AdminInterviewRoomPage").then((m) => ({ default: m.AdminInterviewRoomPage }))
);

const router = createBrowserRouter([
  { path: "/", element: <NotFoundPage /> },
  { path: "/signin", element: <SignInPage /> },
  { path: "/apply/:jobRef", element: <ApplyEntry /> },
  {
    element: <RequireAuth />,
    children: [
      {
        path: "/applications/:appId/apply",
        element: <ApplyLayout />,
        children: [
          { index: true, element: <Navigate to="details" replace /> },
          { path: "details", element: <DetailsStep /> },
          { path: "resume", element: <ResumeStep /> },
          { path: "questions", element: <QuestionsStep /> },
          { path: "review", element: <ReviewStep /> },
        ],
      },
      { path: "/applications/:appId/submitted", element: <SubmittedPage /> },
      {
        element: <PortalLayout />,
        children: [
          { path: "/applications", element: <ApplicationsListPage /> },
          { path: "/applications/:appId", element: <OverviewPage /> },
          { path: "/applications/:appId/screening", element: <ScreeningTestPage /> },
          { path: "/applications/:appId/assessments", element: <AssessmentsPage /> },
          { path: "/applications/:appId/assessments/:inviteId", element: <AssessmentPage /> },
          { path: "/applications/:appId/assessment/:inviteId", element: <AssessmentPage /> },
          { path: "/applications/:appId/interviews", element: <InterviewsPage /> },
          { path: "/applications/:appId/interviews/:roundId", element: <InterviewPage /> },
          { path: "/applications/:appId/offer", element: <OfferPage /> },
          { path: "/applications/:appId/onboarding", element: <OnboardingPage /> },
          { path: "/notifications", element: <NotificationsPage /> },
          { path: "/profile", element: <ProfilePage /> },
        ],
      },
    ],
  },
  { path: "/admin/login", element: <Navigate to="/admin" replace /> },
  { path: "/admin/reset-password", element: <AdminResetPasswordPage /> },
  {
    path: "/admin/interview-room",
    element: (
      <Suspense fallback={<PageLoader />}>
        <AdminInterviewRoomPage />
      </Suspense>
    ),
  },
  { path: "/admin", element: <AdminDashboard /> },
  { path: "/admin/*", element: <Navigate to="/admin" replace /> },
  { path: "/dashboard", element: <AdminDashboard /> },
  { path: "/auth/error", element: <AuthErrorPage /> },
  { path: "/auth/link/:intentId", element: <LinkAccountPage /> },
  { path: "/auth/verify-email/:intentId", element: <VerifyEmailPage /> },
  {
    path: "/:tenant",
    element: <TenantLayout />,
    children: [
      { index: true, element: <Navigate to="applications" replace /> },
      {
        path: "admin/interview-room",
        element: (
          <Suspense fallback={<PageLoader />}>
            <AdminInterviewRoomPage />
          </Suspense>
        ),
      },
      { path: "admin/reset-password", element: <AdminResetPasswordPage /> },
      { path: "admin", element: <AdminDashboard /> },
      { path: "admin/*", element: <AdminDashboard /> },
      { path: "dashboard", element: <AdminDashboard /> },
      { path: "apply/:jobRef", element: <ApplyEntry /> },
      { path: "assessment/:inviteId", element: <AssessmentPage /> },
      { path: "assessments/:inviteId", element: <AssessmentPage /> },
      {
        element: <RequireAuth />,
        children: [
          {
            path: "applications/:appId/apply",
            element: <ApplyLayout />,
            children: [
              { index: true, element: <Navigate to="details" replace /> },
              { path: "details", element: <DetailsStep /> },
              { path: "resume", element: <ResumeStep /> },
              { path: "questions", element: <QuestionsStep /> },
              { path: "review", element: <ReviewStep /> },
            ],
          },
          { path: "applications/:appId/submitted", element: <SubmittedPage /> },
          {
            element: <PortalLayout />,
            children: [
              { path: "applications", element: <ApplicationsListPage /> },
              { path: "applications/:appId", element: <OverviewPage /> },
              { path: "applications/:appId/screening", element: <ScreeningTestPage /> },
              { path: "assessment/:inviteId", element: <AssessmentPage /> },
              { path: "assessments/:inviteId", element: <AssessmentPage /> },
              { path: "applications/:appId/assessments", element: <AssessmentsPage /> },
              { path: "applications/:appId/assessments/:inviteId", element: <AssessmentPage /> },
              { path: "applications/:appId/assessment/:inviteId", element: <AssessmentPage /> },
              { path: "interviews", element: <InterviewsPage /> },
              { path: "interviews/:roundId", element: <InterviewPage /> },
              {
                path: "interviews/:roundId/join",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <JoinPage />
                  </Suspense>
                ),
              },
              { path: "applications/:appId/interviews", element: <InterviewsPage /> },
              { path: "applications/:appId/interviews/:roundId", element: <InterviewPage /> },
              {
                path: "applications/:appId/interviews/:roundId/join",
                element: (
                  <Suspense fallback={<PageLoader />}>
                    <JoinPage />
                  </Suspense>
                ),
              },
              { path: "offer", element: <OfferPage /> },
              { path: "onboarding", element: <OnboardingPage /> },
              { path: "applications/:appId/offer", element: <OfferPage /> },
              { path: "applications/:appId/onboarding", element: <OnboardingPage /> },
              { path: "notifications", element: <NotificationsPage /> },
              { path: "profile", element: <ProfilePage /> },
              { path: "*", element: <NotFoundPage /> },
            ],
          },
        ],
      },
    ],
  },
]);

export function App() {
  return <RouterProvider router={router} />;
}
