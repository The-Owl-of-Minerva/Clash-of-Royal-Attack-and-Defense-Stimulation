"""Compare the vectorized fixed-schedule solver with an independent scalar search."""
import json
from math import sqrt
from pathlib import Path
import unittest

from dashboard.planner import solve
from training import duel
from training.waves import CLASSIC

WAVES = [dict(attack='Archers', tick=5, income=2),
         dict(attack='Hog Rider', tick=8, income=2),
         dict(attack='Skeleton Army', tick=5, income=3),
         dict(attack='Balloon', tick=0, income=0)]
TRADE = [dict(attack='Skeleton Army', tick=16, income=1),
         dict(attack='Balloon', tick=4, income=1),
         dict(attack='Wall Breakers', tick=3, income=4),
         dict(attack='Skeleton Army', tick=4, income=0)]


def reference(deck, waves, initial, gamma):
    # The only shared dependency is the public single-card estimates. Enumerate
    # the hand, resources and payouts without Bank or the planner's helpers.
    values = []
    for w in waves:
        row = {}
        for card in [None, *deck]:
            r = duel.calculate(w['attack'], card, delay=w['tick']/10)
            if r['status'] in ('leak', 'clear') and r['time'] is not None and (
                    card is None or r['effectiveDelay'] is not None):
                row[card] = r['damage']
        values.append(row)
    result = {}

    def branch(played, hand, queue, hp, elixir, spent, score):
        t = len(played)
        if not hp or t == 4:
            result[played] = hp, elixir, spent, score
            return
        for card in [None, *hand]:
            cost = duel.BY_ID[card]['cost'] if card else 0
            if card not in values[t] or cost > elixir:
                continue
            damage = min(hp, values[t][card])
            remain = hp - damage
            available = min(10, elixir-cost+(waves[t]['income'] if remain else 0))
            reward = (1 if damage == 0 else -sqrt(damage/3052)) - .03*cost - int(not remain)
            next_hand = hand.copy()
            if card:
                next_hand[hand.index(card)] = queue[0]
            branch(played+(card,), next_hand, queue[1:]+[card] if card else queue,
                   remain, available, spent+cost, score + gamma**t*reward)
    branch((), deck[:4], deck[4:], 3052, initial, 0, 0.)
    return result


def actions(plan):
    return tuple(step['defense'] for step in plan['steps'])


def model():
    # Parse the bundled JSON only. Never evaluate JS.
    js = Path(__file__).resolve().parents[1]/'coach/sequence-example.js'
    body = js.read_text(encoding='utf-8').split('const model=', 1)[1]
    return json.JSONDecoder().raw_decode(body)[0]


class Planner(unittest.TestCase):
    def test_all_terminal_paths_against_scalar_reference(self):
        for deck, waves, initial, gamma in [
            (CLASSIC, WAVES, 6, .95),
            (CLASSIC, TRADE, 6, .95),
            (CLASSIC[::-1], WAVES, 10, .7),
            (CLASSIC, WAVES, 0, .0),
            (['Knight', 'Tesla', 'Arrows', 'Bats', *CLASSIC[4:]], WAVES, 9, 1.0),
        ]:
            expected = reference(deck, waves, initial, gamma)
            result = solve(deck, waves, initial, gamma=gamma)
            self.assertEqual(result['count'], len(expected))
            self.assertEqual({actions(p) for p in result['plans']}, set(expected))
            for plan in result['plans']:
                hp, elixir, cost, score = expected[actions(plan)]
                self.assertEqual((plan['hp'], plan['elixir'], plan['cost']), (hp, elixir, cost))
                self.assertAlmostEqual(plan['return'], score)
                self.assertEqual(plan['survived'], hp > 0)
            for objective in ('damage', 'return'):
                def key(trace):
                    hp, _, cost, score = expected[trace]
                    if objective == 'damage':
                        return -hp, -len(trace), cost, -score
                    return -score, -hp, cost
                answer = solve(deck, waves, initial, objective=objective, gamma=gamma)
                self.assertEqual(key(actions(answer['optimal'])), min(map(key, expected)))
                first = {trace[0] for trace in expected}
                self.assertEqual(len(answer['alternatives']), len(first))
                for plan in answer['alternatives']:
                    path = actions(plan)
                    self.assertEqual(key(path), min(key(p) for p in expected if p[0] == path[0]))

    def test_early_commitment_and_reference_strategies(self):
        result = solve(CLASSIC, WAVES, model=model())
        self.assertEqual(result['count'], 163)
        self.assertEqual(result['reason'], '')
        optimal = result['optimal']
        self.assertEqual(actions(optimal), ('Fireball', 'Cannon', 'The Log', 'Musketeer'))
        self.assertEqual((optimal['damage'], optimal['cost']), (0, 13))
        self.assertEqual(result['dqn'], optimal)
        self.assertEqual(result['greedy']['damage'], 1514)
        self.assertEqual(actions(result['pass']), (None, None, None))
        self.assertEqual(result['pass']['damage'], 3052)
        self.assertEqual(result['pass']['steps'][-1]['damage'], 926)
        self.assertEqual([s['elixirAfter'] for s in optimal['steps']], [4, 3, 4, 0])
        self.assertEqual([s['hand'][3] for s in optimal['steps']],
                         ['Fireball', 'The Log', 'The Log', 'Ice Spirit'])

    def test_highest_return_can_differ_from_lowest_damage(self):
        low = solve(CLASSIC, TRADE)['optimal']
        high = solve(CLASSIC, TRADE, objective='return')['optimal']
        self.assertLess(low['damage'], high['damage'])
        self.assertLess(low['return'], high['return'])

    def test_eligibility_and_model_deck_permutations(self):
        m = model()
        permuted = CLASSIC[2:4]+CLASSIC[:2]+CLASSIC[4:]
        answer = solve(permuted, WAVES, model=m)
        self.assertEqual(answer['dqn']['steps'][0]['hand'], permuted[:4])
        self.assertEqual(actions(answer['dqn']), actions(solve(CLASSIC, WAVES, model=m)['dqn']))
        for deck, waves, initial in [
            (['Knight', *CLASSIC[1:]], WAVES, 6),
            (CLASSIC, [dict(WAVES[0], attack='Goblin Barrel'), *WAVES[1:]], 6),
            (CLASSIC, [dict(WAVES[0], attack='Bomber', tick=40), *WAVES[1:]], 6),
            (CLASSIC, WAVES, 3),
        ]:
            answer = solve(deck, waves, elixir=initial, model=m)
            self.assertIsNone(answer['dqn'])
            self.assertTrue(answer['reason'])
            self.assertGreater(answer['count'], 0)
        repeated = [dict(w, attack='Hog Rider', tick=10) for w in WAVES]
        self.assertIsNotNone(solve(CLASSIC, repeated, model=m)['dqn'])

    def test_unsupported_or_malformed_schedule(self):
        for change in [dict(attack='Arrows'), dict(attack='Tornado'), dict(attack='Goblin Drill'),
                       dict(attack='Mirror'), dict(attack='X'), dict(tick=41), dict(tick=-1),
                       dict(tick=1.0), dict(tick=False), dict(income=0), dict(income=5)]:
            with self.assertRaises(ValueError):
                solve(CLASSIC, [dict(WAVES[0], **change), *WAVES[1:]])
        for kwargs in [dict(gamma=float('nan')), dict(elixir=11), dict(elixir=-1),
                       dict(objective='wrong'), dict(gamma=1.5)]:
            with self.assertRaises(ValueError):
                solve(CLASSIC, WAVES, **kwargs)
        with self.assertRaises(ValueError):
            solve(CLASSIC, WAVES[:3])
        with self.assertRaises(ValueError):
            solve(CLASSIC, [*WAVES[:3], dict(WAVES[-1], income=1)])


if __name__ == '__main__':
    unittest.main()
