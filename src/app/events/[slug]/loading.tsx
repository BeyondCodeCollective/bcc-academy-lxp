import { EventDetailSkeleton } from "@/components/events/events-skeletons";

// Event page skeleton, same layout as the detail view (cover and about left, title and register
// column right). Having this file here also stops /events/(list)/loading.tsx from flashing on
// /events/[slug] and /events/[slug]/register.
export default function EventDetailLoading() {
  return <EventDetailSkeleton />;
}
