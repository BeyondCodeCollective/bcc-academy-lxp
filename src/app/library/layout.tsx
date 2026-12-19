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
  if (pathname.startsWith("/library/") && !libraryPathExists(pathname, await getLibrary())) notFound();
  return children;
}
