import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
import { narrowToGrantedAdminPrograms } from "./scope";

const forte = { id: "p-forte", slug: "forte", name: "Forte Bahamas" };
const fieldReady = { id: "p-fr", slug: "field-ready", name: "Field Ready" };
const grantForte = [{ programId: "p-forte", role: "admin" as const, trackSlug: null }];

describe("narrowToGrantedAdminPrograms", () => {
  it("lets an admin with a Forte grant and Forte home see Forte only", () => {
    const who = { role: "admin", isMaster: false, homeProgramId: "p-forte", grants: grantForte };
    expect(narrowToGrantedAdminPrograms([forte], who, false)).toEqual([forte]);
  });

  it("returns nothing for the same user on another program host (route answers 403)", () => {
    const who = { role: "admin", isMaster: false, homeProgramId: "p-forte", grants: grantForte };
    expect(narrowToGrantedAdminPrograms([fieldReady], who, false)).toEqual([]);
  });

  it("drops a granted program where the grant is only instructor", () => {
    const who = { role: "admin", isMaster: false, homeProgramId: "p-fr", grants: [{ programId: "p-forte", role: "instructor" as const, trackSlug: null }] };
    expect(narrowToGrantedAdminPrograms([forte], who, false)).toEqual([]);
  });

  it("keeps only granted programs when the host resolves to several", () => {
    const who = { role: "admin", isMaster: false, homeProgramId: null, grants: grantForte };
    expect(narrowToGrantedAdminPrograms([forte, fieldReady], who, false)).toEqual([forte]);
  });

  it("leaves super admins and the master unchanged", () => {
    const who = { role: "super_admin", isMaster: false, homeProgramId: null, grants: [] };
    expect(narrowToGrantedAdminPrograms([forte, fieldReady], who, true)).toEqual([forte, fieldReady]);
    expect(narrowToGrantedAdminPrograms([fieldReady], { ...who, role: "admin", isMaster: true }, false)).toEqual([fieldReady]);
  });
});
