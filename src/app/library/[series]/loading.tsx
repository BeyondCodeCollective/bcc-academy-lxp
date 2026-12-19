import { LibrarySeriesSkeleton } from "@/components/library/library-skeletons";

// Series page shape. The video route has its own loading.tsx so it does not inherit this one.
export default function LibrarySeriesLoading() {
  return <LibrarySeriesSkeleton />;
}
