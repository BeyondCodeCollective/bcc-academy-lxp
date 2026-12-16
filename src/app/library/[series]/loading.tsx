import { LibrarySeriesSkeleton } from "@/components/library/library-skeletons";

// Also covers /library/[series]/[video], which shares the hero and list shape closely enough.
export default function LibrarySeriesLoading() {
  return <LibrarySeriesSkeleton />;
}
