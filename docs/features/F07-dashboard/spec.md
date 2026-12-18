# Spec — F07: Organizer Dashboard

## Objetivo
Exibir na página de gestão do evento os 6 indicadores oficiais de **R12**, somando vendas da vitrine e da API de parceiros, usando o preço vigente de cada compra (**R03**), refletindo check-ins (**R10**) e estornos/cancelamentos (**R11**), sem vazar dados para terceiros (**R13**).

## Decisões Técnicas
- **Serviço** (`src/modules/dashboard/service.ts`): `getEventDashboard(pool, eventId)`.
  - Consulta SQL única agregada (zero drift):
    ```sql
    SELECT
      e.capacity,
      e.status,
      COUNT(t.id) FILTER (WHERE t.status = 'confirmed')::int AS confirmed,
      COUNT(t.id) FILTER (WHERE t.status = 'pending')::int AS pending,
      COUNT(t.id) FILTER (WHERE t.status = 'confirmed' AND t.checked_in = true)::int AS check_ins,
      COUNT(t.id) FILTER (WHERE t.status = 'refunded')::int AS refunded,
      COALESCE(SUM(t.price_cents) FILTER (WHERE t.status = 'confirmed'), 0)::int AS revenue_cents
    FROM events e
    LEFT JOIN tickets t ON t.event_id = e.id
    WHERE e.id = $1
    GROUP BY e.id
    ```
  - Cálculo de `availableSeats`: `status === 'cancelled' ? 0 : Math.max(0, capacity - (pending + confirmed))`.
- **Exibição na página `/organizer/events/:id`**:
  - Rótulos exatos:
    - `Confirmados`
    - `Pendentes`
    - `Check-ins`
    - `Vagas disponíveis`
    - `Receita` (formatada como `R$ 350,00`)
    - `Estornados`
- **Suite E2E integrada (`tests/integration/f07-e2e-flow.test.ts`)**:
  - Exercita o ciclo completo entre F01–F07: vitrine + API de parceiros + mudança de preço + recusa liberando vaga + check-in + cancelamento com cartão lento + isolamento de organizador + painel exato.
