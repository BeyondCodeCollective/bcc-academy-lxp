import { SLACK_DEFS } from "./slack-defs";
import { WEB_DEFS_NEW } from "./web-defs";
import type { WebActionDef, WebKind } from "./types";

export const WEB_DEFS = { ...SLACK_DEFS, ...WEB_DEFS_NEW } as Record<WebKind, WebActionDef>;
