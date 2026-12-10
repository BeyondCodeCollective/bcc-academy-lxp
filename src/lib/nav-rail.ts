/** Largest primary-item count that still gets the narrow icon rail. */
export const RAIL_MAX_ITEMS = 2;

/**
 * The sidebar becomes a ~56px icon rail when it holds little: at most two
 * primary items and no secondary block (week list, recordings, admin course
 * switcher), since those need the room to be readable.
 */
export function shouldUseRail(primaryItemCount: number, hasSecondaryNav: boolean): boolean {
  return primaryItemCount <= RAIL_MAX_ITEMS && !hasSecondaryNav;
}
