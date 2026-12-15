import { EventsListSkeleton } from "@/components/events/events-skeletons";

// Skeleton while the directory query runs. Same shell and grid as the real page so nothing jumps.
export default function EventsLoading() {
  return <EventsListSkeleton />;
}
