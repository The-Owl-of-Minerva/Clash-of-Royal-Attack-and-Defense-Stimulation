"""Exact short-horizon planning for a fixed, known schedule of four study cases.

The full-information optimum is a hindsight reference. Greedy and Double DQN
choose from the current hand without consulting the later attack labels.
"""
import math

import numpy as np

from training import duel, features
from training.sequence import pick, q_values
from training.waves import Bank, HORIZON, HP, check_deck, utility


class _Schedule(Bank):
    """Four preselected rows reuse Bank actions, features and transitions.

    A training bank must contain distinct, grouped cases and four eligible
    defenses per case. A fixed exercise may repeat a case or have fewer options.
    """
    def __post_init__(self):
        self.costs = np.array([0, *(duel.BY_ID[c]['cost'] for c in self.deck)], np.int32)


def _usable(outcome):
    return outcome['time'] is not None and outcome['status'] in ('clear', 'leak')


def _schedule(deck, waves):
    damages, inputs, warnings = [], [], []
    for i, wave in enumerate(waves, 1):
        if not isinstance(wave, dict):
            raise ValueError(f'第 {i} 波缺少进攻牌或时机。')
        attack, tick, income = (wave.get(k) for k in ('attack', 'tick', 'income'))
        if not isinstance(attack, str) or attack not in duel.BY_ID:
            raise ValueError(f'第 {i} 波的进攻牌不在卡表中。')
        if type(tick) is not int or not 0 <= tick <= 40:
            raise ValueError(f'第 {i} 波的延迟档位必须是 0 到 40 的整数。')
        if type(income) is not int or not (1 <= income <= 4 if i < HORIZON else income == 0):
            raise ValueError('前三波回费必须是 1 到 4 的整数，第四波回费应为 0。')
        base = duel.calculate(attack, None)
        if not _usable(base):
            raise ValueError(f'第 {i} 波的进攻缺少完整时序或需复核，请更换进攻牌。')
        row = [base['damage']]
        for card in deck:
            r = duel.calculate(attack, card, delay=tick / 10)
            ok = _usable(r) and r['effectiveDelay'] is not None
            row.append(r['damage'] if ok else -1)
        if sum(x >= 0 for x in row[1:]) < 4 or tick > math.floor(base['time'] * 10 + 1e-8):
            warnings.append(f'第 {i} 波可用守牌少于四张或延迟超出训练范围')
        damages.append(row)
        inputs.append([features.encode(attack, card, delay=tick / 10) for card in [None, *deck]])
    bank = _Schedule(deck, np.array([w['attack'] for w in waves]),
                     np.array([w['tick'] for w in waves]), np.asarray(damages, np.int32),
                     np.asarray(inputs, np.float32))
    return bank, warnings


def _ranking(plan, objective):
    # All lost towers reach the same damage cap. In damage mode, survive
    # longer before using spend as the next tie-break.
    if objective == 'damage':
        return plan['damage'], -len(plan['steps']), plan['cost'], -plan['return']
    return -plan['return'], plan['damage'], plan['cost']


def solve(deck, waves, elixir=6, objective='damage', model=None, gamma=0.95):
    """Enumerate every legal terminal trajectory (at most 5**4).

    deck is the initial hand followed by the queue, in English card IDs.
    waves contains four {attack, tick, income} dicts, tick in 0.1 s units.
    model is an optional, already validated Double DQN JSON export. The final
    ranking uses the same gamma for all policies. A missing or inapplicable model
    leaves a reason string but never restricts the exact or greedy searches.
    """
    if not isinstance(deck, (list, tuple)):
        raise ValueError('请选择八张守牌。')
    deck = check_deck(list(deck))
    if not isinstance(waves, (list, tuple)) or len(waves) != HORIZON:
        raise ValueError('请设置四波进攻。')
    if type(elixir) is not int or not 0 <= elixir <= 10:
        raise ValueError('初始圣水必须是 0 到 10 的整数。')
    if objective not in ('damage', 'return'):
        raise ValueError('未知的最优解目标。')
    if type(gamma) not in (int, float) or not 0 <= gamma <= 1:
        raise ValueError('折扣系数必须介于 0 和 1 之间。')

    # Feature flags are indexed in training deck order. Preserve the user's
    # actual opening order in the state, even for a permuted deck.
    same_deck = model is not None and set(deck) == set(model['deck'])
    roster = model['deck'] if same_deck else deck
    bank, warnings = _schedule(roster, waves)
    if elixir < 4:
        warnings.append('初始圣水少于模型训练时的 4 费下限')
    if model is None:
        warnings.append('未加载连续防守模型')
    elif not same_deck:
        warnings.append('所选卡组与模型卡组不同')
    else:
        available = set().union(*model['attacks'].values())
        if any(w['attack'] not in available for w in waves):
            warnings.append('部分进攻牌不在模型的训练、验证或留出范围内')

    state = np.array([[0, HP, elixir, 0, waves[0]['income'], *(roster.index(c) for c in deck)]],
                     dtype=np.int32)
    # Each policy tag follows just one node at each depth. The legal mask, HP
    # cap, card replacement and reward come directly from the training code.
    tags = {'greedy': 0, 'pass': 0}
    if not warnings:
        tags['dqn'] = 0
    baselines = {'dqn': None}
    paths = [[]]
    plans = []
    for t, wave in enumerate(waves):
        _, costs, damage, legal = bank.table(state)
        parent, actions = np.nonzero(legal)
        children = {}
        for tag, p in tags.items():
            if tag == 'dqn':
                x, mask = bank.observe(state[p:p+1])
                action = pick(q_values(model['layers'], x), mask)[0]
            elif tag == 'greedy':
                values = utility(np.maximum(0, damage[p]), costs[p], state[p, 1])
                action = np.where(legal[p], values, -np.inf).argmax()
            else:
                action = 0
            edge = int(np.flatnonzero((parent == p) & (actions == action))[0])
            children.setdefault(edge, []).append(tag)

        following = min(t + 1, HORIZON - 1)
        after, reward, done, spent, lost = bank.advance(
            state[parent], actions, np.full(len(parent), following),
            np.full(len(parent), waves[following]['income']))
        tags, remaining = {}, []
        for j, (p, action) in enumerate(zip(parent, actions)):
            before, nxt = state[p], after[j]
            hand = [roster[k] for k in before[5:9]]
            step = dict(wave=t+1, attack=wave['attack'], tick=wave['tick'], income=wave['income'],
                        hand=hand, next=roster[before[9]], defense=hand[action-1] if action else None,
                        cost=int(spent[j]), damage=int(lost[j]), reward=float(reward[j]),
                        hpBefore=int(before[1]), hpAfter=int(nxt[1]),
                        elixirBefore=int(before[2]), elixirAfter=int(nxt[2]))
            branch = [*paths[p], step]
            if done[j]:
                plan = {'steps': branch, 'hp': step['hpAfter'], 'elixir': step['elixirAfter'],
                        'damage': HP - step['hpAfter'], 'cost': sum(s['cost'] for s in branch),
                        'return': sum(s['reward'] * gamma ** k for k, s in enumerate(branch)),
                        'survived': step['hpAfter'] > 0}
                plans.append(plan)
                for key in children.get(j, []):
                    baselines[key] = plan
            else:
                for key in children.get(j, []):
                    tags[key] = len(remaining)
                remaining.append(branch)
        if not remaining:
            break
        paths = remaining
        state = after[~done]

    plans.sort(key=lambda p: _ranking(p, objective))
    alternatives = {}
    for plan in plans:
        alternatives.setdefault(plan['steps'][0]['defense'], plan)
    return dict(optimal=plans[0], count=len(plans), plans=plans, reason='。'.join(warnings),
                alternatives=list(alternatives.values()), **baselines)


def compare(deck, waves, elixir, objective, models, gamma):
    """Compare on identical schedules and one scoring discount.

    A policy may index the same deck in a different order. Evaluate it in its
    own feature order, then locate its exact trajectory in the shared ranking.
    The exported metadata does not contain weights.
    """
    report = None
    networks = []
    for label, model in models.items():
        run = solve(deck, waves, elixir, objective, model, gamma)
        if report is None:
            report = run
        plan = run['dqn']
        networks.append(dict(label=label, rank=report['plans'].index(plan)+1 if plan else None,
                             reason=run['reason'], seed=model['config']['seed'],
                             trainedGamma=model['config']['gamma'], bestEpoch=model['bestEpoch'],
                             epochs=model['epochs'], bankDigest=model['bankDigest']))
    if report is None:
        raise ValueError('请提供至少一个对照模型。')
    report['networks'] = networks
    return report
