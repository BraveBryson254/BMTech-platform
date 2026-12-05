import "server-only";
import "@/server/payments/handlers";
import { reconcilePending } from "@/server/payments/intents";
import { runSubscriptionCycle } from "@/server/subscriptions";
import { expireUnpaidOrders } from "@/server/orders/checkout";
import { buildPayouts } from "@/server/orders/payouts";
import { runQuoteMaintenance } from "@/server/quotes/quotes";
import { expireHolds } from "@/server/providers/bookings";
import { runLicenceExpiry } from "@/server/providers/onboarding";
import { dispatchNotifications } from "@/server/notifications/dispatch";
import { refreshRates } from "@/server/fx";
import { lapseReschedules } from "@/server/providers/reschedule";
import { runVendorDocumentExpiry } from "@/server/vendors/onboarding";

type Job = () => Promise<unknown>;

/** Scheduled jobs, run by the host's scheduler through /api/cron/<name> (see docs/DEPLOYMENT.md). */
export const JOBS: Record<string, Job> = {
  "subscriptions": () => runSubscriptionCycle(),
  "reconcile-payments": () => reconcilePending(),
  "expire-orders": () => expireUnpaidOrders(),
  "build-payouts": () => buildPayouts(),
  "quotes": () => runQuoteMaintenance(),
  "expire-holds": () => expireHolds(),
  "licences": () => runLicenceExpiry(),
  "notifications": () => dispatchNotifications(),
  "fx-refresh": () => refreshRates(),
  "reschedules": () => lapseReschedules(),
  "vendor-documents": () => runVendorDocumentExpiry(),
};

export const registerJob = (name: string, job: Job) => void (JOBS[name] = job);
