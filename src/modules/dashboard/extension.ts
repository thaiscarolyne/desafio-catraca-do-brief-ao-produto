import type { AppContext, ManagementPanelExtension } from '../../context.js';
import { formatCurrencyBRL } from '../../shared/format.js';
import { getEventDashboard, type EventDashboard } from './service.js';

function renderStatCard(label: string, value: string): string {
  return `
    <div class="stat-card" aria-label="${label} ${value}">
      <div class="stat-label">${label}</div>
      <div class="stat-value">${value}</div>
    </div>
  `;
}

function renderDashboardPanel(dashboard: EventDashboard): string {
  const revenue = formatCurrencyBRL(dashboard.revenueCents);
  return `
    <div class="card" id="dashboard-panel">
      <h2 style="margin-top:0;">Painel do evento</h2>
      <div class="grid">
        ${renderStatCard('Confirmados', String(dashboard.confirmed))}
        ${renderStatCard('Pendentes', String(dashboard.pending))}
        ${renderStatCard('Check-ins', String(dashboard.checkIns))}
        ${renderStatCard('Vagas disponíveis', String(dashboard.availableSeats))}
        ${renderStatCard('Receita', revenue)}
        ${renderStatCard('Estornados', String(dashboard.refunded))}
      </div>
    </div>
  `;
}

export const dashboardManagementExtension: ManagementPanelExtension = {
  id: 'dashboard',
  order: 10,
  async render(event, _request, pool) {
    const dashboard = await getEventDashboard(pool, event.id);
    if (!dashboard) return '';
    return renderDashboardPanel(dashboard);
  }
};

export function registerDashboardExtension(ctx: AppContext): void {
  ctx.managementExtensions.push(dashboardManagementExtension);
}
