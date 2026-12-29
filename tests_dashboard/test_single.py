"""Independent checks of the dashboard's robust single-card optimum."""
import json
import unittest
from fractions import Fraction

from dashboard.single import attack_ids, solve
from training import duel
from training.waves import CLASSIC


class SingleOptimum(unittest.TestCase):
    def test_default_window_and_fixed_target(self):
        q = solve("Hog Rider", CLASSIC)
        self.assertEqual(q["baseline"]["damage"], 1902)
        self.assertEqual(q["candidates"], 8*37 + 1)
        self.assertEqual(q["best"]["id"], "Cannon")
        self.assertEqual(q["best"]["delta"], 1)
        self.assertEqual(q["best"]["clean_windows"], [[2, 8]])
        self.assertEqual(q["best"]["tick"], 5)
        self.assertEqual(q, json.loads(json.dumps(q, allow_nan=False)))

        # The uncertainty band may extend beyond the requested center range.
        fixed = solve("Hog Rider", ["Cannon"], earliest=10, latest=10)
        r = fixed["best"]
        self.assertEqual((r["start"], r["tick"], r["end"]), (8, 10, 12))
        self.assertEqual((r["damage"], r["worst"], r["mean"]), (0, 317, 126.8))
        self.assertEqual((r["zero"], r["n"], r["zero_rate"]), (3, 5, .6))
        self.assertEqual(r["windows"], [[10, 10]])
        self.assertEqual(r["clean_windows"], [])
        self.assertEqual(r["valid_count"], 1)

    def test_nonmonotone_windows_preserve_holes_and_select_widest(self):
        exact = solve("Goblins", ["Heal Spirit"], radius=0)["best"]
        self.assertEqual(exact["windows"], [[0, 9], [12, 25]])
        self.assertEqual(exact["clean_windows"], exact["windows"])
        self.assertEqual(exact["tick"], 18)
        self.assertEqual(exact["damages"][9:13], [0, 125, 125, 0])
        robust = solve("Goblins", ["Heal Spirit"], radius=2)["best"]
        self.assertEqual(robust["windows"], [[2, 7], [14, 23]])
        # Streamlit sessions should not share writable arrays through the scan cache.
        exact["damages"][10] = 0
        self.assertEqual(solve("Goblins", ["Heal Spirit"], radius=0)["best"]["damages"][10], 125)

    def test_boundary_inactive_and_partial_centers_do_not_qualify(self):
        at_edge = solve("Hog Rider", ["Cannon"], earliest=0, latest=1, radius=2)
        self.assertEqual(at_edge["ranked"], [at_edge["baseline"]])
        self.assertEqual(at_edge["candidates"], 1)
        self.assertEqual(at_edge["omitted"][0]["damages"][0], 0)
        partial = solve("Balloon", ["Musketeer"], earliest=2, latest=2, radius=2)
        self.assertEqual(partial["omitted"][0]["damages"][:5], [0, None, None, None, 240])
        inactive = solve("Bomber", ["Skeletons"], earliest=20, latest=20, radius=1)
        self.assertEqual(inactive["omitted"][0]["damages"][20:22], [0, None])

    def test_tower_only_clear_never_earns_credit(self):
        result = solve("Bomber", ["Skeletons"])
        self.assertEqual(result["best"], result["baseline"])
        self.assertEqual(result["ties"], [result["baseline"]])
        self.assertIsNone(result["best"]["id"])
        self.assertIsNone(result["best"]["delta"])
        self.assertIsNone(result["best"]["tick"])
        self.assertEqual(result["best"]["damage"], 0)
        self.assertEqual(result["best"]["cost"], 0)

    def test_budget_mirror_unknown_and_duplicate_defenders(self):
        rows = solve("Goblin Barrel", ["Fireball", "Mirror", "Clone", "?", "The Log", "The Log"],
                     budget=2)
        self.assertEqual(rows["best"]["id"], "The Log")
        self.assertEqual(rows["best"]["cost"], 2)
        self.assertEqual(rows["candidates"], 38)
        omitted = {r["id"]: r for r in rows["omitted"]}
        self.assertEqual(set(omitted), {"Fireball", "Mirror", "Clone", "?"})
        self.assertEqual(omitted["Fireball"]["damages"][0], 0)
        self.assertIn("预算", omitted["Fireball"]["reason"])
        self.assertTrue(all(d is None for d in omitted["Mirror"]["damages"]))
        for deck in [[], CLASSIC]:
            result = solve("Hog Rider", deck, budget=0)
            self.assertIsNone(result["best"]["id"])
            self.assertEqual(len(result["omitted"]), len(deck))

    def test_all_124_classified_and_cheapest_tied_cards_explicit(self):
        deck = list(duel.BY_ID)
        answer = solve("Hog Rider", deck)
        self.assertEqual(len(answer["ranked"]) + len(answer["omitted"]), len(deck) + 1)
        self.assertEqual({r["id"] for r in answer["ties"]}, {"Cannon", "Skeleton Army"})
        self.assertTrue(all(row["cost"] == 3 for row in answer["ties"]))
        self.assertTrue(all(len(row["damages"]) == 41
                            for row in answer["ranked"] + answer["omitted"]))

    def test_matches_independent_grid_enumeration(self):
        for attack, towers, pull, earliest, latest, radius in [
            ("Hog Rider", 1, False, 0, 30, 4),
            ("Goblin Barrel", 2, True, 6, 17, 0),
            ("Giant", 0, True, 0, 40, 3),
        ]:
            with self.subTest(attack=attack):
                base = duel.calculate(attack, None, towers=towers, pull=pull)["damage"]
                items = [((-int(base == 0), base, base, 0), None, None)]
                for c in CLASSIC:
                    results = [duel.calculate(attack, c, delay=t/10, towers=towers, pull=pull)
                               for t in range(41)]
                    for t in range(earliest, latest+1):
                        start, end = t-radius, t+radius
                        if start < 0 or end > 40:
                            continue
                        safe = [r["damage"] for r in results[start:end+1]
                                if r["effectiveDelay"] is not None
                                and r["status"] in ("clear", "leak") and r["time"] is not None]
                        if len(safe) != 2*radius+1:
                            continue
                        score = (-Fraction(safe.count(0), len(safe)), max(safe),
                                 Fraction(sum(safe), len(safe)), duel.BY_ID[c]["cost"])
                        items.append((score, c, t))
                match = solve(attack, CLASSIC, 5, towers, pull, earliest, latest, radius)
                top = min(s for s, _, _ in items)
                self.assertEqual(match["candidates"], len(items))
                self.assertEqual({r["id"] for r in match["ties"]},
                                 {c for s, c, _ in items if s == top})
                self.assertIn((top, match["best"]["id"], match["best"]["tick"]), items)

    def test_valid_attacks_and_input_ranges(self):
        self.assertIn("Hog Rider", attack_ids())
        for attack in ["Fireball", "Cannon", "Mirror", "Clone", "Ice Wizard", "?"]:
            self.assertNotIn(attack, attack_ids())
            with self.assertRaises(ValueError):
                solve(attack, CLASSIC)
        for bad in [{"budget": -1}, {"budget": 11}, {"radius": True}, {"radius": 6},
                    {"latest": 41}, {"earliest": 11, "latest": 10}, {"towers": True},
                    {"pull": 1}, {"earliest": .25}]:
            with self.assertRaises(ValueError):
                solve("Hog Rider", CLASSIC, **bad)


if __name__ == "__main__":
    unittest.main()
