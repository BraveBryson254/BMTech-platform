import "server-only";
// Importing each domain module registers its payment handler. Entry points that apply payment
// results (webhook, return page, scheduler) import this file once.
import "@/server/subscriptions";
import "@/server/orders/checkout";
import "@/server/orders/refunds";
import "@/server/orders/payouts";
import "@/server/payments/disputes";
import "@/server/providers/bookings";
