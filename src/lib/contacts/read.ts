import { ORGS, isOrg, type Org } from "@/lib/programs/org";

/**
 * Which brands a viewer may read contacts for. Only the master tier crosses
 * brands (asking for no brand returns both). Everyone else gets exactly the
 * brand they asked for, and an empty list when there is none, so an unbranded
 * host fails closed. Every contacts query takes its brand list from here.
 */
export function readableContactBrands(viewer: { isMaster: boolean }, requested: Org | null | undefined): Org[] {
  if (viewer.isMaster) return isOrg(requested) ? [requested] : [...ORGS];
  return isOrg(requested) ? [requested] : [];
}
