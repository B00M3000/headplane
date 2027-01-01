import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import RestrictionSection from "~/routes/settings/restrictions/restriction-section";

test.for<[boolean, string]>([
  [false, "Any email domain can sign in."],
  [true, "This list can&#x27;t be read."],
])("an empty list that is unreadable (%s) says %s", ([isUnreadable, text]) => {
  const html = renderToStaticMarkup(
    createElement(RestrictionSection, {
      isDisabled: true,
      isUnreadable,
      type: "domain",
      values: [],
    }),
  );

  expect(html).toContain(text);
});
