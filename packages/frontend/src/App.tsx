import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/query-client";
import { AuthGuard, AdminGuard, MemberAwareLayout, ApprovedMemberGuard } from "@/components/auth-guard";
import { AppLayout } from "@/components/layout";
import { LoginScreen } from "@/screens/auth/login-screen";
import { RegisterScreen } from "@/screens/auth/register-screen";
import { RegisterVerifyScreen } from "@/screens/auth/register-verify-screen";
import { EmailChangeVerifyScreen } from "@/screens/auth/email-change-verify-screen";
import { HomeScreen } from "@/screens/home/home-screen";
import { MembersScreen } from "@/screens/members/members-screen";
import { MemberDetailScreen } from "@/screens/members/member-detail-screen";
import { ContactDetailScreen } from "@/screens/members/contact-detail-screen";
import { QuestsScreen } from "@/screens/quests/quests-screen";
import { RankingScreen } from "@/screens/ranking/ranking-screen";
import { MypageScreen } from "@/screens/mypage/mypage-screen";
import { MypageThemeScreen } from "@/screens/mypage/mypage-theme-screen";
import { MyStatsScreen } from "@/screens/mypage/my-stats-screen";
import { MyTrainingScreen } from "@/screens/mypage/my-training-screen";
import { MemberMtlrListScreen } from "@/screens/reports/member-mtlr-list-screen";
import { MemberTrainingListScreen } from "@/screens/reports/member-training-list-screen";

import { OneOnOneScreen } from "@/screens/oneonone/oneonone-screen";
import { OneOnOneSessionDetailScreen } from "@/screens/oneonone/oneonone-session-detail-screen";
import { ReceiveCardScreen } from "@/screens/cards/receive-card-screen";
import { MeetingsScreen } from "@/screens/meetings/meetings-screen";
import { MeetingNewScreen } from "@/screens/meetings/meeting-new-screen";
import { OneOnOneMeetingScreen } from "@/screens/meetings/one-on-one-meeting-screen";
import { MeetingDetailScreen } from "@/screens/meetings/meeting-detail-screen";
import { MeetingSeriesNewScreen } from "@/screens/meetings/meeting-series-new-screen";
import { MeetingSeriesDetailScreen } from "@/screens/meetings/meeting-series-detail-screen";
import { MeetingGroupsScreen } from "@/screens/meetings/meeting-groups-screen";
import { ScheduleScreen } from "@/screens/schedule/schedule-screen";
import { ScheduleInviteScreen } from "@/screens/schedule/schedule-invite-screen";
import { ScheduleSeriesScreen, ScheduleSeriesInviteScreen } from "@/screens/schedule/schedule-series-screen";
import { OneOnOneRespondScreen } from "@/screens/oneonone/oneonone-respond-screen";
import { AdminLayout } from "@/screens/admin/admin-layout";
import { AdminDashboardScreen } from "@/screens/admin/admin-dashboard-screen";
import { AdminMembersScreen } from "@/screens/admin/admin-members-screen";
import { AdminBigCategoriesScreen } from "@/screens/admin/admin-big-categories-screen";
import { AdminSpecialtyCategoriesScreen } from "@/screens/admin/admin-specialty-categories-screen";
import { AdminQuestsScreen } from "@/screens/admin/admin-quests-screen";
import { AdminPointsScreen } from "@/screens/admin/admin-points-screen";
import { AdminOneOnOneHistoryScreen } from "@/screens/admin/admin-oneonone-history-screen";
import { AdminSettingsScreen } from "@/screens/admin/admin-settings-screen";
import { AdminEmailTemplatesScreen } from "@/screens/admin/admin-email-templates-screen";
import { AdminBroadcastsScreen } from "@/screens/admin/admin-broadcasts-screen";
import { AdminUspsScreen } from "@/screens/admin/admin-usps-screen";
import { AdminSeasonsScreen } from "@/screens/admin/admin-seasons-screen";
import { AdminEventTypesScreen } from "@/screens/admin/admin-event-types-screen";
import { EventsScreen } from "@/screens/events/events-screen";
import { CollabScreen } from "@/screens/collab/collab-screen";
import { CompassScreen } from "@/screens/compass/compass-screen";
import { TeamDraftsScreen } from "@/screens/collab/team-drafts-screen";
import { TeamWorkspaceScreen } from "@/screens/collab/team-workspace-screen";
import { EnishiRegisterScreen } from "@/screens/enishi/enishi-register-screen";
import { EnishiSearchScreen } from "@/screens/enishi/enishi-search-screen";
import { EnishiHistoryScreen } from "@/screens/enishi/enishi-history-screen";
import { EnishiCandidatesScreen } from "@/screens/enishi/enishi-candidates-screen";
import { VisitorCandidatesScreen } from "@/screens/visitor-candidates/visitor-candidates-screen";
import { EnishiHistoryDetailScreen } from "@/screens/enishi/enishi-history-detail-screen";
import { EventDetailScreen } from "@/screens/events/event-detail-screen";
import { AdminTeamsScreen } from "@/screens/admin/admin-teams-screen";
import { AdminMeetingsScreen } from "@/screens/admin/admin-meetings-screen";
import { AdminCollabScreen } from "@/screens/admin/admin-collab-screen";
import { AdminCardSettingsScreen } from "@/screens/admin/admin-card-settings-screen";
import { AdminUsageReportScreen } from "@/screens/admin/admin-usage-report-screen";
import { AdminStatsScreen } from "@/screens/admin/admin-stats-screen";
import { AdminStatsMemberScreen } from "@/screens/admin/admin-stats-member-screen";
import { AdminTrainingScreen } from "@/screens/admin/admin-training-screen";
import { AdminSupportTeamsScreen } from "@/screens/admin/admin-support-teams-screen";
import { DialogEscapeSupport } from "@/components/dialog-escape-support";
import { AppErrorBoundary } from "@/components/error-boundary";
import { UpdateNotice } from "@/components/update-notice";
import { CardOrderScreen } from "@/screens/card-order/card-order-screen";
import { SchedulerDashboardScreen } from "@/screens/scheduler/scheduler-dashboard-screen";
import { SchedulerIntegrationsScreen } from "@/screens/scheduler/scheduler-integrations-screen";
import { SchedulerSettingsScreen } from "@/screens/scheduler/scheduler-settings-screen";
import { SchedulerBookingsScreen } from "@/screens/scheduler/scheduler-bookings-screen";
import { SchedulerBookingDetailScreen } from "@/screens/scheduler/scheduler-booking-detail-screen";
import { PublicBookingPage } from "@/screens/public-booking/public-booking-page";
import { PublicBookingForm } from "@/screens/public-booking/public-booking-form";
import { PublicBookingConfirmation } from "@/screens/public-booking/public-booking-confirmation";
import { OneOnOneGuestInvitePage } from "@/screens/public-booking/oneonone-guest-invite-page";
import { OtsunagiNewScreen } from "@/screens/otsunagi/otsunagi-new-screen";
import { OtsunagiDetailScreen } from "@/screens/otsunagi/otsunagi-detail-screen";
import { OtsunagiGuestPage } from "@/screens/otsunagi/otsunagi-guest-page";
import { EnishiJobPartialScreen } from "@/screens/enishi/enishi-job-partial-screen";
import { SharedViewScreen } from "@/screens/shared/shared-view-screen";
import { SharedListScreen } from "@/screens/shared/shared-list-screen";
import { NotificationsScreen } from "@/screens/notifications/notifications-screen";
import { PrivacyPolicyScreen } from "@/screens/privacy-policy-screen";
import { TermsOfUseScreen } from "@/screens/terms-of-use-screen";
import { SupportScreen } from "@/screens/support-screen";
import { ZoomIntegrationDocsScreen } from "@/screens/zoom-integration-docs-screen";
import { IntegrationDoneScreen } from "@/screens/integration-done-screen";
import { LandingScreen } from "@/screens/site/landing-screen";
import { FeaturesScreen } from "@/screens/site/features-screen";
import { IntroductionScreen } from "@/screens/site/introduction-screen";
import { useMe } from "@/hooks/use-me";
import { useApplyTheme, usePwaMetaTags } from "@/hooks/use-settings";

function AppWithMe({ children }: { children: React.ReactNode }) {
  useMe();
  useApplyTheme();
  usePwaMetaTags();
  return <>{children}</>;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <DialogEscapeSupport />
        <UpdateNotice />
        <AppWithMe>
          <AppErrorBoundary>
          <Routes>
            {/* サービスサイト（認証不要） */}
            <Route path="/" element={<LandingScreen />} />
            <Route path="/features" element={<FeaturesScreen />} />
            <Route path="/introduction" element={<IntroductionScreen />} />
            <Route path="/privacy" element={<PrivacyPolicyScreen />} />
            <Route path="/terms" element={<TermsOfUseScreen />} />
            <Route path="/support" element={<SupportScreen />} />
            <Route path="/zoom-integration" element={<ZoomIntegrationDocsScreen />} />
            <Route path="/integration-done" element={<IntegrationDoneScreen />} />
            <Route path="/login" element={<LoginScreen />} />
            <Route path="/register" element={<RegisterScreen />} />
            <Route path="/register/verify" element={<RegisterVerifyScreen />} />
            <Route path="/email-change/verify" element={<EmailChangeVerifyScreen />} />

            {/* リアルカード受け取り（ログイン必要だが AppLayout 外） */}
            <Route path="/receive-card/:memberId" element={<ReceiveCardScreen />} />

            {/* 外部ゲスト向け日程回答（認証不要） */}
            <Route path="/schedule/invite/:inviteToken" element={<ScheduleInviteScreen />} />
            <Route path="/schedule/series-invite/:inviteToken" element={<ScheduleSeriesInviteScreen />} />
            <Route path="/schedule/series/:token" element={<ScheduleSeriesScreen />} />

            {/* 1to1（日程指定申込）のメール経由 承諾/辞退（認証不要） */}
            <Route path="/oneonone/respond/:token" element={<OneOnOneRespondScreen />} />
            <Route path="/schedule/:token" element={<ScheduleScreen />} />

            {/* 1on1 スケジューラー公開予約ページ（ログイン済みはナビ付き、未ログインはスタンドアロン） */}
            <Route element={<MemberAwareLayout />}>
              <Route path="/book/confirmation/:token" element={<PublicBookingConfirmation />} />
              <Route path="/book/:memberSlug/form" element={<PublicBookingForm />} />
              <Route path="/book/:memberSlug" element={<PublicBookingPage />} />
              {/* 外部ゲスト招待（候補日提示方式）の公開ページ（認証不要） */}
              <Route path="/oneonone/guest/:token" element={<OneOnOneGuestInvitePage />} />
              <Route path="/otsunagi/guest/:token" element={<OtsunagiGuestPage />} />
              {/* 共有（URLを知っている人全員）の閲覧ページ（認証不要・読み取り専用） */}
              <Route path="/shared/:token" element={<SharedViewScreen />} />
            </Route>

            {/* メンバー向け（要認証） */}
            <Route element={<AuthGuard />}>
              <Route element={<AppLayout />}>
                <Route path="home" element={<HomeScreen />} />
                <Route element={<ApprovedMemberGuard />}>
                  <Route path="members" element={<MembersScreen />} />
                  <Route path="members/contacts/:id" element={<ContactDetailScreen />} />
                  <Route path="members/:id" element={<MemberDetailScreen />} />
                  <Route path="quests" element={<QuestsScreen />} />
                  <Route path="compass" element={<CompassScreen />} />
                  <Route path="collab" element={<CollabScreen />} />
                  <Route path="collab/drafts" element={<TeamDraftsScreen />} />
                  <Route path="collab/drafts/:id" element={<TeamWorkspaceScreen type="draft" />} />
                  <Route path="collab/teams/:id" element={<TeamWorkspaceScreen type="team" />} />
                  <Route path="enishi" element={<EnishiSearchScreen />} />
                  <Route path="enishi/jobs/:id" element={<EnishiJobPartialScreen />} />
                  <Route path="shared" element={<SharedListScreen />} />
                  <Route path="shared/:kind/:subjectId" element={<SharedViewScreen />} />
                  <Route path="enishi/register" element={<EnishiRegisterScreen />} />
                  <Route path="enishi/history" element={<EnishiHistoryScreen />} />
                  <Route path="enishi/candidates" element={<EnishiCandidatesScreen />} />
                  <Route path="visitor-candidates" element={<VisitorCandidatesScreen />} />
                  <Route path="enishi/history/:id" element={<EnishiHistoryDetailScreen />} />
                  <Route path="ranking" element={<RankingScreen />} />
                  <Route path="otsunagi" element={<Navigate to="/meetings?tab=otsunagi" replace />} />
                  <Route path="otsunagi/new" element={<OtsunagiNewScreen />} />
                  <Route path="otsunagi/:id" element={<OtsunagiDetailScreen />} />
                </Route>
                <Route path="me" element={<MypageScreen />} />
                <Route path="me/theme" element={<MypageThemeScreen />} />
                <Route path="me/stats" element={<MyStatsScreen />} />
                <Route path="me/training" element={<MyTrainingScreen />} />
                <Route path="reports/stats" element={<MemberMtlrListScreen />} />
                <Route path="reports/training" element={<MemberTrainingListScreen />} />
                <Route path="team" element={<Navigate to="/members" replace />} />
                <Route path="events" element={<EventsScreen />} />
                <Route path="events/:id" element={<EventDetailScreen />} />
                <Route path="oneonone" element={<OneOnOneScreen />} />
                <Route path="oneonone/:sessionId" element={<OneOnOneSessionDetailScreen />} />
                <Route path="meetings" element={<MeetingsScreen />} />
                <Route path="meetings/one-on-one" element={<OneOnOneMeetingScreen />} />
                <Route element={<ApprovedMemberGuard />}>
                  <Route path="meetings/new" element={<MeetingNewScreen />} />
                  <Route path="meetings/series/new" element={<MeetingSeriesNewScreen />} />
                  <Route path="meetings/groups" element={<MeetingGroupsScreen />} />
                  <Route path="meetings/series/:id" element={<MeetingSeriesDetailScreen />} />
                  <Route path="meetings/:id" element={<MeetingDetailScreen />} />
                </Route>
                {/* 1on1 スケジューラー（ホスト向け） */}
                <Route path="scheduler" element={<SchedulerDashboardScreen />} />
                <Route path="scheduler/integrations" element={<SchedulerIntegrationsScreen />} />
                <Route path="scheduler/settings" element={<SchedulerSettingsScreen />} />
                <Route path="scheduler/bookings" element={<SchedulerBookingsScreen />} />
                <Route path="scheduler/bookings/:id" element={<SchedulerBookingDetailScreen />} />
                <Route path="notifications" element={<NotificationsScreen />} />
                <Route path="card-order" element={<CardOrderScreen />} />
              </Route>
            </Route>

            {/* 管理者向け（要管理者認証） */}
            <Route path="admin" element={<AdminGuard />}>
              <Route element={<AdminLayout />}>
                <Route index element={<AdminDashboardScreen />} />
                <Route path="members" element={<AdminMembersScreen />} />
                <Route path="members/categories" element={<AdminBigCategoriesScreen />} />
                <Route path="members/specialty-categories" element={<AdminSpecialtyCategoriesScreen />} />
                <Route path="usps" element={<AdminUspsScreen />} />
                <Route path="quests" element={<AdminQuestsScreen />} />
                <Route path="seasons" element={<AdminSeasonsScreen />} />
                <Route path="events" element={<Navigate to="/admin/event-types" replace />} />
                <Route path="event-types" element={<AdminEventTypesScreen />} />
                <Route path="teams" element={<AdminTeamsScreen />} />
                <Route path="meetings" element={<AdminMeetingsScreen />} />
                <Route path="collab" element={<AdminCollabScreen />} />
                <Route path="card" element={<AdminCardSettingsScreen />} />
                <Route path="points" element={<AdminPointsScreen />} />
                <Route path="oneonone-history" element={<AdminOneOnOneHistoryScreen />} />
                <Route path="usage-report" element={<AdminUsageReportScreen />} />
                <Route path="stats" element={<AdminStatsScreen />} />
                <Route path="training" element={<AdminTrainingScreen />} />
                <Route path="stats/members/:personKey" element={<AdminStatsMemberScreen />} />
                <Route path="email-templates" element={<AdminEmailTemplatesScreen />} />
                <Route path="broadcasts" element={<AdminBroadcastsScreen />} />
                <Route path="settings" element={<AdminSettingsScreen />} />
                <Route path="support-teams" element={<AdminSupportTeamsScreen />} />
              </Route>
            </Route>

            <Route path="*" element={<Navigate to="/home" replace />} />
          </Routes>
          </AppErrorBoundary>
        </AppWithMe>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
