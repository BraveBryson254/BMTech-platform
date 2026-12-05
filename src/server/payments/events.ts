import "server-only";

/** Non-charge provider events (refunds, transfers) are claimed by the module that owns them. */
export type EventHandler = (reference: string, data: Record<string, unknown>) => Promise<string>;
export const eventHandlers = new Map<string, EventHandler>();
export const onProviderEvent = (type: string, h: EventHandler) => void eventHandlers.set(type, h);
