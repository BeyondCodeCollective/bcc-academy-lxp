import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { requireLibrary } from "@/lib/library/access";
import { getLibrary } from "@/lib/library/data";
import { libraryPathExists } from "@/lib/library/part-url";

// Hidden until launch: non-admins get a 404 for every /library route (see lib/library/access.ts).
// This layout sits above the loading skeletons, so it is also where a series or part that does not
// exist is turned away: past this point the 200 status is already on its way. getLibrary is
// request-cached, so the page reuses the same fetch.
export default async function LibraryLayout({ children }: { children: React.ReactNode }) {
  await requireLibrary();
  const pathname = (await headers()).get("x-pathname") ?? "";
  if (pathname.startsWith("/library/")) {
    // A failed load is not a missing page: let the page throw inside the Library error boundary
    // (an error here would escape it, since this layout sits above error.tsx).
    const library = await getLibrary().catch(() => null);
    if (library && !libraryPathExists(pathname, library)) notFound();
  }
  return children;
}
