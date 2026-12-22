/**
 * Item 8, U-K3 — the kitchen screen's two routes (PLAN `.planning/kitchen-cut-line/PLAN.md`; SPEC AC-K.1, K.3, K.4, K.7, K.8):
 *
 *   GET  /api/kitchen/tickets                              → { tickets } of THIS register
 *   POST /api/kitchen/tickets/done { orderId, orderLineId } → { eventId }
 *
 * Both are `auth: 'bearer'` and open to any signed-in operator: a done tap moves no money and corrects no sale, so it
 * needs no manager PIN (AC-K.4) and D-107 is untouched. The register and the employee come from the server's own state;
 * naming either in the body is a 400. `server.ts` maps `KitchenError` to its status and Danish text.
 */
import type { KitchenTicketDoneDto, KitchenTicketsDto } from '../../shared/api';
import { bad, LOWER_UUID, object, type Route } from '../routes';

function parseDone(body: unknown): [orderId: string, orderLineId: string] {
  const { orderId, orderLineId } = object(body, ['orderId', 'orderLineId']);
  if (typeof orderId !== 'string' || !LOWER_UUID.test(orderId)) throw bad();
  if (typeof orderLineId !== 'string' || !LOWER_UUID.test(orderLineId)) throw bad();
  return [orderId, orderLineId];
}

/** Spread into `ROUTES` by `routes.ts`. */
export function kitchenRoutes(): Route[] {
  return [
    {
      // D-1466: the poll is validate-only — it resolves the operator but does NOT refresh the session's
      // idle clock, so an open kitchen screen no longer keeps the operator signed in.
      method: 'GET', path: '/api/kitchen/tickets', auth: 'bearer', validateOnly: true,
      handler: async ({ kitchen, auth }): Promise<KitchenTicketsDto> => {
        const tickets = await kitchen.tickets();
        const names = new Map<string, string | null>();
        for (const { addedBy } of tickets) if (!names.has(addedBy)) names.set(addedBy, await auth.displayName(addedBy));
        return {
          tickets: tickets.map((t) => ({
            orderId: t.orderId, orderLineId: t.orderLineId, label: t.label, artId: t.artId, description: t.description,
            quantity: t.quantity, options: [...t.options], addedByName: names.get(t.addedBy) ?? null,
            addedSeq: t.addedSeq, addedAt: t.addedAt.toISOString(), registerId: t.registerId,
          })),
        };
      },
    },
    {
      method: 'POST', path: '/api/kitchen/tickets/done', auth: 'bearer',
      handler: async ({ kitchen, operator, body }): Promise<KitchenTicketDoneDto> => {
        const [orderId, orderLineId] = parseDone(body);
        return { eventId: String((await kitchen.markDone(orderId, orderLineId, operator)).eventId) };
      },
    },
  ];
}
