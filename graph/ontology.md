# R Package Explorer ontology

Version: `1.0.0`. Track 1, Step 2. Proposed for acceptance before graph implementation.

## Scope

Represent facts stated in the stored CRAN, rdrr.io, and METACRAN package pages. The graph describes the indexed corpus, not all R software. Missing evidence is unknown, not false. A link to a manual, changelog, repository, or archive does not mean its contents were crawled.

Use exactly the six node types and eight edge types below. Reject unknown types, unknown properties, incompatible endpoints, unsupported spans, and invalid enum values. LLM extraction is per chunk, queued, schema-validated, and grounded in that chunk; schema/prompt implementation belongs to Step 6. Deterministic selector facts are supplied to the extractor and must not be re-invented by the model.

## Node types and identity

All nodes have `id`, `type`, canonical `key`, display `name`, typed `props`, aliases, and one or more evidence records. Keys are assigned by application code, not trusted from LLM output. All strings use Unicode NFC and trimmed/collapsed whitespace unless preservation is specified. Properties below are the allowed domain properties; absent optional values are omitted, not invented.

| Type | Properties | Identity |
| --- | --- | --- |
| Package | `ecosystem: "R"`, `package_name: string` | `R:<exact package name>`. Preserve case and dots. Same name on the three CRAN mirrors identifies one package; never merge case-only variants without explicit evidence. |
| Release | `package_key: string`, `version: string` | Package key plus exact trimmed software-version string, e.g. `R:abctools@1.1.8`. Preserve `1.4-8`, do not coerce to semantic versioning. |
| Person | optional `orcid: string`, optional `email: string` | Verified ORCID first; otherwise a normalized explicit email with compatible full name; otherwise a provisional package-scoped full-name identity. See resolution rules below. |
| License | `expression: string` | Complete normalized license expression. Preserve `+ file LICENSE`, alternatives, and constraints. This is an observed label, not a legal interpretation. |
| Topic | `label: string` | Normalized explicit topic phrase, case-folded. Initial alias rules: `ABC` -> `approximate Bayesian computation` only where the text expands it; `ARIA` and `WCAG` are not interchangeable with accessibility. |
| Function | `package_key: string`, `symbol: string` | Package key plus exact case-sensitive R symbol, e.g. `R:abind::afill`. Same symbol in different packages is not the same function. |

Do not store a mutable global `latest_version`, license, maintainer, publication date, function description, or package description on the Package node. These can differ by source/release and remain evidence-backed observations. Descriptions and dates may be returned from evidence; display names are labels, not canonical factual answers.

`R` in a Depends field is a runtime constraint, not an R package named `R`. Preserve it as a selector observation attached to the package's evidence; do not emit a Package dependency edge for it.

## Allowed edges

| Type | Source -> target | Allowed properties | Evidence required |
| --- | --- | --- | --- |
| DEPENDS_ON | Package -> Package | `kind: "depends" or "imports"`; optional `constraint_raw: string` | An explicit Depends/Imports item, or prose stating the equivalent relationship with an unambiguous kind. Preserve the supplied version constraint. |
| SUGGESTS | Package -> Package | optional `constraint_raw: string` | Explicit Suggests item; optional support must not be traversed as a required dependency. |
| HAS_RELEASE | Package -> Release | none | Package/version selector value with a supporting text span. This means the source reports that release, not that it is globally latest. |
| AUTHORED_BY | Package -> Person | `role: "aut"` | Explicit author role. Contributor, funder, copyright-holder, and maintainer roles alone do not establish authorship. |
| MAINTAINED_BY | Package -> Person | none | Explicit Maintainer field or an unambiguous package creator/maintainer statement. `cre` in R Authors@R metadata may support this with its role retained in evidence. |
| LICENSED_UNDER | Package -> License | none | Complete License field or explicit license statement. |
| COVERS | Package -> Topic | none | A package-purpose sentence naming the topic, e.g. ABC, actigraphy, or accessibility. Mere citation or navigation text is insufficient. |
| PROVIDES_FUNCTION | Package -> Function | none | Explicit description of a package function, or an unambiguous function entry tied to that package. Do not classify datasets, README headings, package-help entries, or every code token as functions. |

For example, the abind description explicitly calls `adrop`, `asub`, and `afill` functions. Its rdrr list also describes `afill` as filling an array with subarrays. This supports PROVIDES_FUNCTION without pretending the full function manual was fetched. Deprecation and replacement are outside this ontology because this corpus does not establish reliable histories for them.

Duplicate edges share `(type, source, target, canonical properties)` and retain multiple evidence records. Different constraints/kinds remain distinct edges. Empty `props` is `{}`, never null. The application normalizes `≥`/`>=` and whitespace for comparison while retaining the exact source constraint in evidence. Never select a newer package version by lexicographic ordering.

## Provenance and source disagreement

Each node and edge must have evidence containing:

- `chunk_id`, document ID, document version, document content hash, source URL, and site.
- Exact supporting span and its location in the chunk; preserve original block/row/item location through chunking.
- Extraction method (`selector` or `llm`), ontology version, and extractor/prompt/model configuration identifiers as applicable.
- Optional `observed_release_key`, only when that same document states a software version. It describes the source package's reported release, not the version of an imported package.

All facts in an answer must be scoped to eligible, current document evidence and the user's site filter. A source's assertion of a dependency does not prove compatibility between the exact releases displayed on two different pages. A version constraint is not a resolved installed version.

Example: CRAN reports abctools `1.1.8`, rdrr reports `1.1.7`. One Package node has two HAS_RELEASE edges supported by different sources. A comparison answer names both sources. A same-release conflict in maintainer/license/constraint is also retained with separate evidence; no last-write-wins factual overwrite is allowed.

For current answers, hide superseded/removed document evidence immediately. On re-extraction, append current evidence and remove obsolete evidence; delete edges with no current support. Remove unsupported aliases/nodes or mark them unavailable to retrieval. A referenced package with no crawled page can still have a node supported by an incoming dependency mention, but its other properties remain unknown.

## Entity resolution and aliases

1. **Packages:** parse canonical package paths or verified `package` selector values. Only the approved three site patterns map into the R/CRAN namespace. Do not use lowercased title matching.
2. **Releases/functions:** require a resolved parent package and exact version/symbol. A crawl version such as `versions.version = 1` is never a software release.
3. **People with identifiers:** normalize an explicitly supplied ORCID URL to its identifier and validate its format/check digit. An exact nonconflicting ORCID is strong identity evidence. Normalize obfuscated email only inside an explicit contact field (`name at domain` -> `name@domain`); case-fold the domain, preserve the local part. Require a compatible full name when matching on email, and reject merges with conflicting ORCIDs or incompatible names.
4. **People without identifiers:** strip role annotations/honorifics for comparison and retain original labels as aliases. Exact normalized full name plus the same package/role context can link mentions across sites; a name alone across unrelated packages is insufficient. Do not reorder names such as `Blum Michael` automatically. Initials, fuzzy names, and transliterations remain separate provisional mentions unless a strong identifier or an explicitly reviewed alias resolves them.
5. **Organizations:** the six-type ontology has no Organization node. Skip organizational authors rather than cast them as Person; retain their text for ordinary RAG. Do not invent personal identities from publisher/funder labels.
6. **Licenses:** collapse whitespace and normalize `≥` to `>=`; otherwise keep full expressions distinct. In particular, do not silently equate an expanded CRAN license expression with a shorter mirror expression.
7. **Topics:** use the explicit phrase and a small versioned alias map grounded in observed expansions. The LLM may extract new explicit topic phrases but may not invent new edge types or merge semantically related topics automatically.

Every merge records the two source mentions, rule, surviving ID, identifiers checked, and evidence. Keep aliases associated with their evidence so updates can invalidate them. Step 6 must hand-check 20 actual merges across easy and ambiguous cases; this design is not a completed merge audit.

## Selector reuse

| Phase 1 input | Graph/observation use |
| --- | --- |
| `package`, source path | Package identity; validate any disagreement |
| `version` | Release plus HAS_RELEASE |
| `depends`, `imports` | DEPENDS_ON with separate kind and per-item constraints; preserve `R` runtime observation |
| `suggests` | SUGGESTS |
| `author`, METACRAN `authors` | Parse role-bearing author mentions into AUTHORED_BY where explicit |
| `maintainer`, explicit `cre` | MAINTAINED_BY; role/identifier evidence |
| `license` | LICENSED_UNDER |
| `published`, `needscompilation` | Source-scoped selector observations for RAG; no extra node/edge types |
| Purpose paragraphs and explicit function descriptions | Queued LLM extraction for COVERS/PROVIDES_FUNCTION and other allowed unambiguous facts |

Split dependency lists only outside parentheses. Split author lists only outside brackets/parentheses; commas inside `[aut, cre]` are not person separators. Never ask the LLM to rediscover a selector value already supplied. If selector and text disagree, flag the record rather than silently replace either.

## Traversal contract for later implementation

- Default required-dependency traversal follows DEPENDS_ON only, preserving `kind`. Include SUGGESTS only when the question explicitly asks about optional dependencies.
- Retrieve at least two hops with PostgreSQL `WITH RECURSIVE`; allow reverse traversal for author/maintainer listings, with the direction included in returned paths.
- Bound depth (default 2, maximum 6), visited nodes, edge count, and token budget. Detect cycles without treating an unfinished traversal as a complete dependency list.
- Resolve names from the user question, not from evaluation gold paths. The eight gold paths in `eval/questions.json` are scoring evidence, never runtime retrieval hints.
- Return the traversed subgraph and the supporting chunks. Verify each returned edge has eligible current evidence; site filters apply to evidence, not just node labels.
- A Package -> Package -> Person/License/Function/Release path is a valid two-hop join. At least some evaluation questions also require Package -> Package -> Package chains.

## Design acceptance

Six node types and eight edge types are fixed for ontology v1. The 30-question set exercises source disagreement, required dependency chains, people, licenses, functions, and refusals. Changes to types/identity rules after acceptance require a new ontology version and corresponding cache invalidation/re-extraction plan.
