# Worked example for `canon evidence` (#251)

One use-cases page and four result files from the same test suite:

| File | Run | What `canon evidence` shows at revision `1111111aaaaaaa` |
|---|---|---|
| `passing.xml` | every test passes, at this revision | UC-DEMO-01, 02, 03 passed – 3 of 3 verified |
| `failing.xml` | one UC-DEMO-01 test fails, the UC-DEMO-02 test errors | UC-DEMO-01 and 02 failed, 03 passed |
| `skipped.xml` | the UC-DEMO-01 test is skipped, one of two UC-DEMO-02 tests is skipped, no UC-DEMO-03 test | skipped, incomplete, missing |
| `earlier.xml` | every test passes, at an earlier commit `0000000bbbbbbb` | every use case stale – nothing verified at this revision |

Only the run that passes at the revision under review shows a use case as verified. The `UC-DEMO-010` test
checks that one id never matches inside a longer one. UC-DEMO-10 is planned, so it is not checked.
