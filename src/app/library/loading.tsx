import { LibraryListSkeleton } from "@/components/library/library-skeletons";

// Same approach as /events: a skeleton in the shape of the real page (hero, then the tilted flyer
// board) so nothing jumps when it arrives. The series and video routes have their own loading.tsx.
export default function LibraryLoading() {
  return <LibraryListSkeleton />;
}
