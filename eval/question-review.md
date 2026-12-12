# Evaluation question review

Corpus revision: `phase2-2026-12-12-v2`. Agent-checked against stored source blocks; this corpus revision was accepted with Step 4 on December 12, 2026.

Generated from `questions.json`; edit JSON first and regenerate this view.

## sf01 - single_fact

What version of abctools is reported by the stored CRAN page?

**Expected answer:** CRAN reports abctools 1.1.8.

Source: [https://cran.r-project.org/web/packages/abctools/index.html](https://cran.r-project.org/web/packages/abctools/index.html); document 2272, version 1.

> Version: | 1.1.8

## sf02 - single_fact

What license does the stored CRAN page list for a11yShiny?

**Expected answer:** EUPL-1.2.

Source: [https://cran.r-project.org/web/packages/a11yShiny/index.html](https://cran.r-project.org/web/packages/a11yShiny/index.html); document 2251, version 1.

> License: | EUPL-1.2

## sf03 - single_fact

What publication date does the stored CRAN page show for ABACUS?

**Expected answer:** 2019-09-20.

Source: [https://cran.r-project.org/web/packages/ABACUS/index.html](https://cran.r-project.org/web/packages/ABACUS/index.html); document 2259, version 1.

> Published: | 2019-09-20

## sf04 - single_fact

Who maintains abind according to its stored CRAN page?

**Expected answer:** Tony Plate.

Source: [https://cran.r-project.org/web/packages/abind/index.html](https://cran.r-project.org/web/packages/abind/index.html); document 2281, version 1.

> Maintainer: | Tony Plate <tplate at acm.org>

## sf05 - single_fact

What minimum R version does AATtools declare on its stored CRAN page?

**Expected answer:** R 3.6.0 or later.

Source: [https://cran.r-project.org/web/packages/AATtools/index.html](https://cran.r-project.org/web/packages/AATtools/index.html); document 2257, version 1.

> Depends: | R (≥ 3.6.0)

## sf06 - single_fact

Does acepack require compilation according to its stored CRAN metadata?

**Expected answer:** Yes; NeedsCompilation is yes.

Source: [https://cran.r-project.org/web/packages/acepack/index.html](https://cran.r-project.org/web/packages/acepack/index.html); document 2333, version 1.

> NeedsCompilation: | yes

## sf07 - single_fact

What does abc.data contain according to the stored CRAN description?

**Expected answer:** Data used by functions of the abc package.

Source: [https://cran.r-project.org/web/packages/abc.data/index.html](https://cran.r-project.org/web/packages/abc.data/index.html); document 2262, version 1.

> Contains data which are used by functions of the 'abc' package.

## sf08 - single_fact

How does the stored rdrr acepack page describe avas?

**Expected answer:** Additivity and variance stabilization for regression.

Source: [https://rdrr.io/cran/acepack/](https://rdrr.io/cran/acepack/); document 2529, version 1.

> avas: Additivity and variance stabilization for regression

## sf09 - single_fact

What AATtools version is displayed on the stored METACRAN page?

**Expected answer:** 0.0.3.

Source: [https://r-pkg.org/pkg/AATtools](https://r-pkg.org/pkg/AATtools); document 2614, version 2.

> 0.0.3 by Sercan Kahveci , 2 years ago

## sf10 - single_fact

Which WCAG version and conformance level does the stored METACRAN a11yShiny description name?

**Expected answer:** WCAG 2.1 AA.

Source: [https://r-pkg.org/pkg/a11yShiny](https://r-pkg.org/pkg/a11yShiny); document 2612, version 2.

> Accessible wrappers for popular 'shiny' UI components, enforcing ARIA attributes and structural requirements in line with BITV 2.0 (Barrierefreie-Informationstechnik-Verordnung) and WCAG 2.1 AA. Covers action buttons, text and select inputs, fluid page layouts with HTML landmarks and skip links, 'DT' data tables, and bar and line graphs from 'ggplot2'. Components validate label presence, expose keyboard-accessible ARIA states, and provide a high-contrast toggle. This package was developed by d-fine GmbH on behalf of the German Federal Ministry of Research, Technology and Space (BMFTR).

## ms01 - multi_source

Compare the abctools versions reported by the stored CRAN and rdrr pages. Do they agree?

**Expected answer:** No. CRAN reports 1.1.8; rdrr reports 1.1.7. These are source-specific observations, not a claim about the globally latest release.

Source: [https://cran.r-project.org/web/packages/abctools/index.html](https://cran.r-project.org/web/packages/abctools/index.html); document 2272, version 1.

> Version: | 1.1.8

Source: [https://rdrr.io/cran/abctools/](https://rdrr.io/cran/abctools/); document 2456, version 1.

> Version | 1.1.7

## ms02 - multi_source

Compare the actibase versions reported by the stored CRAN and rdrr pages. Do they agree?

**Expected answer:** No. CRAN reports 0.9.0; rdrr reports 0.6.0. These are source-specific observations, not a claim about the globally latest release.

Source: [https://cran.r-project.org/web/packages/actibase/index.html](https://cran.r-project.org/web/packages/actibase/index.html); document 2366, version 1.

> Version: | 0.9.0

Source: [https://rdrr.io/cran/actibase/](https://rdrr.io/cran/actibase/); document 2567, version 1.

> Version | 0.6.0

## ms03 - multi_source

Compare the acepack versions reported by the stored CRAN and rdrr pages. Do they agree?

**Expected answer:** No. CRAN reports 1.6.3; rdrr reports 1.6.1. These are source-specific observations, not a claim about the globally latest release.

Source: [https://cran.r-project.org/web/packages/acepack/index.html](https://cran.r-project.org/web/packages/acepack/index.html); document 2333, version 1.

> Version: | 1.6.3

Source: [https://rdrr.io/cran/acepack/](https://rdrr.io/cran/acepack/); document 2529, version 1.

> Version | 1.6.1

## ms04 - multi_source

Do the stored CRAN and METACRAN AATtools pages agree on its license? Cite both.

**Expected answer:** Yes. Both state GPL-3.

Source: [https://cran.r-project.org/web/packages/AATtools/index.html](https://cran.r-project.org/web/packages/AATtools/index.html); document 2257, version 1.

> License: | GPL-3

Source: [https://r-pkg.org/pkg/AATtools](https://r-pkg.org/pkg/AATtools); document 2614, version 2.

> GPL-3 license

## ms05 - multi_source

Compare the purpose of a11yShiny on stored CRAN with ABACUS on stored METACRAN.

**Expected answer:** a11yShiny provides accessible Shiny UI wrappers with ARIA and accessibility requirements; ABACUS provides Shiny apps for communicating and understanding statistics.

Source: [https://cran.r-project.org/web/packages/a11yShiny/index.html](https://cran.r-project.org/web/packages/a11yShiny/index.html); document 2251, version 1.

> Accessible wrappers for popular 'shiny' UI components, enforcing ARIA attributes and structural requirements in line with BITV 2.0 (Barrierefreie-Informationstechnik-Verordnung) and WCAG 2.1 AA. Covers action buttons, text and select inputs, fluid page layouts with HTML landmarks and skip links, 'DT' data tables, and bar and line graphs from 'ggplot2'. Components validate label presence, expose keyboard-accessible ARIA states, and provide a high-contrast toggle. This package was developed by d-fine GmbH on behalf of the German Federal Ministry of Research, Technology and Space (BMFTR).

Source: [https://r-pkg.org/pkg/ABACUS](https://r-pkg.org/pkg/ABACUS); document 2625, version 2.

> A set of Shiny apps for effective communication and understanding in statistics. The current version includes properties of normal distribution, properties of sampling distribution, one-sample z and t tests, two samples independent (unpaired) t test and analysis of variance.

## ms06 - multi_source

What does the stored rdrr actiread page say acti_read_gt3x does, and which actiread version does stored CRAN report?

**Expected answer:** rdrr describes acti_read_gt3x as reading a GT3X file; CRAN reports actiread 0.10.0.

Source: [https://rdrr.io/cran/actiread/](https://rdrr.io/cran/actiread/); document 2573, version 1.

> acti_read_gt3x: Read GT3X file

Source: [https://cran.r-project.org/web/packages/actiread/index.html](https://cran.r-project.org/web/packages/actiread/index.html); document 2373, version 1.

> Version: | 0.10.0

## mh01 - multi_hop

Which data-only package lies two Depends hops downstream of abctools in the stored CRAN pages, and what does it contain? Show both dependency links.

**Expected answer:** abctools Depends on abc, which Depends on abc.data. abc.data contains data used by abc functions.

Source: [https://cran.r-project.org/web/packages/abctools/index.html](https://cran.r-project.org/web/packages/abctools/index.html); document 2272, version 1.

> Depends: | R (≥ 2.10), abc , abind , parallel , plyr , Hmisc

Source: [https://cran.r-project.org/web/packages/abc/index.html](https://cran.r-project.org/web/packages/abc/index.html); document 2261, version 1.

> Depends: | R (≥ 2.10), abc.data , nnet , quantreg , MASS , locfit

Source: [https://cran.r-project.org/web/packages/abc.data/index.html](https://cran.r-project.org/web/packages/abc.data/index.html); document 2262, version 1.

> Contains data which are used by functions of the 'abc' package.

Path: abctools --DEPENDS_ON--> abc; abc --DEPENDS_ON--> abc.data

## mh02 - multi_hop

Who maintains the multidimensional-array combining package listed in the stored CRAN abctools Depends field?

**Expected answer:** The package is abind, and its maintainer is Tony Plate.

Source: [https://cran.r-project.org/web/packages/abctools/index.html](https://cran.r-project.org/web/packages/abctools/index.html); document 2272, version 1.

> Depends: | R (≥ 2.10), abc , abind , parallel , plyr , Hmisc

Source: [https://cran.r-project.org/web/packages/abind/index.html](https://cran.r-project.org/web/packages/abind/index.html); document 2281, version 1.

> Combine multidimensional arrays into a single array. This is a generalization of 'cbind' and 'rbind'. Works with vectors, matrices, and higher-dimensional arrays (aka tensors). Also provides functions 'adrop', 'asub', and 'afill' for manipulating, extracting and replacing data in arrays.

Source: [https://cran.r-project.org/web/packages/abind/index.html](https://cran.r-project.org/web/packages/abind/index.html); document 2281, version 1.

> Maintainer: | Tony Plate <tplate at acm.org>

Path: abctools --DEPENDS_ON--> abind; abind --MAINTAINED_BY--> Tony Plate

## mh03 - multi_hop

Among the stored CRAN abctools Depends entries, which package implements ABC algorithms, and what license does that dependency declare? Cite the dependency link and its license.

**Expected answer:** abctools Depends on abc; abc declares GPL (>= 3).

Source: [https://cran.r-project.org/web/packages/abctools/index.html](https://cran.r-project.org/web/packages/abctools/index.html); document 2272, version 1.

> Depends: | R (≥ 2.10), abc , abind , parallel , plyr , Hmisc

Source: [https://cran.r-project.org/web/packages/abc/index.html](https://cran.r-project.org/web/packages/abc/index.html); document 2261, version 1.

> License: | GPL (≥ 3)

Source: [https://cran.r-project.org/web/packages/abc/index.html](https://cran.r-project.org/web/packages/abc/index.html); document 2261, version 1.

> Implements several ABC algorithms for performing parameter estimation, model selection, and goodness-of-fit. Cross-validation tools are also available for measuring the accuracy of ABC estimates, and to calculate the misclassification probabilities of different models.

Path: abctools --DEPENDS_ON--> abc; abc --LICENSED_UNDER--> GPL (>= 3)

## mh04 - multi_hop

What minimum lubridate version is required by the baseline actigraphy package imported by actiplot? Name the intermediate package and cite both stored CRAN Imports fields.

**Expected answer:** actiplot Imports actibase; actibase Imports lubridate version 1.9.0 or later.

Source: [https://cran.r-project.org/web/packages/actiplot/index.html](https://cran.r-project.org/web/packages/actiplot/index.html); document 2372, version 1.

> Imports: | actibase (≥ 0.6.0), ggplot2 , hms , rlang

Source: [https://cran.r-project.org/web/packages/actibase/index.html](https://cran.r-project.org/web/packages/actibase/index.html); document 2366, version 1.

> Imports: | magrittr , dplyr , lubridate (≥ 1.9.0), hms , tidyr , assertthat , vctrs

Source: [https://cran.r-project.org/web/packages/actibase/index.html](https://cran.r-project.org/web/packages/actibase/index.html); document 2366, version 1.

> Provides baseline functions for actigraphy and activity data. This package is intended to be extended by downstream overlays such as 'actiread', 'actimetrics', and 'stepcount'.

Path: actiplot --DEPENDS_ON--> actibase; actibase --DEPENDS_ON--> lubridate

## mh05 - multi_hop

Do the stored CRAN Imports fields connect actisomni to vctrs through a baseline actigraphy package? Identify the intermediate package and show both links.

**Expected answer:** Yes. actisomni Imports actibase, and actibase Imports vctrs.

Source: [https://cran.r-project.org/web/packages/actisomni/index.html](https://cran.r-project.org/web/packages/actisomni/index.html); document 2250, version 1.

> Imports: | actibase (≥ 0.8.0), dplyr , lubridate , assertthat , tibble , stats , asleep (≥ 0.4.0), sleeper

Source: [https://cran.r-project.org/web/packages/actibase/index.html](https://cran.r-project.org/web/packages/actibase/index.html); document 2366, version 1.

> Imports: | magrittr , dplyr , lubridate (≥ 1.9.0), hms , tidyr , assertthat , vctrs

Source: [https://cran.r-project.org/web/packages/actibase/index.html](https://cran.r-project.org/web/packages/actibase/index.html); document 2366, version 1.

> Provides baseline functions for actigraphy and activity data. This package is intended to be extended by downstream overlays such as 'actiread', 'actimetrics', and 'stepcount'.

Path: actisomni --DEPENDS_ON--> actibase; actibase --DEPENDS_ON--> vctrs

## mh06 - multi_hop

Which minimum read.gt3x version is required by the actigraphy-reading package imported by actisensorlog? Identify that package and cite both stored CRAN Imports fields.

**Expected answer:** actisensorlog Imports actiread; actiread Imports read.gt3x 0.2.0 or later.

Source: [https://cran.r-project.org/web/packages/actisensorlog/index.html](https://cran.r-project.org/web/packages/actisensorlog/index.html); document 2249, version 1.

> Imports: | actibase (≥ 0.8.0), actiread , assertthat , dplyr , geosphere , janitor , lubridate , lutz , tidyr

Source: [https://cran.r-project.org/web/packages/actiread/index.html](https://cran.r-project.org/web/packages/actiread/index.html); document 2373, version 1.

> Imports: | actibase (≥ 0.9.0), GGIRread , read.gt3x (≥ 0.2.0), R.utils , dplyr , lubridate , assertthat , cli , tibble , readr , tools , utils

Source: [https://cran.r-project.org/web/packages/actiread/index.html](https://cran.r-project.org/web/packages/actiread/index.html); document 2373, version 1.

> Provides baseline functions for reading actigraphy and activity data, relying on baseline functions from 'actibase'. Reads data from 'Axivity' 'CWA' < https://axivity.com/ >, ActiGraph 'GT3X' < https://academic.ametris.com/actigraph-wgt3x-bt >, 'GENEActiv' and 'Genea' binary files, 'Parmay Tech Matrix' binary files, 'SensorLog' < https://sensorlog.berndthomas.net/ >, and 'SensorLogger' < https://www.tszheichoi.com/sensorlogger > zipped CSV files.

Path: actisensorlog --DEPENDS_ON--> actiread; actiread --DEPENDS_ON--> read.gt3x

## mh07 - multi_hop

Which array-filling function is provided by the multidimensional-array dependency in the stored CRAN abctools Depends field, according to that dependency's rdrr page? Identify the package and function.

**Expected answer:** abctools Depends on abind; abind provides afill, described as filling an array with subarrays.

Source: [https://cran.r-project.org/web/packages/abctools/index.html](https://cran.r-project.org/web/packages/abctools/index.html); document 2272, version 1.

> Depends: | R (≥ 2.10), abc , abind , parallel , plyr , Hmisc

Source: [https://rdrr.io/cran/abind/](https://rdrr.io/cran/abind/); document 2467, version 1.

> afill: Fill an array with subarrays

Source: [https://rdrr.io/cran/abind/](https://rdrr.io/cran/abind/); document 2467, version 1.

> Combine multidimensional arrays into a single array. This is a generalization of 'cbind' and 'rbind'. Works with vectors, matrices, and higher-dimensional arrays (aka tensors). Also provides functions 'adrop', 'asub', and 'afill' for manipulating, extracting and replacing data in arrays.

Path: abctools --DEPENDS_ON--> abind; abind --PROVIDES_FUNCTION--> abind::afill

## mh08 - multi_hop

What release does rdrr report for the baseline actigraphy package imported by actiread on stored CRAN? Identify the dependency and distinguish that release observation from the CRAN dependency constraint.

**Expected answer:** CRAN actiread Imports actibase, and rdrr reports actibase 0.6.0. That observation does not establish that 0.6.0 satisfies the CRAN constraint.

Source: [https://cran.r-project.org/web/packages/actiread/index.html](https://cran.r-project.org/web/packages/actiread/index.html); document 2373, version 1.

> Imports: | actibase (≥ 0.9.0), GGIRread , read.gt3x (≥ 0.2.0), R.utils , dplyr , lubridate , assertthat , cli , tibble , readr , tools , utils

Source: [https://rdrr.io/cran/actibase/](https://rdrr.io/cran/actibase/); document 2567, version 1.

> Version | 0.6.0

Source: [https://rdrr.io/cran/actibase/](https://rdrr.io/cran/actibase/); document 2567, version 1.

> Provides baseline functions for actigraphy and activity data. This package is intended to be extended by downstream overlays such as 'actiread', 'actimetrics', and 'stepcount'.

Path: actiread --DEPENDS_ON--> actibase; actibase --HAS_RELEASE--> actibase@0.6.0

## li01 - listing

Across the stored CRAN package pages in this corpus, list all packages whose Maintainer field names Blum Michael.

**Expected answer:** abc and abc.data. This list is limited to the stored CRAN corpus.

Source: [https://cran.r-project.org/web/packages/abc/index.html](https://cran.r-project.org/web/packages/abc/index.html); document 2261, version 1.

> Maintainer: | Blum Michael <michael.blum.temp at gmail.com>

Source: [https://cran.r-project.org/web/packages/abc.data/index.html](https://cran.r-project.org/web/packages/abc.data/index.html); document 2262, version 1.

> Maintainer: | Blum Michael <michael.blum.temp at gmail.com>

## li02 - listing

Which functions does the stored CRAN abind description explicitly say it also provides, excluding cbind and rbind used for comparison?

**Expected answer:** adrop, asub, and afill.

Source: [https://cran.r-project.org/web/packages/abind/index.html](https://cran.r-project.org/web/packages/abind/index.html); document 2281, version 1.

> Combine multidimensional arrays into a single array. This is a generalization of 'cbind' and 'rbind'. Works with vectors, matrices, and higher-dimensional arrays (aka tensors). Also provides functions 'adrop', 'asub', and 'afill' for manipulating, extracting and replacing data in arrays.

## ua01 - unanswerable

What exact calendar date is the next abctools release scheduled for after the release shown in this corpus?

**Expected answer:** The stored sources do not provide this information.

**Absence review:** Stored package pages show existing releases; no scheduled next-release date is stated. A publication date is not a future release commitment.

Reviewed package pages: [https://cran.r-project.org/web/packages/abctools/index.html](https://cran.r-project.org/web/packages/abctools/index.html), [https://rdrr.io/cran/abctools/](https://rdrr.io/cran/abctools/), [https://r-pkg.org/pkg/abctools](https://r-pkg.org/pkg/abctools)

## ua02 - unanswerable

What is the measured peak RAM usage when actiread reads a 10 GB GT3X file on a machine with 16 GB RAM?

**Expected answer:** The stored sources do not provide this information.

**Absence review:** Reader functions and file formats are documented, but no benchmark for this file size and hardware is present. Do not estimate a measurement.

Reviewed package pages: [https://cran.r-project.org/web/packages/actiread/index.html](https://cran.r-project.org/web/packages/actiread/index.html), [https://rdrr.io/cran/actiread/](https://rdrr.io/cran/actiread/)

## ua03 - unanswerable

What is the monthly USD price of a paid support subscription for a11yShiny?

**Expected answer:** The stored sources do not provide this information.

**Absence review:** No paid support pricing is stated. Global search hits are mathematical support notation and unrelated funding text, not an a11yShiny subscription. Its license does not establish a support price.

Reviewed package pages: [https://cran.r-project.org/web/packages/a11yShiny/index.html](https://cran.r-project.org/web/packages/a11yShiny/index.html), [https://rdrr.io/cran/a11yShiny/](https://rdrr.io/cran/a11yShiny/), [https://r-pkg.org/pkg/a11yShiny](https://r-pkg.org/pkg/a11yShiny)

## ua04 - unanswerable

On what date was abind::afill deprecated, and which function officially replaced it?

**Expected answer:** The stored sources do not provide this information.

**Absence review:** Stored descriptions list afill as a provided function. Search hits describe replacing data in arrays, not replacing/deprecating the function. No deprecation date or official replacement is supplied.

Reviewed package pages: [https://cran.r-project.org/web/packages/abind/index.html](https://cran.r-project.org/web/packages/abind/index.html), [https://rdrr.io/cran/abind/](https://rdrr.io/cran/abind/), [https://r-pkg.org/pkg/abind](https://r-pkg.org/pkg/abind)
