"""Cross-runtime fixtures captured from the existing browser rules at v0.6."""
import math
import unittest

from training.duel import BY_ID, CARDS, calculate, definitely_partial, initial, opening


class TrainingLabels(unittest.TestCase):
    def test_catalog_and_opening(self):
        self.assertEqual(len(BY_ID), len(CARDS))
        self.assertEqual(len(BY_ID), 124)
        self.assertEqual(len(initial(BY_ID["Goblin Gang"])), 2)
        self.assertEqual(len(initial(BY_ID["Golem"])), 1)
        self.assertEqual(initial(BY_ID["Goblin Curse"]), [])
        self.assertEqual(opening(BY_ID["Hog Rider"]), 2.8)
        self.assertEqual(opening(BY_ID["Goblin Barrel"]), 0)
        self.assertIsNone(opening(BY_ID["Arrows"]))

    def test_training_pool(self):
        available = set()
        for attack in BY_ID:
            for towers in range(3):
                outcome = calculate(attack, None, towers=towers)
                self.assertIsNone(outcome["effectiveDelay"])
                if outcome["time"] is not None and outcome["status"] in {"clear", "leak"}:
                    available.add(attack)
                    self.assertFalse(definitely_partial(attack, None))
        self.assertEqual(len(available), 63)
        self.assertIn("Goblin Barrel", available)
        self.assertTrue(available.isdisjoint({"Mirror", "Clone", "Goblin Drill", "Arrows"}))

    def test_default_form_labels(self):
        # Fixture columns after the inputs are status, tower HP lost, end and activation.
        fixtures = [
            ("Hog Rider", None, 0, 1, True, "leak", 1902, 12.4, None),
            ("Hog Rider", "Cannon", 1, 1, True, "clear", 0, 6.8, 1),
            ("Hog Rider", "Cannon", 1.1, 1, True, "leak", 317, 8.4, 1.1),
            ("Hog Rider", "Cannon", 1, 1, False, "leak", 634, 5.9, 1),
            ("Hog Rider", "Cannon", 0.23, 1, True, "clear", 0, 6.8, 0.25),
            ("Hog Rider", "Mirror", 0, 1, True, "context", None, None, None),
            ("Clone", "Cannon", 0, 1, True, "context", None, None, None),
            ("Cannon", "Knight", 0, 1, True, "passive", None, None, None),
            ("Arrows", "Cannon", 0, 1, True, "leak", 75, None, None),
            ("Royal Giant", "Cannon", 2, 2, False, "leak", 921, 7.6, 2),
            ("Goblin Barrel", "The Log", 0.6, 1, True, "clear", 0, 0.6, 0.6),
            ("Goblin Barrel", "The Log", 0.7, 1, True, "leak", 375, 0.7, 0.7),
            ("Goblin Barrel", "Ice Spirit", 0, 1, True, "partial", 125, 2, 0),
            ("Balloon", "Musketeer", 0.1, 1, True, "partial", 0, 4.8, 0.1),
            ("Skeleton Army", "Valkyrie", 0, 0, True, "clear", 0, 0.9, 0),
            ("Golem", "Cannon", 1, 1, True, "partial", 2121, 30, 1),
            ("Golem", "P.E.K.K.A", 2, 0, True, "leak", 1467, 19, 2),
            ("Golem", "Goblin Cage", 0.7, 1, True, "leak", 987, 21.3, 0.7),
            ("Goblin Gang", "Arrows", 1.2, 1, True, "clear", 0, 1.35, 1.2),
            ("Guards", "Arrows", 1.5, 1, True, "clear", 0, 2.8, 1.5),
            ("Bomber", "Skeletons", 2.1, 1, True, "clear", 0, 2, None),
            ("Goblins", "Heal Spirit", 1, 1, True, "leak", 125, 3.6, 1),
            ("Goblins", "Heal Spirit", 1.2, 1, True, "clear", 0, 3.6, 1.2),
            ("X-Bow", "Knight", 0.4, 1, True, "leak", 1037, 7.3, 0.4),
            ("Elixir Golem", "Ram Rider", 0, 1, True, "partial", 0, 6.5, 0),
            ("Barbarians", "Void", 0.6, 1, True, "clear", 0, 6, 0.6),
            ("Ronin", "Knight", 3, 1, True, "leak", 742, 10, 3),
        ]
        for a, d, delay, towers, pull, status, damage, end, activation in fixtures:
            with self.subTest(attack=a, defense=d, delay=delay, towers=towers, pull=pull):
                outcome = calculate(a, d, delay=delay, towers=towers, pull=pull)
                self.assertEqual(outcome, dict(status=status, damage=damage, time=end,
                                               effectiveDelay=activation))
                if status in ("clear", "leak") and end is not None:
                    self.assertFalse(definitely_partial(a, d))

    def test_invalid_inputs(self):
        for key, value in [("delay", -1), ("delay", 4.0001), ("delay", math.nan),
                           ("towers", 3), ("towers", True), ("pull", 1)]:
            with self.assertRaises(ValueError):
                calculate("Hog Rider", "Cannon", **{key: value})
        with self.assertRaises(ValueError):
            calculate("Hog Rider", "???")
