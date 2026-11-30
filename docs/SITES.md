# Wholesale catalog research · 30 November 2026

The comparison question is which customizable garments meet a retailer's material, weight, sizing or decoration requirements. Price is optional because some brands quote only through distributors. Missing prices are stored as missing.

| Role | Candidate and evidence | Scope and remaining check |
|---|---|---|
| A · Static | AWDis displays 147 styles and numbered catalog pages. The JC305 page lists composition, decoration methods and 325 GSM. | /products/ and individual English product pages, two seconds per host request. The reviewed footer linked a privacy policy and separate image rights apply. Recheck current site terms and robots before a live run. Text only. The catalog count is an observed listing count, not an exported document count. |
| B · JavaScript | ScrapingCourse invites scraping practice. The JavaScript challenge returns an enable-JavaScript message in the initial HTML. The same host has a shop with 188 results. | One sandbox. Render the challenge and wait for product links. Fetch the ordinary shop/detail pages using HTTP. Spacing 1.5 s. One origin and site ID across both sections. |
| C · Paginated, 500+ detail pages | Blankstyle's tees listing showed results 1–36 of 1,339, numbered pagination and individual product links. | Private educational evaluation only, 2.5 s per host request. Terms restrict commercial use or personal gain without advance written permission. Public redistribution of an export has not been cleared. The app's retail use case does not grant those rights. Check the permitted scope before including this site's text in a shared submission. |

Web research could not retrieve all three current robots files. The running crawler fetches each host's policy before fetching a target and stops on inaccessible policy responses. Only local fixtures are active by default. The candidate profile is config/sites.wholesale.json. A practice-only profile is also included. If policies block a target, choose a permitted replacement; failing to meet the three-site requirement must be recorded.

## Primary sources

- AWDis catalog and pagination: https://awdis.com/products/ and https://awdis.com/products/?pf_page=2
- AWDis example and distributor pricing explanation: https://awdis.com/products/adapt-fleece-zoodie-jc305/ and https://awdis.com/faqs/
- AWDis privacy and 2024 media policy (historical): https://awdis.com/privacy-policy/ and https://www.norty.com/files/AWDis-Image-Video-Policy-2024.pdf
- Practice challenge, shop and example: https://www.scrapingcourse.com/javascript-rendering/ and https://www.scrapingcourse.com/ecommerce/
- Blankstyle inventory, pagination, terms: https://www.blankstyle.com/t-shirts and https://www.blankstyle.com/t-shirts?page=2 and https://www.blankstyle.com/terms-and-conditions
- Live robots paths: https://awdis.com/robots.txt and https://www.scrapingcourse.com/robots.txt and https://www.blankstyle.com/robots.txt

## Excluded catalogues

Independent Trading Co. prohibits spidering, crawling and scraping. BulkApparel prohibits automated access. Livostyle offers an MIT dataset but its storefront terms prohibit crawling. S&S product API access requires an account and key. Those targets are excluded from the crawl profiles.

Sources: https://www.independenttradingco.com/policies/terms-of-service · https://www.bulkapparel.com/terms · https://livostyle.com/it/policies/terms-of-service · https://github.com/arturayupov/womens-fashion-catalog-open-data · https://api.ssactivewear.com/V2/Products.aspx
