import "@/App.css";
import "@/index.css";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { Toaster } from "sonner";
import LoginPage from "@/pages/LoginPage";
import MarathonSelectPage from "@/pages/MarathonSelectPage";
import DashboardPage from "@/pages/DashboardPage";
import LeadsPage from "@/pages/LeadsPage";
import LeadsOverviewPage from "@/pages/LeadsOverviewPage";
import PaymentsOverviewPage from "@/pages/PaymentsOverviewPage";
import MarathonPage from "@/pages/MarathonPage";
import PromisesPage from "@/pages/PromisesPage";
import RankingPage from "@/pages/RankingPage";
import ReportsPage from "@/pages/ReportsPage";
import UsersPage from "@/pages/UsersPage";
import ObjectivesPage from "@/pages/ObjectivesPage";
import MethodologyPage from "@/pages/MethodologyPage";
import AttendancePage from "@/pages/AttendancePage";
import PaymentsPage from "@/pages/PaymentsPage";
import CommissionsPage from "@/pages/CommissionsPage";
import PayrollAdminPage from "@/pages/PayrollAdminPage";
import PayrollSummaryPage from "@/pages/PayrollSummaryPage";
import ProfilePage from "@/pages/ProfilePage";
import CertificatsPage from "@/pages/CertificatsPage";
import CertificatCoursePage from "@/pages/CertificatCoursePage";
import VerifyCertificatePage from "@/pages/VerifyCertificatePage";
import ChooseModulePage from "@/pages/ChooseModulePage";
import FinanceCoursesPage from "@/pages/FinanceCoursesPage";
import FinanceCourseDetailPage from "@/pages/FinanceCourseDetailPage";
import FinanceDespensesPage from "@/pages/FinanceDespensesPage";
import FinanceCaixaPage from "@/pages/FinanceCaixaPage";
import FinanceCursosPage from "@/pages/FinanceCursosPage";
import PedagogieHomePage from "@/pages/PedagogieHomePage";
import PresenceCoursesPage from "@/pages/PresenceCoursesPage";
import PresenceCourseDetailPage from "@/pages/PresenceCourseDetailPage";
import ProgrammeCoursesPage from "@/pages/ProgrammeCoursesPage";
import ProgrammeCourseDetailPage from "@/pages/ProgrammeCourseDetailPage";
import MesCoursProfesseurPage from "@/pages/MesCoursProfesseurPage";
import ProfesseurProgramPage from "@/pages/ProfesseurProgramPage";
import ProfesseurFinanceCoursesPage from "@/pages/ProfesseurFinanceCoursesPage";
import ProfesseurFinanceCourseDetailPage from "@/pages/ProfesseurFinanceCourseDetailPage";
import VendeurHomePage from "@/pages/VendeurHomePage";
import TasksPage from "@/pages/TasksPage";
import DocumentsPage from "@/pages/DocumentsPage";
import AppLayout from "@/components/AppLayout";
import FinanceLayout from "@/components/FinanceLayout";
import PedagogieLayout from "@/components/PedagogieLayout";
import ProfesseurLayout from "@/components/ProfesseurLayout";
import VendeurCommissionLayout from "@/components/VendeurCommissionLayout";

function ProtectedRoute({ children }) {
  const { user, loading, selectedMarathon, isProfesseur, isDirecteurPedagogique } = useAuth();
  if (loading) return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="w-8 h-8 border-3 border-emerald-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );
  if (!user) return <Navigate to="/login" />;
  // This whole layout is the CRM Commercial section (Dashboard, Leads,
  // Utilisateurs, Payroll...) — neither the professeur nor the Directeur
  // Pédagogique need it, so a direct link/URL there sends them back to their
  // own module instead of letting them in.
  if (isProfesseur) return <Navigate to="/mon-programme" />;
  if (isDirecteurPedagogique) return <Navigate to="/pedagogie" />;
  return children;
}

function MarathonRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" />;
  return children;
}

// The CRM Commercial (marathon list, leads, ranking...) isn't part of the
// professeur's or Directeur Pédagogique's job — they're routed to their own
// module instead of ever landing in it, even by typing the URL directly.
// The one exception is the marathon picker itself: a professeur granted
// canViewCommercial needs it to choose which marathon their read-only
// Dashboard/Leads/Classement tabs (under /mon-programme) are scoped to.
function CommercialRoute({ children }) {
  const { user, loading, isProfesseur, isDirecteurPedagogique, canViewCommercial } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" />;
  if (isProfesseur && !canViewCommercial) return <Navigate to="/mon-programme" />;
  if (isDirecteurPedagogique) return <Navigate to="/pedagogie" />;
  return children;
}

// Read-only window into the commercial side (all vendors' leads, dashboard,
// ranking), reached from within the professeur's own module — never grants
// any write/edit/transfer action there, those stay admin-only.
function CommercialViewRoute({ children }) {
  const { user, loading, canViewCommercial } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" />;
  if (!canViewCommercial) return <Navigate to="/mon-programme" />;
  return children;
}

function FinanceRoute({ children }) {
  const { user, loading, canAccessFinance } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" />;
  if (!canAccessFinance) return <Navigate to="/select-marathon" />;
  return children;
}

// The real cash position is company-wide (not scoped per course), so it's
// kept out of reach of limited finance viewers like a professeur granted
// finance_viewer_ids on just one or two courses — admin only.
function AdminFinanceRoute({ children }) {
  const { user, loading, isAdmin } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" />;
  if (!isAdmin) return <Navigate to="/finance" />;
  return children;
}

function PedagogieRoute({ children }) {
  const { user, loading, canAccessPedagogie } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" />;
  if (!canAccessPedagogie) return <Navigate to="/select-marathon" />;
  return children;
}

function ProfesseurRoute({ children }) {
  const { user, loading, isProfesseur } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" />;
  if (!isProfesseur) return <Navigate to="/select-marathon" />;
  return children;
}

// Tasks are reachable by anyone logged in, regardless of role — not nested
// under any of the role-specific layouts/redirects above.
function AuthRequiredRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" />;
  return children;
}

// Documents (contrats, flyers...) is reachable only from inside
// Productivité, and only for whoever can manage tasks there — anyone else
// hitting the URL directly is sent back to Productivité instead.
function ManagerRoute({ children }) {
  const { user, loading, canManageTasks } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" />;
  if (!canManageTasks) return <Navigate to="/taches" />;
  return children;
}

function VendeurRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) return null;
  if (!user) return <Navigate to="/login" />;
  if (user.role !== 'vendeur') return <Navigate to="/select-marathon" />;
  return children;
}

function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        <Toaster position="top-right" richColors />
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/verificar/:id" element={<VerifyCertificatePage />} />
          <Route path="/select-marathon" element={
            <CommercialRoute><MarathonSelectPage /></CommercialRoute>
          } />
          <Route path="/choose-module" element={
            <MarathonRoute><ChooseModulePage /></MarathonRoute>
          } />
          <Route path="/finance" element={
            <FinanceRoute><FinanceLayout /></FinanceRoute>
          }>
            <Route index element={<FinanceCoursesPage />} />
            <Route path="despesas" element={<FinanceDespensesPage />} />
            <Route path="caixa" element={<AdminFinanceRoute><FinanceCaixaPage /></AdminFinanceRoute>} />
            <Route path="cursos" element={<AdminFinanceRoute><FinanceCursosPage /></AdminFinanceRoute>} />
            <Route path=":marathonId" element={<FinanceCourseDetailPage />} />
          </Route>
          <Route path="/pedagogie" element={
            <PedagogieRoute><PedagogieLayout /></PedagogieRoute>
          }>
            <Route index element={<PedagogieHomePage />} />
            <Route path="presence" element={<PresenceCoursesPage />} />
            <Route path="presence/:marathonId" element={<PresenceCourseDetailPage />} />
            <Route path="programme" element={<ProgrammeCoursesPage />} />
            <Route path="programme/:marathonId" element={<ProgrammeCourseDetailPage />} />
          </Route>
          <Route path="/mon-programme" element={
            <ProfesseurRoute><ProfesseurLayout /></ProfesseurRoute>
          }>
            <Route index element={<MesCoursProfesseurPage />} />
            <Route path="finance" element={<ProfesseurFinanceCoursesPage />} />
            <Route path="finance/:marathonId" element={<ProfesseurFinanceCourseDetailPage />} />
            <Route path="dashboard" element={<CommercialViewRoute><DashboardPage /></CommercialViewRoute>} />
            <Route path="leads" element={<CommercialViewRoute><LeadsOverviewPage /></CommercialViewRoute>} />
            <Route path="paiements" element={<CommercialViewRoute><PaymentsOverviewPage /></CommercialViewRoute>} />
            <Route path="classement" element={<CommercialViewRoute><RankingPage /></CommercialViewRoute>} />
            <Route path=":marathonId" element={<ProfesseurProgramPage />} />
          </Route>
          <Route path="/vendeur-home" element={
            <VendeurRoute><VendeurHomePage /></VendeurRoute>
          } />
          <Route path="/taches" element={
            <AuthRequiredRoute><TasksPage /></AuthRequiredRoute>
          } />
          <Route path="/documents" element={
            <ManagerRoute><DocumentsPage /></ManagerRoute>
          } />
          <Route path="/paiement-commission" element={
            <VendeurRoute><VendeurCommissionLayout /></VendeurRoute>
          }>
            <Route index element={<CommissionsPage />} />
          </Route>
          <Route path="/" element={
            <ProtectedRoute><AppLayout /></ProtectedRoute>
          }>
            <Route index element={<DashboardPage />} />
            <Route path="leads" element={<LeadsPage />} />
            <Route path="promesses" element={<PromisesPage />} />
            <Route path="marathons" element={<MarathonPage />} />
            <Route path="ranking" element={<RankingPage />} />
            <Route path="rapports" element={<ReportsPage />} />
            <Route path="utilisateurs" element={<UsersPage />} />
            <Route path="objectifs" element={<ObjectivesPage />} />
            <Route path="methodologie" element={<MethodologyPage />} />
            <Route path="presence" element={<AttendancePage />} />
            <Route path="paiements" element={<PaymentsPage />} />
            <Route path="commissions" element={<CommissionsPage />} />
            <Route path="payroll" element={<PayrollAdminPage />} />
            <Route path="payroll/resume" element={<PayrollSummaryPage />} />
            <Route path="certificats" element={<CertificatsPage />} />
            <Route path="certificats/:marathonId" element={<CertificatCoursePage />} />
            <Route path="profile" element={<ProfilePage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}

export default App;
