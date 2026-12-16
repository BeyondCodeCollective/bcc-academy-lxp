import { requireLibrary } from "@/lib/library/access";

// Hidden until launch: non-admins get a 404 for every /library route (see lib/library/access.ts).
export default async function LibraryLayout({ children }: { children: React.ReactNode }) {
  await requireLibrary();
  return children;
}
