import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "./route";

const LONG_SLUG = "introduction-to-ai-fluency-agents-skills-and-harnesses-for-executive-action";

describe("GET /api/zoom-frame", () => {
  it("keeps a 75-character track slug intact in the attendance context", async () => {
    expect(LONG_SLUG).toHaveLength(75);
    const res = await GET(
      new NextRequest(`http://localhost/api/zoom-frame?mn=88027082586&ts=${LONG_SLUG}`),
    );
    expect(await res.text()).toContain(`trackSlug: ${JSON.stringify(LONG_SLUG)}`);
  });
});
