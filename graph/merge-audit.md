# Step 6: review of 20 actual merges

Reviewed December 13, 2026 against the stored corpus and [exported merge records](../docs/phase2-step6-live-verification.json), `mergeCandidates`. Each record includes both exact quotes, chunk IDs, source URLs, document versions, properties, rule and surviving node ID. IDs below are database merge-record IDs.

This is agent-performed manual review, not an independent human audit. Selection covers four licenses, four packages, four identified people, four provisional authors and four releases. All 20 selected decisions follow ontology 1.0.0; this is not a statistical estimate. Package checks include dependency mentions and own-page mentions. Canonical paths and selector identity supply package context where the field quote itself is a version or maintainer.

| Merge ID | Identity | Evidence and decision |
| --- | --- | --- |
| 418 | GPL (>= 2) | abctools rdrr/METACRAN share the full expression; correct. |
| 316 | GPL (>= 3) | abc CRAN uses the greater-than-or-equal glyph, rdrr uses `>=`; permitted normalization, correct. |
| 333 | GPL-3 | AATtools CRAN/rdrr agree exactly; correct. |
| 344 | MIT + file LICENSE | abind CRAN/rdrr retain the whole expression; correct, not shortened to MIT. |
| 311 | R:AATtools | Canonical CRAN/rdrr paths identify the exact-case package; correct. |
| 271 | R:abc | Own CRAN page and abctools dependency mention resolve to the same package; correct. |
| 299 | R:abctools | CRAN/rdrr share package identity despite version disagreement; correct. |
| 273 | R:abind | Own page and abctools dependency mention identify the same package; correct. |
| 328 | Blum Michael, explicit email | CRAN obfuscated contact and rdrr email normalize identically with compatible full name; correct. No name reordering. |
| 308 | Matt Nunes, explicit email | CRAN `nunesrpackages at gmail.com` matches rdrr contact and full name; correct. |
| 339 | Sercan Kahveci, explicit email | CRAN/rdrr contact fields match after permitted normalization; correct. |
| 352 | Tony Plate, explicit email | CRAN obfuscated contact matches rdrr `tplate@acm.org` and full name; correct. |
| 335 | Sercan Kahveci, provisional author | Same AATtools package, full name and `aut` role on CRAN/rdrr; correct scoped merge. |
| 318 | Csillery Katalin, provisional author | Same abc package, name order and `aut` role; correct. |
| 306 | Dennis Prangle, provisional author | Same abctools package, full name and `aut` role; correct. |
| 350 | Richard Heiberger, provisional author | Same abind package, full name and `aut` role; correct. |
| 331 | AATtools@0.0.3 | Exact package/software version across CRAN/rdrr; correct. |
| 314 | abc@2.2.2 | Exact package/software version across CRAN/rdrr; correct. |
| 416 | abctools@1.1.8 | CRAN/METACRAN agree; correct. rdrr 1.1.7 stays separate. |
| 342 | abind@1.4-8 | Exact non-semver version preserved across CRAN/rdrr; correct. |

## Observed mistakes and conservative splits

No false merge was found among these 20 records. Two unresolved splits remain in the actual graph: Matt Nunes' package-scoped author versus email-bearing maintainer identity, and Tony Plate's corresponding identities. These likely represent the same people, but a name-only mention is deliberately not promoted to an identified person automatically. This reduces recall for person-based joins and should be measured in Step 9.

The model mislabeled abc's “parameter estimation” as a function. Validation rejected that draft; it is not a persisted graph error. Other drafts supplied topic labels absent from their quotations or exceeded the fact-array contract. Valid selector-derived releases, dependencies and people were retained independently.

Checksum/format validation, differing package case, same names in unrelated packages, differing license expressions and malformed spans have automated tests. The sample has no reviewed ORCID merge; no empirical ORCID accuracy claim is made.
