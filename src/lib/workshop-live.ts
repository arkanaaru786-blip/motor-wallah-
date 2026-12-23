/**
 * Workshop live status badge (Part 3).
 *
 * Reads the duty toggle and the active enquiry count on every call, so the
 * badge changes as soon as the workshop goes ON/OFF duty or starts/finishes
 * jobs. Components poll it on a short timer to show live changes.
 */
import { workshopCapacityState } from "@/lib/workshop-enquiries";
import { isWorkshopDutyOn, workshopProfile } from "@/lib/workshop-services";

export type WorkshopLiveState = "available" | "busy" | "off";

export type WorkshopLiveStatus = {
  state: WorkshopLiveState;
  dot: string;
  label: string;
  active: number;
  capacity: number;
};

export function workshopLiveStatus(partnerId: string): WorkshopLiveStatus {
  const profile = workshopProfile(partnerId);
  const capacity = workshopCapacityState(partnerId);
  if (!isWorkshopDutyOn(profile)) {
    return {
      state: "off",
      dot: "🔴",
      label: "Off Duty",
      active: capacity.active,
      capacity: capacity.capacity,
    };
  }
  if (capacity.full) {
    return {
      state: "busy",
      dot: "🟡",
      label: `Busy (${capacity.active} job${capacity.active === 1 ? "" : "s"} active)`,
      active: capacity.active,
      capacity: capacity.capacity,
    };
  }
  return {
    state: "available",
    dot: "🟢",
    label: "Available Now",
    active: capacity.active,
    capacity: capacity.capacity,
  };
}
