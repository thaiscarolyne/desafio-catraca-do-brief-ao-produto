import type { AuthUser, ManagementEventSnapshot } from '../../context.js';
import {
  formatCurrencyBRL,
  formatDateTimeDisplay,
  formatDateTimeInputValue,
  formatPriceInput
} from '../../shared/format.js';
import { escapeHtml, renderLayout } from '../../shared/html.js';
import { EVENT_STATUS_LABEL } from '../../shared/validation.js';

export function renderVitrinePage(
  user: AuthUser | null,
  events: ManagementEventSnapshot[],
  timeZone: string
): string {
  const cards =
    events.length === 0
      ? `<div class="card"><p class="muted">Nenhum evento publicado no momento.</p></div>`
      : events
          .map(
            (ev) => `
          <div class="card">
            <h2 style="margin-top:0;"><a href="/events/${escapeHtml(ev.id)}">${escapeHtml(ev.name)}</a></h2>
            <p class="muted">
              ${escapeHtml(formatDateTimeDisplay(ev.startsAt, timeZone))} · ${escapeHtml(ev.location)}
            </p>
            <p>
              <strong>${escapeHtml(formatCurrencyBRL(ev.priceCents))}</strong> ·
              ${
                ev.availableSeats > 0
                  ? `${ev.availableSeats} vaga(s) disponível(is)`
                  : `<strong>Ingressos esgotados</strong>`
              }
            </p>
            ${
              ev.availableSeats > 0
                ? `<a class="btn" href="/events/${escapeHtml(ev.id)}">Ver evento e comprar</a>`
                : `<span class="badge badge-declined">Ingressos esgotados</span>`
            }
          </div>
        `
          )
          .join('');

  return renderLayout({
    title: 'Vitrine de Eventos',
    user,
    body: `
      <h1>Eventos na Catraca</h1>
      ${cards}
    `
  });
}

export function renderEventDetailPage(
  user: AuthUser | null,
  event: ManagementEventSnapshot,
  timeZone: string,
  purchaseHtml: string,
  flashError?: string,
  flashSuccess?: string
): string {
  return renderLayout({
    title: event.name,
    user,
    flashError,
    flashSuccess,
    body: `
      <p><a href="/">← Voltar para a vitrine</a></p>
      <div class="card">
        <h1>${escapeHtml(event.name)}</h1>
        <p class="muted">${escapeHtml(formatDateTimeDisplay(event.startsAt, timeZone))} · ${escapeHtml(event.location)}</p>
        <p><strong>Preço:</strong> ${escapeHtml(formatCurrencyBRL(event.priceCents))}</p>
        <p><strong>Vagas disponíveis:</strong> ${event.availableSeats}</p>
      </div>
      ${purchaseHtml}
    `
  });
}

export function renderOrganizerEventsPage(
  user: AuthUser,
  events: ManagementEventSnapshot[],
  timeZone: string,
  formValues: {
    name?: string;
    startsAt?: string;
    location?: string;
    capacity?: string;
    price?: string;
  } = {},
  flashError?: string,
  flashSuccess?: string
): string {
  const rows =
    events.length === 0
      ? `<p class="muted">Você ainda não criou nenhum evento.</p>`
      : `
        <table>
          <thead>
            <tr>
              <th>Evento</th>
              <th>Início</th>
              <th>Preço</th>
              <th>Lotação</th>
              <th>Vagas disp.</th>
              <th>Status</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            ${events
              .map(
                (ev) => `
              <tr>
                <td>${escapeHtml(ev.name)}</td>
                <td>${escapeHtml(formatDateTimeDisplay(ev.startsAt, timeZone))}</td>
                <td>${escapeHtml(formatCurrencyBRL(ev.priceCents))}</td>
                <td>${ev.capacity}</td>
                <td>${ev.availableSeats}</td>
                <td><span class="badge badge-${escapeHtml(ev.status)}">${escapeHtml(EVENT_STATUS_LABEL[ev.status] ?? ev.status)}</span></td>
                <td><a href="/organizer/events/${escapeHtml(ev.id)}">Gerenciar</a></td>
              </tr>
            `
              )
              .join('')}
          </tbody>
        </table>
      `;

  return renderLayout({
    title: 'Meus Eventos',
    user,
    flashError,
    flashSuccess,
    body: `
      <h1>Área do Organizador — Meus Eventos</h1>
      <div class="card">
        <h2 style="margin-top:0;">Novo evento</h2>
        <p class="muted">Todo evento nasce como rascunho até ser publicado na página de gestão.</p>
        <form method="post" action="/organizer/events">
          <label for="name">Nome do evento</label>
          <input id="name" name="name" type="text" required value="${escapeHtml(formValues.name ?? '')}" />

          <label for="startsAt">Data e hora de início</label>
          <input id="startsAt" name="startsAt" type="datetime-local" required value="${escapeHtml(formValues.startsAt ?? '')}" />

          <label for="location">Local</label>
          <input id="location" name="location" type="text" required value="${escapeHtml(formValues.location ?? '')}" />

          <label for="capacity">Lotação</label>
          <input id="capacity" name="capacity" type="number" min="1" step="1" required value="${escapeHtml(formValues.capacity ?? '')}" />

          <label for="price">Preço (R$)</label>
          <input id="price" name="price" type="text" placeholder="100,00" required value="${escapeHtml(formValues.price ?? '')}" />

          <div>
            <button type="submit">Criar evento</button>
          </div>
        </form>
      </div>
      <div class="card">
        <h2 style="margin-top:0;">Eventos cadastrados</h2>
        ${rows}
      </div>
    `
  });
}

export function renderOrganizerEventDetailPage(
  user: AuthUser,
  event: ManagementEventSnapshot,
  timeZone: string,
  extensionsHtml: string[],
  flashError?: string,
  flashSuccess?: string
): string {
  const isCancelled = event.status === 'cancelled';

  const editCard = isCancelled
    ? `
      <div class="card">
        <h2 style="margin-top:0;">Evento cancelado</h2>
        <p class="muted">Este evento foi cancelado de forma irreversível e não pode ser editado nem republicado.</p>
      </div>
    `
    : `
      <div class="card">
        <h2 style="margin-top:0;">Editar evento</h2>
        <form method="post" action="/organizer/events/${escapeHtml(event.id)}/edit">
          <label for="name">Nome do evento</label>
          <input id="name" name="name" type="text" required value="${escapeHtml(event.name)}" />

          <label for="startsAt">Data e hora de início</label>
          <input id="startsAt" name="startsAt" type="datetime-local" required value="${escapeHtml(formatDateTimeInputValue(event.startsAt, timeZone))}" />

          <label for="location">Local</label>
          <input id="location" name="location" type="text" required value="${escapeHtml(event.location)}" />

          <label for="capacity">Lotação</label>
          <input id="capacity" name="capacity" type="number" min="1" step="1" required value="${event.capacity}" />

          <label for="price">Preço (R$)</label>
          <input id="price" name="price" type="text" required value="${escapeHtml(formatPriceInput(event.priceCents))}" />

          <div>
            <button type="submit">Salvar alterações</button>
          </div>
        </form>
      </div>
    `;

  const publishBlock =
    event.status === 'draft'
      ? `
        <form method="post" action="/organizer/events/${escapeHtml(event.id)}/publish" class="inline-form">
          <button type="submit">Publicar evento</button>
        </form>
      `
      : '';

  return renderLayout({
    title: `Gestão — ${event.name}`,
    user,
    flashError,
    flashSuccess,
    body: `
      <p><a href="/organizer/events">← Voltar para meus eventos</a></p>
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:0.75rem;">
          <div>
            <h1 style="margin:0;">${escapeHtml(event.name)}</h1>
            <p class="muted" style="margin:0.25rem 0;">
              ID: <code>${escapeHtml(event.id)}</code> ·
              ${escapeHtml(formatDateTimeDisplay(event.startsAt, timeZone))} ·
              ${escapeHtml(event.location)} ·
              ${escapeHtml(formatCurrencyBRL(event.priceCents))} ·
              Lotação: ${event.capacity}
            </p>
          </div>
          <div>
            <span class="badge badge-${escapeHtml(event.status)}">${escapeHtml(EVENT_STATUS_LABEL[event.status] ?? event.status)}</span>
            ${publishBlock}
          </div>
        </div>
      </div>
      ${extensionsHtml.join('\n')}
      ${editCard}
    `
  });
}

export function renderEventNotFoundPage(user: AuthUser | null): string {
  return renderLayout({
    title: 'Evento não encontrado',
    user,
    body: `
      <div class="card">
        <h1>Evento não encontrado</h1>
        <p>O evento solicitado não existe ou você não tem permissão para acessá-lo.</p>
        <a class="btn btn-secondary" href="${user?.role === 'organizer' ? '/organizer/events' : '/'}">Voltar</a>
      </div>
    `
  });
}
