"use client";

import { createContext, useContext } from "react";
import type { ManageGroup } from "./manage-menu-items";

const Ctx = createContext<ManageGroup[]>([]);

export function ManageMenuProvider({ groups, children }: { groups: ManageGroup[]; children: React.ReactNode }) {
  return <Ctx.Provider value={groups}>{children}</Ctx.Provider>;
}

export function useManageGroups() {
  return useContext(Ctx);
}
