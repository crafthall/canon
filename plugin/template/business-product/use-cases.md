---
product: <id>
page: use-cases
status: draft
updated: YYYY-MM-DD
---

# <Name> – use cases

What a user can do with <Name>, one section per use case, each with a stable id. Optional page: add it when the product has more than a handful of features. From then on `canon check` keeps it in step with the feature pages (rule `use-case`). A use case is an outcome a user would name ("see what is wrong with my team"); a feature is how the product delivers it. One use case usually needs several features, and one feature can serve several use cases.

**How the list stays current:**
- Every feature page with status `building`, `built` or `partial` names its use cases in the front matter: `use-cases: [UC-XX-01]`. A supporting capability that no user would name says `use-cases: []`.
- The **Features** line of a use case links exactly the feature pages that name it. `canon check` reports a page that names a use case missing here, a link here that the page does not confirm, and a built feature without `use-cases:`.
- A `current` use case has at least one feature and a **Verified by** line: the end-to-end test or journey that shows a user can do it.
- Ids are never reused. A use case that no longer applies gets `retired` and stays in the list, with a note on what replaced it.

## UC-XX-01 · <Outcome in the user's words>

_What goes here:_ one section per use case. Statuses: `current` (a user can do it today), `planned`, `deferred`, `retired`.

- **Status:** planned
- **Actor:** <who: role and situation>
- **Goal:** <what they want to achieve, and why>
- **Acceptance:** <the observable result that shows it worked, from the user's side>
- **Source:** <where the need comes from: vision, research, decision, issue>
- **Features:** <links to the feature pages that name this use case>
- **Verified by:** <test path and name, or "pending: <reason> #<issue>">

## History

_What goes here:_ newest first: date – use case added, changed or retired – why.
