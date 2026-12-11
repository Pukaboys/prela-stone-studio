/**
 * What is sold. Change prices, lengths and device limits here; the website,
 * the admin page and the licences all read this.
 */
import { msg } from "@/lib/msg";

export type PlanId = "monthly" | "yearly";
export type Plan = {
  id: PlanId;
  name: string;
  /** Price in EUR. */
  price: number;
  /** Shown next to the price. */
  per: string;
  /** How long one payment extends the licence. */
  days: number;
  /** Computers the desktop app can be activated on. */
  devices: number;
  /** People who can work in the account's studio (the account holder and team members). */
  seats: number;
  note?: string;
};

export const CURRENCY = "EUR";
export const TRIAL_DAYS = 14;
export const TRIAL_DEVICES = 1;
/** People in a trial team (the account holder included). */
export const TRIAL_SEATS = 2;
/** Browsers that can be signed in to one account at the same time (a further sign-in is refused). */
export const MAX_BROWSERS = 2;
/** A browser not used for this many days gives its place to a new sign-in. */
export const BROWSER_IDLE_DAYS = 7;

export const PLANS: Plan[] = [
  { id: "monthly", name: msg("Monthly"), price: 19, per: msg("per month"), days: 31, devices: 2, seats: 3, note: msg("Cancel any time") },
  { id: "yearly", name: msg("Yearly"), price: 199, per: msg("per year"), days: 365, devices: 2, seats: 3, note: msg("Two months free") },
];

export const planById = (id: unknown) => PLANS.find((p) => p.id === id);
