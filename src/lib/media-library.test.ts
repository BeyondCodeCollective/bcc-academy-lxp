import { describe, expect, it, vi } from "vitest";

vi.mock("ai", () => ({ generateObject: vi.fn(), jsonSchema: (s: unknown) => s }));

import { libraryThumbUrl, listLibraryPhotosPage } from "./media-library";

describe("libraryThumbUrl", () => {
  it("resizes Pexels rows seeded at 940px at 2x", () => {
    const url = "https://images.pexels.com/photos/1/pexels-photo-1.jpeg?auto=compress&cs=tinysrgb&dpr=2&h=650&w=940";
    expect(libraryThumbUrl(url)).toBe(
      "https://images.pexels.com/photos/1/pexels-photo-1.jpeg?auto=compress&cs=tinysrgb&w=480",
    );
  });

  it("routes Supabase public objects through the render endpoint", () => {
    const url = "https://abc.supabase.co/storage/v1/object/public/landing/library/x.jpg";
    expect(libraryThumbUrl(url)).toBe(
      "https://abc.supabase.co/storage/v1/render/image/public/landing/library/x.jpg?width=480&quality=70",
    );
  });

  it("leaves other URLs and non-URLs alone", () => {
    expect(libraryThumbUrl("https://example.com/a.jpg")).toBe("https://example.com/a.jpg");
    expect(libraryThumbUrl("not a url")).toBe("not a url");
  });
});

function fakeSvc(total: number) {
  const calls: { or?: string; range?: [number, number] } = {};
  const builder: Record<string, unknown> = {};
  builder.select = (_c: string, o?: { head?: boolean }) => {
    if (o?.head) return { then: (r: (v: unknown) => void) => r({ count: total }), or: (m: string) => { calls.or = m; return { then: (r: (v: unknown) => void) => r({ count: total }) }; } };
    return builder;
  };
  builder.or = (m: string) => { calls.or = m; return builder; };
  builder.order = () => builder;
  builder.range = (a: number, b: number) => { calls.range = [a, b]; return Promise.resolve({ data: [] }); };
  return { svc: { from: () => builder } as never, calls };
}

describe("listLibraryPhotosPage", () => {
  it("clamps the page and honors the page size", async () => {
    const { svc, calls } = fakeSvc(50);
    const res = await listLibraryPhotosPage(svc, 99, { pageSize: 24 });
    expect(res.pages).toBe(3);
    expect(res.page).toBe(3);
    expect(calls.range).toEqual([48, 71]);
  });

  it("strips filter syntax from the search text", async () => {
    const { svc, calls } = fakeSvc(5);
    await listLibraryPhotosPage(svc, 1, { query: 'a,b(c)%"d' });
    expect(calls.or).toBe('description.ilike.%a b c   d%,tags.cs.{"a b c   d"}');
  });
});
