# Spec — F06: Event Cancellation

## Objetivo
Implementar o cancelamento irreversível de eventos publicados (**R11**), convertendo imediatamente ingressos `confirmed → refunded` e `pending → cancelled`, removendo o evento da vitrine e bloqueando edição, republicação e compras futuras.

## Decisões Técnicas
- **Serviço** (`src/modules/cancellation/service.ts`): `cancelEvent(pool, { eventId, organizerId })`.
  - Dentro de uma única transação PostgreSQL:
    1. `lockEventForUpdate(client, eventId)`
    2. Se evento não existe ou `organizer_id !== organizerId` → `not_found` (`404`, sem vazar dados).
    3. Se `event.status !== 'published'` → retorna erro claro (`event_not_cancellable`, ex.: rascunho ou já cancelado).
    4. `UPDATE events SET status = 'cancelled', cancelled_at = now(), updated_at = now() WHERE id = $1 AND status = 'published'`
    5. `UPDATE tickets SET status = 'refunded' WHERE event_id = $1 AND status = 'confirmed'`
    6. `UPDATE tickets SET status = 'cancelled' WHERE event_id = $1 AND status = 'pending'`
    7. `COMMIT`
- **Garantia contra resposta tardia do gateway**:
  - Como o lock `FOR UPDATE` em `events` serializa `cancelEvent` com `purchaseTicket`, nenhuma nova compra entra após o cancelamento.
  - Como o worker de `F03` usa `UPDATE tickets t SET ... FROM events e WHERE ... AND t.status = 'pending' AND e.status = 'published'`, qualquer job que vença após o cancelamento (ex.: cartões `0003`/`0004`) é ignorado com segurança e marcado como `processed_at = now()`.
- **UI e Rota**:
  - `POST /organizer/events/:id/cancel` protegida por `requireRole('organizer')` e ownership.
  - Extensão de gestão na página `/organizer/events/:id` mostra o botão de cancelar enquanto `status === 'published'`, e quando `status === 'cancelled'` exibe banner `Evento cancelado` (sem formulário de edição nem republicação — já respeitado por `F02`).
