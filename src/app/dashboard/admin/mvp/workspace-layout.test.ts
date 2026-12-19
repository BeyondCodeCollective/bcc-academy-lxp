import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { WorkspaceLayout } from "./mvp-components/workspace-layout";

describe("MVP workspace layout", () => {
  it("holds the content without its own navigation row", () => {
    const html = renderToStaticMarkup(createElement(WorkspaceLayout, null, "Content"));
    expect(html).toContain("Content");
    expect(html).not.toContain("<nav");
    expect(html).not.toContain('role="separator"');
  });
});
