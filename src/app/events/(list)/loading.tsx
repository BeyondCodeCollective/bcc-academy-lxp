import { headers } from "next/headers";
import { brandForHeaders } from "@/lib/programs/brand";
import { EventsListSkeleton, GenericEventsListSkeleton } from "@/components/events/events-skeletons";

// Skeleton while the directory query runs. It must match the page it stands in for: the flyer
// board on BCC hosts (and the apex, which lists BCC), the original grid on BGC hosts.
export default async function EventsLoading() {
  const brand = brandForHeaders(await headers());
  return brand === "bgc" ? <GenericEventsListSkeleton /> : <EventsListSkeleton />;
}
