import sys,unittest
from pathlib import Path
sys.path.insert(0,"scripts")
from extract import extract
class Extraction(unittest.TestCase):
    def test_metacran_package_metadata_and_code(self):
        doc=extract(Path("tests/metacran-package.html").read_text(encoding="utf-8"),"https://r-pkg.org/pkg/a11yShiny")
        self.assertEqual(doc['fields']['package'],'a11yShiny')
        self.assertEqual(doc['fields']['version'],'0.1.4')
        self.assertEqual(doc['fields']['license'],'EUPL-1.2')
        self.assertIn('shiny',doc['fields']['imports'])
        self.assertTrue(any(b['type']=='pre' for b in doc['blocks']))
    def test_rdrr_javascript_pagination(self):
        source=Path("tests/rdrr-listing.html").read_text(encoding="utf-8")
        url="https://rdrr.io/find/?repos=cran&page=0&fuzzy_slug="
        doc=extract(source,url)
        self.assertIn({"target":"https://rdrr.io/find/?repos=cran&page=1&fuzzy_slug=","text":"Next page"},doc["links"])
        last=extract(source.replace('ifind-next','disabled ifind-next'),url)
        self.assertFalse(any(link["text"]=="Next page" for link in last["links"]))
    def test_cran_package_metadata(self):
        doc=extract(Path("tests/cran-package.html").read_text(encoding="utf-8"),"https://cran.r-project.org/web/packages/a11yShiny/index.html")
        self.assertEqual(doc["fields"]["package"],"a11yShiny")
        self.assertEqual(doc["fields"]["version"],"0.1.4")
        self.assertEqual(doc["fields"]["license"],"EUPL-1.2")
        self.assertIn("shiny",doc["fields"]["imports"])
        self.assertTrue(any(b["type"]=="table" for b in doc["blocks"]))
    def test_structure(self):
        doc=extract(Path("tests/structured.html").read_text(),"https://example.org/p/1")
        self.assertEqual(doc["blocks"][-1]["rows"][1],["M","18"])
        self.assertEqual(doc["fields"]["sku"],"H-1")
        self.assertEqual(doc["fields"]["fabric weight"],"320 GSM")
        self.assertEqual(doc["links"],[{"target":"https://example.org/catalog?page=2","text":"Next"}])
        self.assertNotIn("SECRET",str(doc));self.assertNotIn("footer text",str(doc))
    def test_invalid(self):
        with self.assertRaises(ValueError):extract("<script>0</script>","https://example.org")
