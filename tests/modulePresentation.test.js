import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  NAVIGATION_ENTRIES,
  PERMISSION_PRESENTATION,
  getNavigationItemsInOrder,
  getVisibleNavigation,
  isNavigationItemActive,
} from '../src/config/modulePresentation.js';
import { canAccessPermission, getDefaultRoute } from '../src/utils/permissions.js';
import { PERMISSIONS } from '../backend/src/services/permissionService.js';

const userWith = (...permissions) => ({ role_slug: 'synthetic', permissions });

test('apresentação central inclui Clientes, Orçamentos, Vendas e Catálogo no Comercial', () => {
  assert.equal(Object.keys(PERMISSION_PRESENTATION).length, PERMISSIONS.length);
  assert.deepEqual(NAVIGATION_ENTRIES.map((entry) => entry.label), [
    'Dashboard', 'Calendário', 'Produção', 'Estoque', 'Comercial', 'Compras', 'Expedição', 'Administrativo', 'Financeiro', 'Configurações',
  ]);
  assert.deepEqual(NAVIGATION_ENTRIES.find(entry=>entry.id==='administrative').items.slice(0,3).map(item=>item.label),['Funcionários','Pagamentos de funcionários','Cargos e salários']);
  assert.deepEqual(NAVIGATION_ENTRIES.find((entry) => entry.id === 'commercial').items.map((item) => item.label), ['Clientes', 'Orçamentos', 'Vendas', 'Catálogo']);
  assert.deepEqual(NAVIGATION_ENTRIES.find((entry) => entry.id === 'stock').items.map((item) => item.label), ['Produtos']);
  assert.equal(NAVIGATION_ENTRIES[0].type, 'link');
});

test('nomes visuais preservam os códigos técnicos', () => {
  assert.equal(PERMISSION_PRESENTATION['commercial.customers.view'].module, 'Comercial');
  assert.equal(PERMISSION_PRESENTATION['orders.create'].name, 'Criar ordem de produção');
  assert.equal(PERMISSION_PRESENTATION['tv.view'].module, 'Produção');
  assert.equal(PERMISSION_PRESENTATION['roles.manage'].name, 'Gerenciar perfis');
  assert.equal(PERMISSION_PRESENTATION['labels.view'].module, 'Expedição');
  assert.equal(PERMISSION_PRESENTATION['sectors.view'].subdivision, 'Setores');
});

test('catálogo técnico e apresentação compartilham nomes, descrições e módulos', () => {
  assert.equal(PERMISSIONS.length, Object.keys(PERMISSION_PRESENTATION).length);
  PERMISSIONS.forEach((item) => {
    assert.equal(item.name, PERMISSION_PRESENTATION[item.code].name, item.code);
    assert.equal(item.group_name, PERMISSION_PRESENTATION[item.code].module, item.code);
    assert.match(item.description, /^Permite .+\.$/, item.code);
  });
});

test('sidebar oculta itens e módulos sem permissão', () => {
  const commercial = getVisibleNavigation(userWith('commercial.customers.view'), canAccessPermission);
  assert.deepEqual(commercial.map((entry) => entry.label), ['Calendário', 'Comercial']);
  assert.deepEqual(commercial[1].items.map((item) => item.label), ['Clientes']);
  const receiver = getVisibleNavigation(userWith('purchases.receive'), canAccessPermission);
  assert.deepEqual(receiver.map((entry) => entry.label), ['Calendário', 'Compras']);
  assert.deepEqual(receiver[1].items.map((item) => item.label), ['Recebimentos']);

  const noPermissions = getVisibleNavigation(userWith(), canAccessPermission);
  assert.deepEqual(noPermissions.map(e=>e.label), ['Calendário']);

  const buyer = getVisibleNavigation(userWith('purchases.view'), canAccessPermission);
  assert.deepEqual(buyer.map((entry) => entry.label), ['Calendário', 'Compras']);
  assert.equal(buyer[1].items.some((item) => item.label === 'Recebimentos'), false);
  assert.equal(buyer[1].items.some((item) => item.label === 'Aprovações'), false);

  const stockkeeper = getVisibleNavigation(userWith('products.view'), canAccessPermission);
  assert.deepEqual(stockkeeper.map((entry) => entry.label), ['Calendário', 'Estoque']);
  assert.deepEqual(stockkeeper[1].items.map((item) => item.label), ['Produtos']);

  const warehouseProfile = getVisibleNavigation(userWith(
    'products.view', 'products.create', 'products.edit', 'purchases.view',
    'purchases.create_request', 'purchase_quotes.create', 'suppliers.view',
  ), canAccessPermission);
  assert.equal(warehouseProfile.some((entry) => entry.label === 'Estoque'), true);
  assert.equal(warehouseProfile.some((entry) => entry.label === 'Compras'), true);
  assert.equal(warehouseProfile.some((entry) => entry.label === 'Configurações'), false);
  assert.equal(warehouseProfile.some((entry) => entry.items?.some((item) => item.label === 'Setores')), false);
});

test('rota padrão prioriza Orçamentos e respeita os demais acessos', () => {
  assert.equal(getDefaultRoute(userWith('dashboard.view', 'purchases.view')), '/dashboard');
  assert.equal(getDefaultRoute(userWith('commercial.customers.view')), '/comercial/clientes');
  assert.equal(getDefaultRoute(userWith('commercial.quotes.view')), '/comercial/orcamentos');
  assert.equal(getDefaultRoute(userWith('commercial.catalog.view')), '/comercial/catalogo');
  assert.equal(getDefaultRoute(userWith('commercial.sales.view')), '/comercial/vendas');
  assert.equal(getDefaultRoute(userWith('purchases.approve')), '/compras/aprovacoes');
  assert.equal(getDefaultRoute(userWith('purchases.receive')), '/compras/recebimentos');
  assert.equal(getDefaultRoute(userWith('shipping.audit.view')), '/auditoria-expedicoes');
  assert.equal(getDefaultRoute(userWith('sectors.view')), '/setores');
  assert.equal(getDefaultRoute(userWith('tv.view')), '/tv');
  assert.equal(getDefaultRoute(userWith('labels.view')), '/fila-etiquetas');
  assert.equal(getDefaultRoute(userWith('advances.reports.view')), '/vales/relatorios');
  assert.equal(getDefaultRoute(userWith()), '/calendario');
  assert.equal(getDefaultRoute({ role_slug: 'manager', permissions: ['dashboard.view', 'commercial.quotes.view'] }), '/comercial/orcamentos');
  assert.equal(getDefaultRoute({ role: 'manager', permissions: ['dashboard.view', 'commercial.quotes.view'] }), '/comercial/orcamentos');
  assert.equal(getDefaultRoute({ role_slug: 'manager', permissions: ['dashboard.view'] }), '/dashboard');
  assert.equal(getDefaultRoute({ role_slug: 'admin', permissions: ['dashboard.view', 'commercial.quotes.view'] }), '/comercial/orcamentos');
});

test('rotas dinâmicas ativam os subitens corretos', () => {
  const items = getNavigationItemsInOrder();
  const orders = items.find((item) => item.to === '/os');
  const newOrder = items.find((item) => item.to === '/os/nova');
  const tv = items.find((item) => item.to === '/tv');
  const employees = items.find((item) => item.to === '/funcionarios');
  const customers = items.find((item) => item.to === '/comercial/clientes');
  const quotes = items.find((item) => item.to === '/comercial/orcamentos');
  assert.equal(isNavigationItemActive(orders, '/os/abc/editar'), true);
  assert.equal(isNavigationItemActive(orders, '/os/nova'), false);
  assert.equal(isNavigationItemActive(newOrder, '/os/nova'), true);
  assert.equal(isNavigationItemActive(tv, '/tv/montagem'), true);
  assert.equal(isNavigationItemActive(employees, '/funcionarios/abc'), true);
  assert.equal(isNavigationItemActive(customers, '/comercial/clientes/abc/editar'), true);
  assert.equal(isNavigationItemActive(quotes, '/comercial/orcamentos/abc/editar'), true);
});

test('rotas legadas, fullscreen, localStorage e regras mobile permanecem declaradas', () => {
  const routes = fs.readFileSync(new URL('../src/routes/AppRoutes.jsx', import.meta.url), 'utf8');
  const sidebar = fs.readFileSync(new URL('../src/components/Sidebar/Sidebar.jsx', import.meta.url), 'utf8');
  const sidebarCss = fs.readFileSync(new URL('../src/components/Sidebar/Sidebar.css', import.meta.url), 'utf8');
  [
    '/dashboard', '/os', '/os/nova', '/os/:id', '/os/:id/editar', '/painel-tv', '/tv/:setorSlug',
    '/compras/recebimentos', '/funcionarios/:id', '/vales/:id', '/comercial/clientes', '/comercial/clientes/:id',
    '/comercial/orcamentos', '/comercial/orcamentos/:id', '/comercial/vendas', '/comercial/vendas/:id',
    '/comercial/catalogo', '/comercial/catalogo/novo', '/comercial/catalogo/:commercialProductId',
  ].forEach((path) => assert.match(routes, new RegExp(path.replace(/[/:]/g, (value) => `\\${value}`))));
  assert.ok(routes.indexOf('path="/tv"') < routes.indexOf('path="/dashboard"'));
  assert.match(sidebar, /olimen-gestao:sidebar-open-groups/);
  assert.match(sidebarCss, /@media \(max-width: 900px\)/);
});
