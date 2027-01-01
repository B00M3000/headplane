import { UNSAFE_ErrorResponseImpl as ErrorResponse } from "react-router";
import { expect, test } from "vitest";

import { describeError } from "~/utils/describe-error";

test("a rate limit isn't reported as an unsupported Headscale", () => {
  const error = new ErrorResponse(502, "Bad Gateway", {
    requestUrl: "GET /api/v1/apikey",
    statusCode: 429,
    rawData: "rate limit exceeded",
    data: null,
  });

  expect(describeError(error)).toMatchObject({
    title: "Headscale is getting too many requests",
    description: "Wait a little, then try again.",
  });
});
