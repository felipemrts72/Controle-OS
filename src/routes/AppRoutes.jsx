import {FinancePage} from '../pages/FinancePage.jsx';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { NotificationsPage } from '../calendar/Notifications.jsx';
const CalendarPage = lazy(() => import('../calendar/CalendarPage.jsx'));
const PontoSettings = lazy(() => import('../tvPonto/Settings.jsx'));
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AppLayout } from '../components/AppLayout/AppLayout.jsx';
import { api, clearSession, getStoredToken, getStoredUser, onSessionCleared, setSession } from '../services/api.js';
import { LoginPage } from '../pages/LoginPage/LoginPage.jsx';
import { RegisterPage } from '../pages/RegisterPage/RegisterPage.jsx';
import { DashboardPage } from '../pages/DashboardPage/DashboardPage.jsx';
import { InternalOrdersPage } from '../pages/InternalOrdersPage/InternalOrdersPage.jsx';
import { InternalOrderCreatePage } from '../pages/InternalOrderCreatePage/InternalOrderCreatePage.jsx';
import { InternalOrderEditPage } from '../pages/InternalOrderEditPage/InternalOrderEditPage.jsx';
import { InternalOrderDetailPage } from '../pages/InternalOrderDetailPage/InternalOrderDetailPage.jsx';
import { ProductsPage } from '../pages/ProductsPage/ProductsPage.jsx';
import { ProductTypesPage } from '../pages/ProductTypesPage/ProductTypesPage.jsx';
import { ProductFormPage } from '../pages/ProductFormPage/ProductFormPage.jsx';
import { SectorsPage } from '../pages/SectorsPage/SectorsPage.jsx';
import { SectorTvPage } from '../pages/SectorTvPage/SectorTvPage.jsx';
import { ServicesPage } from '../pages/ServicesPage/ServicesPage.jsx';
import { ShippingPage } from '../pages/ShippingPage/ShippingPage.jsx';
import { LabelQueuePage } from '../pages/LabelQueuePage/LabelQueuePage.jsx';
import { ShippingAuditPage } from '../pages/ShippingAuditPage/ShippingAuditPage.jsx';
import { OrderHistoryPage } from '../pages/OrderHistoryPage/OrderHistoryPage.jsx';
import { UsersPage } from '../pages/UsersPage/UsersPage.jsx';
import { RolesPage } from '../pages/RolesPage/RolesPage.jsx';
import { EmployeesPage } from '../pages/EmployeesPage/EmployeesPage.jsx';
import { EmployeeQuickCreatePage } from '../pages/EmployeesPage/EmployeeQuickCreatePage.jsx';
import { EmployeeCreatePage } from '../pages/EmployeesPage/EmployeeCreatePage.jsx';
import { EmployeeDetailPage } from '../pages/EmployeesPage/EmployeeDetailPage.jsx';
import { EmployeePaymentsPage } from '../pages/EmployeesPage/EmployeePaymentsPage.jsx';
import { SalaryStandardsPage } from '../pages/EmployeesPage/SalaryStandardsPage.jsx';
import { AdvancesPage } from '../pages/AdvancesPage/AdvancesPage.jsx';
import { VacationsPage } from '../pages/VacationsPage/VacationsPage.jsx';
import { HolidaysPage } from '../pages/HolidaysPage.jsx';
import { AdvanceSummaryPage } from '../pages/AdvancesPage/AdvanceSummaryPage.jsx';
import { AdvancesReportsPage } from '../pages/AdvancesPage/AdvancesReportsPage.jsx';
import { AdvanceGeneralReportPage } from '../pages/AdvancesPage/AdvanceGeneralReportPage.jsx';
import { AdvanceIndividualReportPage } from '../pages/AdvancesPage/AdvanceIndividualReportPage.jsx';
import { CompanySettingsPage } from '../pages/CompanySettingsPage/CompanySettingsPage.jsx';
import { MeasurementUnitsPage } from '../pages/MeasurementUnitsPage.jsx';
import { ProductOrganizationPage } from '../pages/ProductOrganizationPage.jsx';
import { ProductDuplicatesPage } from '../pages/ProductDuplicatesPage.jsx';
import { CommercialLinkReviewPage } from '../pages/CommercialLinkReviewPage.jsx';
import { ProductOrganizationHistoryPage } from '../pages/ProductOrganizationHistoryPage.jsx';
import { UnitNormalizationPage } from '../pages/UnitNormalizationPage.jsx';
import { ProductMergeHistoryPage } from '../pages/ProductMergeHistoryPage.jsx';
import { configureCommercialUnits } from '../../shared/commercialQuantity.js';
import { AwardsPage } from '../pages/AwardsPage/AwardsPage.jsx';
import { PurchasesPage } from '../pages/PurchasesPage/PurchasesPage.jsx';
import { CustomersPage } from '../pages/CommercialCustomersPage/CustomersPage.jsx';
import { CustomerFormPage } from '../pages/CommercialCustomersPage/CustomerFormPage.jsx';
import { QuotesPage } from '../pages/CommercialQuotesPage/QuotesPage.jsx';
import { QuoteFormPage } from '../pages/CommercialQuotesPage/QuoteFormPage.jsx';
import { QuoteDetailPage } from '../pages/CommercialQuotesPage/QuoteDetailPage.jsx';
import { CatalogPage } from '../pages/CommercialCatalogPage/CatalogPage.jsx';
import { CatalogEditorPage } from '../pages/CommercialCatalogPage/CatalogEditorPage.jsx';
import { SalesPage } from '../pages/CommercialSalesPage/SalesPage.jsx';
import { SaleDetailPage } from '../pages/CommercialSalesPage/SaleDetailPage.jsx';
import { canAccessPermission, getDefaultRoute } from '../utils/permissions.js';

function SignInRedirect() {
  const {pathname, search, hash} = useLocation();
  return <Navigate to="/entrar" state={{returnTo: pathname + search + hash}} replace />;
}
function ProtectedRoute({ children }) {
  return getStoredUser() ? children : <SignInRedirect />;
}

function RoleRoute({ permission, children }) {
  const user = getStoredUser();
  if (!user) return <SignInRedirect />;
  if (canAccessPermission(user, permission)) return children;
  return <AccessDenied />;
}

function AccessDenied() {
  return (
    <section className="page">
      <div className="panel">
        <h1 className="page__title">Acesso não permitido</h1>
      </div>
    </section>
  );
}

function SessionLoading() {
  return (
    <main className="session-loading" aria-live="polite" aria-busy="true">
      <div className="session-loading__card">
        <div className="session-loading__mark" aria-hidden="true">OP</div>
        <div>
          <strong className="session-loading__brand">OliMen Gestão</strong>
          <p className="session-loading__text">Validando sessao...</p>
        </div>
        <span className="session-loading__spinner" aria-hidden="true" />
      </div>
    </main>
  );
}

export function AppRoutes() {
  const [isCheckingSession, setIsCheckingSession] = useState(() => Boolean(getStoredToken()));
  const didCheckSession = useRef(false);

  useEffect(() => {
    const removeSessionListener = onSessionCleared(() => {
      setIsCheckingSession(false);
    });

    if (didCheckSession.current) return removeSessionListener;
    didCheckSession.current = true;

    async function validateStoredSession() {
      const token = getStoredToken();
      if (!token) {
        clearSession();
        setIsCheckingSession(false);
        return;
      }

      try {
        const response = await api.get('/auth/me');
        setSession(token, response.data.user);
        const units=await api.get('/measurement-units');
        configureCommercialUnits(units.data);
      } catch (error) {
        if (error.response?.status === 401 && getStoredToken()) clearSession();
      } finally {
        setIsCheckingSession(false);
      }
    }

    validateStoredSession();
    return removeSessionListener;
  }, []);

  if (isCheckingSession) return <SessionLoading />;

  return (
    <Routes>
      <Route path="/entrar" element={<LoginPage />} />
      <Route path="/registrar" element={<RegisterPage />} />
      <Route path="/tv" element={<RoleRoute permission="tv.view"><SectorTvPage /></RoleRoute>} />
      <Route path="/painel-tv" element={<Navigate to="/tv" replace />} />
      <Route path="/tv/:setorSlug" element={<RoleRoute permission="tv.view"><SectorTvPage /></RoleRoute>} />
      <Route path="/vales/:id/resumo" element={<RoleRoute permission="advances.view"><AdvanceSummaryPage /></RoleRoute>} />
      <Route path="/vales/relatorios/geral" element={<RoleRoute permission="advances.reports.general"><AdvanceGeneralReportPage /></RoleRoute>} />
      <Route path="/vales/relatorios/individual/:employeeId" element={<RoleRoute permission="advances.reports.individual"><AdvanceIndividualReportPage /></RoleRoute>} />
      <Route path="/" element={<ProtectedRoute><Navigate to={getDefaultRoute(getStoredUser())} replace /></ProtectedRoute>} />
      <Route
        element={(
          <ProtectedRoute>
            <AppLayout />
          </ProtectedRoute>
        )}
      >
        <Route path="/calendario" element={<Suspense fallback={<p>Carregando calendário…</p>}><CalendarPage /></Suspense>} />
        <Route path="/notificacoes" element={<NotificationsPage />} />
        <Route path="/dashboard" element={<RoleRoute permission="dashboard.view"><DashboardPage /></RoleRoute>} />
        <Route path="/comercial/clientes" element={<RoleRoute permission="commercial.customers.view"><CustomersPage /></RoleRoute>} />
        <Route path="/comercial/clientes/novo" element={<RoleRoute permission="commercial.customers.create"><CustomerFormPage mode="create" /></RoleRoute>} />
        <Route path="/comercial/clientes/:id/editar" element={<RoleRoute permission="commercial.customers.edit"><CustomerFormPage mode="edit" /></RoleRoute>} />
        <Route path="/comercial/clientes/:id" element={<RoleRoute permission="commercial.customers.view"><CustomerFormPage mode="view" /></RoleRoute>} />
        <Route path="/comercial/orcamentos" element={<RoleRoute permission="commercial.quotes.view"><QuotesPage /></RoleRoute>} />
        <Route path="/comercial/orcamentos/novo" element={<RoleRoute permission="commercial.quotes.create"><QuoteFormPage mode="create" /></RoleRoute>} />
        <Route path="/comercial/orcamentos/antigos/:id" element={<RoleRoute permission="commercial.quotes.view"><QuoteDetailPage legacy /></RoleRoute>} />
        <Route path="/comercial/orcamentos/:id/editar" element={<RoleRoute permission="commercial.quotes.edit"><QuoteFormPage mode="edit" /></RoleRoute>} />
        <Route path="/comercial/orcamentos/:id" element={<RoleRoute permission="commercial.quotes.view"><QuoteDetailPage /></RoleRoute>} />
        <Route path="/comercial/vendas" element={<RoleRoute permission="commercial.sales.view"><SalesPage /></RoleRoute>} />
        <Route path="/comercial/vendas/:id" element={<RoleRoute permission="commercial.sales.view"><SaleDetailPage /></RoleRoute>} />
        <Route path="/comercial/catalogo" element={<RoleRoute permission="commercial.catalog.view"><CatalogPage /></RoleRoute>} />
        <Route path="/comercial/catalogo/novo" element={<RoleRoute permission="commercial.catalog.create"><CatalogEditorPage /></RoleRoute>} />
        <Route path="/comercial/catalogo/:commercialProductId" element={<RoleRoute permission="commercial.catalog.view"><CatalogEditorPage /></RoleRoute>} />
        <Route path="/os" element={<RoleRoute permission="orders.view"><InternalOrdersPage /></RoleRoute>} />
        <Route path="/os/nova" element={<RoleRoute permission="orders.create"><InternalOrderCreatePage /></RoleRoute>} />
        <Route path="/os/:id/editar" element={<RoleRoute permission="orders.edit"><InternalOrderEditPage /></RoleRoute>} />
        <Route path="/os/:id" element={<RoleRoute permission="orders.view"><InternalOrderDetailPage /></RoleRoute>} />
        <Route path="/produtos" element={<RoleRoute permission="products.view"><ProductsPage /></RoleRoute>} />
        <Route path="/organizacao-cadastral" element={<RoleRoute permission="products.organization.manage"><ProductOrganizationPage /></RoleRoute>} />
        <Route path="/organizacao-cadastral/duplicidades" element={<RoleRoute permission="products.organization.manage"><ProductDuplicatesPage /></RoleRoute>} />
        <Route path="/organizacao-cadastral/vinculos" element={<RoleRoute permission="products.organization.manage"><CommercialLinkReviewPage /></RoleRoute>} />
        <Route path="/organizacao-cadastral/historico" element={<RoleRoute permission="products.organization.manage"><ProductOrganizationHistoryPage /></RoleRoute>} />
        <Route path="/organizacao-cadastral/unidades" element={<RoleRoute permission="products.organization.manage"><UnitNormalizationPage /></RoleRoute>} />
        <Route path="/organizacao-cadastral/mesclagens" element={<RoleRoute permission="products.merge.manage"><ProductMergeHistoryPage /></RoleRoute>} />
        <Route path="/produtos/tipos" element={<RoleRoute permission="products.types.manage"><ProductTypesPage /></RoleRoute>} />
        <Route path="/produtos/novo" element={<RoleRoute permission="products.create"><ProductFormPage /></RoleRoute>} />
        <Route path="/produtos/:id" element={<RoleRoute permission="products.edit"><ProductFormPage /></RoleRoute>} />
        <Route path="/setores" element={<RoleRoute permission="sectors.view"><SectorsPage /></RoleRoute>} />
        <Route path="/servicos" element={<RoleRoute permission="services.view"><ServicesPage /></RoleRoute>} />
        <Route path="/expedicao" element={<RoleRoute permission="shipping.view"><ShippingPage /></RoleRoute>} />
        <Route path="/fila-etiquetas" element={<RoleRoute permission="labels.view"><LabelQueuePage /></RoleRoute>} />
        <Route path="/auditoria-expedicoes" element={<RoleRoute permission="shipping.audit.view"><ShippingAuditPage /></RoleRoute>} />
        <Route path="/historico-ordens" element={<RoleRoute permission="orders.history.view"><OrderHistoryPage /></RoleRoute>} />
        <Route path="/usuarios" element={<RoleRoute permission="users.view"><UsersPage /></RoleRoute>} />
        <Route path="/roles" element={<RoleRoute permission="roles.view"><RolesPage /></RoleRoute>} />
        <Route path="/configuracoes/empresa" element={<RoleRoute permission="company_settings.view"><CompanySettingsPage /></RoleRoute>} />
        <Route path="/configuracoes/unidades" element={<RoleRoute permission="measurement_units.manage"><MeasurementUnitsPage /></RoleRoute>} />
        <Route path="/configuracoes/ponto-tvs" element={<RoleRoute permission="company_settings.edit"><Suspense fallback={<p>Carregando programação…</p>}><PontoSettings /></Suspense></RoleRoute>} />
        <Route path="/premios" element={<RoleRoute permission="awards.view"><AwardsPage /></RoleRoute>} />
        <Route path="/funcionarios" element={<RoleRoute permission="employees.view"><EmployeesPage /></RoleRoute>} />
        <Route path="/funcionarios/novo" element={<RoleRoute permission="employees.create"><EmployeeCreatePage /></RoleRoute>} />
        <Route path="/funcionarios/cadastro-rapido" element={<RoleRoute permission="employees.create"><EmployeeQuickCreatePage /></RoleRoute>} />
        <Route path="/funcionarios/:id" element={<RoleRoute permission="employees.view"><EmployeeDetailPage /></RoleRoute>} />
        <Route path="/administrativo/pagamentos" element={<RoleRoute permission="employees.salary.view"><EmployeePaymentsPage /></RoleRoute>} />
        <Route path="/administrativo/pagamentos/novo" element={<RoleRoute permission="employees.salary.view"><EmployeePaymentsPage mode="create" /></RoleRoute>} />
        <Route path="/administrativo/pagamentos/:id" element={<RoleRoute permission="employees.salary.view"><EmployeePaymentsPage /></RoleRoute>} />
        <Route path="/administrativo/cargos-salarios" element={<RoleRoute permission="employees.salary_standards.view"><SalaryStandardsPage /></RoleRoute>} />
        <Route path="/ferias" element={<RoleRoute permission="vacations.view"><VacationsPage /></RoleRoute>} />
        <Route path="/feriados" element={<RoleRoute permission="vacations.view"><HolidaysPage /></RoleRoute>} />
        <Route path="/ferias/:employeeId" element={<RoleRoute permission="vacations.view"><VacationsPage /></RoleRoute>} />
        <Route path="/vales" element={<RoleRoute permission="advances.view"><AdvancesPage /></RoleRoute>} />
        <Route path="/vales/relatorios" element={<RoleRoute permission="advances.reports.view"><AdvancesReportsPage /></RoleRoute>} />
        <Route path="/vales/:id" element={<RoleRoute permission="advances.view"><AdvancesPage /></RoleRoute>} />
        <Route path="/compras" element={<RoleRoute permission="purchases.view"><PurchasesPage section="overview" /></RoleRoute>} />
        <Route path="/compras/solicitacoes" element={<RoleRoute permission="purchases.view"><PurchasesPage section="requests" /></RoleRoute>} />
        <Route path="/compras/aprovacoes" element={<RoleRoute permission="purchases.approve"><PurchasesPage section="approvals" /></RoleRoute>} />
        <Route path="/compras/cotacoes" element={<RoleRoute permission="purchases.view"><PurchasesPage section="quotes" /></RoleRoute>} />
        <Route path="/compras/pedidos" element={<RoleRoute permission="purchases.view"><PurchasesPage section="orders" /></RoleRoute>} />
        <Route path="/compras/recebimentos" element={<RoleRoute permission="purchases.receive"><PurchasesPage section="receipts" /></RoleRoute>} />
        <Route path="/compras/fornecedores" element={<RoleRoute permission="suppliers.view"><PurchasesPage section="suppliers" /></RoleRoute>} />
        <Route path="/compras/grupos" element={<RoleRoute permission="supplier_groups.manage"><PurchasesPage section="groups" /></RoleRoute>} />
        <Route path="/financeiro/:section" element={<RoleRoute permission="finance.view"><FinancePage /></RoleRoute>} />
        <Route path="/acesso-negado" element={<AccessDenied />} />
      </Route>
    </Routes>
  );
}
