"""Guard against invalid gold citations, graph paths, and corpus drift."""
import copy
import json
from pathlib import Path
import sys
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))
from validate_phase2_eval import validate


class EvaluationEvidence(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs = [json.loads((ROOT / "eval" / name).read_text(encoding="utf-8"))
                      for name in ("questions.json", "corpus-manifest.json", "source-evidence.json")]

    def setUp(self):
        self.questions, self.manifest, self.evidence = copy.deepcopy(self.inputs)

    def check(self, corpus=None):
        return validate(self.questions, self.manifest, self.evidence, corpus)

    def question(self, question_id):
        return next(q for q in self.questions["questions"] if q["id"] == question_id)

    def test_frozen_evidence_validates_without_claiming_full_corpus_check(self):
        result = self.check()
        self.assertEqual(result["status"], "passed")
        self.assertFalse(result["full_corpus_checks"])

    def test_fabricated_citation_text_is_rejected(self):
        self.question("sf01")["evidence"][0]["quote"] = "Version: | 999.0.0"
        with self.assertRaisesRegex(ValueError, "Quote/locator mismatch"):
            self.check()

    def test_wrong_document_version_is_rejected(self):
        self.question("sf01")["evidence"][0]["document_version"] += 1
        with self.assertRaisesRegex(ValueError, "Wrong evidence provenance"):
            self.check()

    def test_disconnected_multihop_path_is_rejected(self):
        self.question("mh01")["gold_path"][1]["from"] = "unrelated-package"
        with self.assertRaisesRegex(ValueError, "Disconnected gold path"):
            self.check()

    def test_invented_relationship_is_rejected(self):
        self.question("mh01")["gold_path"][0]["relation"] = "MAYBE_REQUIRES"
        with self.assertRaisesRegex(ValueError, "Invalid ontology edge"):
            self.check()

    def test_evidence_outside_site_filter_is_rejected(self):
        self.question("sf01")["site_filter"] = ["metacran"]
        with self.assertRaisesRegex(ValueError, "Evidence outside requested sites"):
            self.check()

    def test_refusal_cannot_reuse_a_positive_gold_citation(self):
        question = self.question("ua01")
        question["evidence"] = copy.deepcopy(self.question("sf01")["evidence"])
        question["expected_source_urls"] = [question["evidence"][0]["source_url"]]
        with self.assertRaisesRegex(ValueError, "Refusal cannot have positive gold sources"):
            self.check()

    def test_changed_corpus_is_not_silently_accepted(self):
        with self.assertRaisesRegex(ValueError, "corpus drift"):
            self.check([])


if __name__ == "__main__":
    unittest.main()
