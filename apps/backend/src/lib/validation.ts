import type { Context } from "hono";
import * as v from "valibot";

const issuePathToString = (path: unknown) => {
  if (!Array.isArray(path)) {
    return null;
  }

  const segments = path
    .map((item) => {
      if (typeof item === "object" && item && "key" in item) {
        return String(item.key);
      }

      return null;
    })
    .filter(Boolean);

  return segments.length > 0 ? segments.join(".") : null;
};

const formatIssues = (issues: unknown[]) =>
  issues.map((issue) => {
    const typedIssue = issue as {
      message?: string;
      path?: unknown;
    };

    return {
      message: typedIssue.message ?? "Invalid value",
      path: issuePathToString(typedIssue.path),
    };
  });

const validationResult = <TOutput>(
  c: Context,
  result: v.SafeParseResult<v.BaseSchema<unknown, TOutput, v.BaseIssue<unknown>>>,
) => {
  if (!result.success) {
    return {
      success: false as const,
      response: c.json(
        {
          error: "Validation failed",
          issues: formatIssues(result.issues),
        },
        400,
      ),
    };
  }

  return {
    success: true as const,
    output: result.output,
  };
};

/** An error whose message is written for the person using the app, so it may be shown to them. */
export class UserFacingError extends Error {}

export const jsonError = (c: Context, status: number, error: string) =>
  c.json({ error }, status as 400 | 404 | 409 | 422);

export const parseJson = async <TOutput>(
  c: Context,
  schema: v.BaseSchema<unknown, TOutput, v.BaseIssue<unknown>>,
) => {
  const payload = await c.req.json().catch(() => undefined);

  if (payload === undefined) {
    return {
      success: false as const,
      response: c.json({ error: "Invalid JSON body" }, 400),
    };
  }

  return validationResult(c, v.safeParse(schema, payload));
};

export const parseParams = <TOutput>(
  c: Context,
  schema: v.BaseSchema<unknown, TOutput, v.BaseIssue<unknown>>,
) => {
  return validationResult(c, v.safeParse(schema, c.req.param()));
};
