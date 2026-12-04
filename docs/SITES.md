# R package documentation sources

The active profile is `config/sites.software.json`. Public crawls completed on 4 December 2026; evidence is in `artifacts/public-*.json` and `artifacts/public-preflight/`.

| Role | Source | Request interval | Cleaned documents |
|---|---|---|---:|
| A: static | https://cran.r-project.org/web/packages/available_packages_by_name.html | 2 seconds | 179 |
| B: JavaScript | https://rdrr.io/find/?repos=cran | 2.5 seconds | 180 |
| C: pagination | https://r-pkg.org/pkglist | 10 seconds, required by saved robots policy | 511 |

The rdrr finder produced 52 in-scope links after rendering versus one in the raw HTML. Its package details use HTTP. METACRAN exposes Next page links with a startkey cursor. Its 520-URL run saved 513 URLs and recorded seven HTTP 500 failures after three attempts each. Listings count toward processed URLs but need not become cleaned documents.

The export contains 870 public documents. A separate local fixture demonstrates three versions; it is not counted as a public source. Local apparel fixtures also support repeatable failure and 1/2/4-worker scaling tests.

## Scope and access

The crawler identifies itself with a configured contact address, checks robots rules and shares host timing across workers. CRAN DESCRIPTION files, archives and off-scope paths are excluded. Saved policy snapshots document the checks; they do not grant blanket redistribution permission. Retain source links and package license metadata.

Earlier candidates were excluded after access checks: ScrapingCourse ecommerce, R-universe, RDocumentation search and Bioconductor versioned package paths. Posit was considered but not adopted. The older wholesale and software-candidates profiles are research artifacts, not the active submission configuration.
