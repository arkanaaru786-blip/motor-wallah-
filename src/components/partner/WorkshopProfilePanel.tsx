import type { PartnerSession } from "@/lib/partner-session";
import { WorkshopOnboarding } from "@/components/partner/WorkshopOnboarding";

/**
 * Workshop profile tab. The onboarding flow has six pages: details, vehicle
 * category (single select), trade category (multi select), capacity and rate
 * card, location, then review and submit for master admin approval.
 */
export function WorkshopProfilePanel({
  session,
  onSubmitted,
}: {
  session: PartnerSession;
  onSubmitted?: (() => void) | undefined;
}) {
  return <WorkshopOnboarding session={session} onSubmitted={onSubmitted} />;
}
