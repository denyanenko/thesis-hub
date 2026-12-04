import { Route, Routes } from 'react-router-dom';
import Layout from './components/Layout';
import HomePage from './pages/HomePage';
import LoginPage from './pages/LoginPage';
import ForgotPasswordPage from './pages/ForgotPasswordPage';
import ResetPasswordPage from './pages/ResetPasswordPage';
import ConfirmEmailChangePage from './pages/ConfirmEmailChangePage';
import EmergencyEmailLockPage from './pages/EmergencyEmailLockPage';
import EmergencyPasswordLockPage from './pages/EmergencyPasswordLockPage';
import ProfilePage from './pages/ProfilePage';
import PublicProfilePage from './pages/PublicProfilePage';
import CampaignsPage from './pages/CampaignsPage';
import CampaignWorkspacePage from './pages/CampaignWorkspacePage';
import CalendarPage from './pages/CalendarPage';
import ChatsPage from './pages/ChatsPage';
import OrgStructurePage from './pages/OrgStructurePage';
import SpecialtiesPage from './pages/SpecialtiesPage';
import EducationalProgramsPage from './pages/EducationalProgramsPage';
import GroupsPage from './pages/GroupsPage';
import UsersPage from './pages/UsersPage';
import InvitationsPage from './pages/InvitationsPage';
import ReviewCriteriaPage from './pages/ReviewCriteriaPage';
import AcceptInvitationPage from './pages/AcceptInvitationPage';
import ForbiddenPage from './pages/ForbiddenPage';
import NotFoundPage from './pages/NotFoundPage';
import ProtectedRoute from './auth/ProtectedRoute';
import { ChatRealtimeProvider } from './chats/ChatRealtimeProvider';

export default function App() {
    return (
        <ChatRealtimeProvider>
            <Routes>
                {/* Повноекранний інтерфейс чатів без футера */}
                <Route element={<ProtectedRoute />}>
                    <Route element={<Layout showFooter={false} fullHeight />}>
                        <Route path="chats" element={<ChatsPage />} />
                        <Route path="chats/:roomId" element={<ChatsPage />} />
                    </Route>
                </Route>

                <Route element={<Layout />}>
                    <Route index element={<HomePage />} />
                    <Route path="login" element={<LoginPage />} />
                    <Route path="forgot-password" element={<ForgotPasswordPage />} />
                    <Route path="reset-password" element={<ResetPasswordPage />} />
                    <Route path="accept-invitation" element={<AcceptInvitationPage />} />
                    <Route path="confirm-email-change" element={<ConfirmEmailChangePage />} />
                    <Route path="emergency-email-lock" element={<EmergencyEmailLockPage />} />
                    <Route
                        path="emergency-password-lock"
                        element={<EmergencyPasswordLockPage />}
                    />
                    <Route path="forbidden" element={<ForbiddenPage />} />
                    {/* Для будь-якого залогіненого */}
                    <Route element={<ProtectedRoute />}>
                        <Route path="profile" element={<ProfilePage />} />
                        <Route path="users/:id" element={<PublicProfilePage />} />
                        <Route path="supervisors/:id" element={<PublicProfilePage />} />
                        <Route path="campaigns" element={<CampaignsPage />} />
                        <Route path="campaigns/:id" element={<CampaignWorkspacePage />} />
                        <Route path="calendar" element={<CalendarPage />} />
                    </Route>

                    {/* Адміністрування */}
                    <Route element={<ProtectedRoute roles={['admin']} />}>
                        <Route path="admin/org-structure" element={<OrgStructurePage />} />
                        <Route path="admin/specialties" element={<SpecialtiesPage />} />
                        <Route
                            path="admin/educational-programs"
                            element={<EducationalProgramsPage />}
                        />
                        <Route path="admin/groups" element={<GroupsPage />} />
                        <Route path="admin/users" element={<UsersPage />} />
                        <Route path="admin/invitations" element={<InvitationsPage />} />
                        <Route path="admin/review-criteria" element={<ReviewCriteriaPage />} />
                    </Route>
                    <Route path="*" element={<NotFoundPage />} />
                </Route>
            </Routes>
        </ChatRealtimeProvider>
    );
}
