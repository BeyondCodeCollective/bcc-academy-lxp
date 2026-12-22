import "server-only";
import { tool, jsonSchema } from "ai";
import { matchHowTos, type HowTo } from "./howtos";
import { learnerTools } from "./tools-learners";
import { surveyTools } from "./tools-surveys";
import { eventTools } from "./tools-events";
import { exportTools } from "./tools-export";
import { actionTools } from "./tools-actions";
import { pickCourses, type AssistantContext } from "./shared";

// Ask LXP reads freely. The only writes it can start are propose_* tools, and
// those only store a proposal for a person to confirm (see actions/run.ts).
// Every query is pinned to the caller's scope (`programs` and `courses`,
// resolved server-side from the host and brand, never from the model), and the
// numbers in a table come from here, never from the model's own text.

export type { AnswerTable, AnswerLink, AssistantContext } from "./shared";

/** Course by slug or by name, so "Code Along" and "code-along" both land. */
export const resolveCourses = pickCourses;

export function buildAssistantTools(ctx: AssistantContext) {
  return {
    ...learnerTools(ctx),
    ...surveyTools(ctx),
    ...eventTools(ctx),
    ...exportTools(ctx),
    ...actionTools(ctx),

    find_howto: tool({
      description:
        "Look up the written steps and the admin screen for a how-to question (where is X, how do I do X in the admin). Always use this for 'how do I ...' and 'where do I find ...' questions; never invent steps or links. If it finds nothing, say there is no screen for it.",
      inputSchema: jsonSchema<{ topic: string }>({
        type: "object", additionalProperties: false, required: ["topic"],
        properties: { topic: { type: "string", description: "What the person wants to do, in their words." } },
      }),
      execute: async ({ topic }) => {
        ctx.toolsUsed.push("find_howto");
        const hits: HowTo[] = matchHowTos(topic);
        if (hits.length === 0) return { found: false };
        ctx.link = hits[0].href ? { href: hits[0].href, label: hits[0].linkLabel } : null;
        return { found: true, title: hits[0].title, steps: hits[0].steps, hasScreen: !!hits[0].href };
      },
    }),
  };
}
