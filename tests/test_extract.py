import sys,unittest
from pathlib import Path
sys.path.insert(0,"scripts")
from extract import extract
class Extraction(unittest.TestCase):
    def test_structure(self):
        doc=extract(Path("tests/structured.html").read_text(),"https://example.org/p/1")
        self.assertEqual(doc["blocks"][-1]["rows"][1],["M","18"])
        self.assertEqual(doc["fields"]["sku"],"H-1")
        self.assertEqual(doc["fields"]["fabric weight"],"320 GSM")
        self.assertEqual(doc["links"],[{"target":"https://example.org/catalog?page=2","text":"Next"}])
        self.assertNotIn("SECRET",str(doc));self.assertNotIn("footer text",str(doc))
    def test_invalid(self):
        with self.assertRaises(ValueError):extract("<script>0</script>","https://example.org")
