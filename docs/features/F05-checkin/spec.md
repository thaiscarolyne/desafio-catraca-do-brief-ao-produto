# Spec — F05: Check-in

## Objetivo
Implementar o check-in por código único na página de gestão do evento, respeitando a ordem exata de precedência das mensagens de **R10**, com atualização atômica e isolamento estrito entre organizadores (**R13**).

## Decisões Técnicas
- **Serviço** (`src/modules/checkin/service.ts`): `performCheckIn(pool, { eventId, organizerId, rawCode })`.
  - Normaliza o código (`trim().toUpperCase()`).
  - Dentro de transação:
    1. Verifica ownership do evento (`SELECT id, status, organizer_id FROM events WHERE id = $1`). Se não existir ou `organizer_id !== organizerId` → retorna `{ ok: false, error: 'not_found' }` (HTTP `404`, sem vazar dados).
    2. Busca ticket com `SELECT id, status, checked_in FROM tickets WHERE event_id = $1 AND code = $2 FOR UPDATE`.
    3. Aplica a **ordem estrita de R10**:
       - Ticket não encontrado ou pertence a outro evento → **`Ingresso inválido para este evento`**
       - `event.status === 'cancelled'` → **`Evento cancelado`**
       - `ticket.status !== 'confirmed'` → **`Ingresso não confirmado`**
       - `ticket.checked_in === true` → **`Ingresso já utilizado`**
       - Senão: `UPDATE tickets SET checked_in = true, checked_in_at = now() WHERE id = $1 AND checked_in = false` → **`Entrada liberada`**
- **Nota de UX em evento cancelado**: no slot da página de gestão, quando `event.status === 'cancelled'`, exibimos a mensagem `Evento cancelado` e ainda aceitamos POST caso o formulário seja enviado (para satisfazer ambos os casos descritos em R10: se o ticket não existe ou é de outro evento, retorna `Ingresso inválido para este evento`; se é do evento cancelado, retorna `Evento cancelado`).
- **Rota**: `POST /organizer/events/:id/check-in` (redireciona para `/organizer/events/:id?checkInMessage=...&checkInCode=...` ou renderiza diretamente a página de gestão com a mensagem exata — redirecionar com flash/query ou renderizar direto no POST; renderizar ou usar sessão/flash curto evita perder a mensagem e mantém URL limpa).
- **Extensão plugável**: registra uma `ManagementPanelExtension` no módulo `events` (`src/modules/checkin/routes.ts`).
