"""Exact single-wave optimization on the 41-point timing grid.

All public times are integer tenths. Bounds restrict intended centers only.
A timing window must be fully supported, even if some of its points are outside
the requested range of *centers*. Pass is independent of deployment timing.
"""
from functools import lru_cache

from training import duel

_LAST = 40
_UNKNOWN = (None,) * (_LAST + 1)


def _conditions(towers, pull):
    if type(towers) is not int or towers not in (0, 1, 2) or type(pull) is not bool:
        raise ValueError("请选择 0、1 或 2 座支援塔，并指定建筑能否拉扯。")


@lru_cache(maxsize=768)
def _baseline(attack, towers, pull):
    r = duel.calculate(attack, None, towers=towers, pull=pull)
    if r["time"] is None or r["status"] not in ("clear", "leak"):
        return None
    return r["damage"]


def attack_ids(towers=1, pull=True):
    """Attack IDs for which the model supplies a complete, timed pass baseline."""
    _conditions(towers, pull)
    return [a for a in duel.BY_ID if _baseline(a, towers, pull) is not None]


@lru_cache(maxsize=8192)
def _scan(attack, card, towers, pull):
    # Cache only immutable, condition-dependent outcomes, not user input.
    if duel.definitely_partial(attack, card):
        return _UNKNOWN
    damages = []
    for tick in range(_LAST + 1):
        r = duel.calculate(attack, card, delay=tick / 10, towers=towers, pull=pull)
        active = r["time"] is not None and r["effectiveDelay"] is not None
        damages.append(r["damage"] if active and r["status"] in ("clear", "leak") else None)
    return tuple(damages)


def _runs(ticks):
    """Inclusive intervals for an increasing sequence of eligible center ticks."""
    runs = []
    for tick in ticks:
        if runs and tick == runs[-1][1] + 1:
            runs[-1][1] = tick
        else:
            runs.append([tick, tick])
    return runs


def _card_result(card, cost, delta, damages, earliest, latest, radius):
    scores = {}
    width = 2 * radius + 1
    for tick in range(max(radius, earliest), min(_LAST-radius, latest) + 1):
        band = damages[tick-radius:tick+radius+1]
        if None not in band:
            # Common window size means integer counts and sums suffice to rank.
            scores[tick] = (-band.count(0), max(band), sum(band))
    if not scores:
        return None
    optimum = min(scores.values())
    windows = _runs(t for t, score in scores.items() if score == optimum)
    clean = _runs(t for t, score in scores.items() if score[1] == 0)
    # Among equally broad intervals prefer the earlier, then the earlier midpoint.
    lo, hi = max(windows, key=lambda span: span[1] - span[0])
    tick = (lo + hi) // 2
    neg_zero, worst, total = optimum
    return dict(id=card, cost=cost, delta=delta, tick=tick,
                start=tick-radius, end=tick+radius, damage=damages[tick],
                n=width, zero=-neg_zero, zero_rate=-neg_zero / width,
                worst=worst, mean=total / width, damages=list(damages),
                windows=windows, clean_windows=clean, valid_count=len(scores))


def _rank(row):
    return (-row["zero_rate"], row["worst"], row["mean"], row["cost"])


def solve(attack: str, deck: list[str], budget: int = 5, towers: int = 1,
          pull: bool = True, earliest: int = 0, latest: int = 40,
          radius: int = 2) -> dict:
    """Return the optimal action, tied cards, full rankings and excluded rows.

    Each card contributes its best feasible center. Pass contributes one choice
    with no elixir credit. A skipped or incomplete card never contributes a
    zero-damage result. Per-card plots retain all supported raw observations.
    """
    _conditions(towers, pull)
    if type(budget) is not int or not 0 <= budget <= 10:
        raise ValueError("可用圣水须为 0 至 10 的整数。")
    if (type(earliest) is not int or type(latest) is not int or
            not 0 <= earliest <= latest <= _LAST):
        raise ValueError("目标档位须为 0 至 40 的整数，起点不能晚于终点。")
    if type(radius) is not int or not 0 <= radius <= 5:
        raise ValueError("时间浮动须为 0 至 5 档，每档 0.1 秒。")
    if not isinstance(attack, str) or attack not in duel.BY_ID:
        raise ValueError("进攻牌不在卡表中，请使用卡牌的英文 ID。")
    if not isinstance(deck, (list, tuple)) or not all(isinstance(c, str) for c in deck):
        raise ValueError("防守候选须为卡牌英文 ID 列表。")
    base = _baseline(attack, towers, pull)
    if base is None:
        raise ValueError("本次进攻缺少完整的单防时序或需要复核，请更换进攻牌或塔火条件。")
    attack_cost = duel.BY_ID[attack]["cost"]
    baseline = dict(id=None, cost=0, delta=None, tick=None, start=None, end=None,
                    n=1, zero=int(base == 0), zero_rate=float(base == 0),
                    worst=base, mean=float(base), damage=base, damages=[base] * (_LAST+1),
                    windows=[], clean_windows=[], valid_count=1)
    ranked, omitted = [baseline], []
    for card in dict.fromkeys(deck):
        cost = duel.BY_ID.get(card, {}).get("cost")
        damages = _UNKNOWN
        if card not in duel.BY_ID:
            reason = "卡表无此牌"
        elif card in duel.CONTEXT or cost is None:
            reason = "需指定前置牌或额外条件"
        else:
            damages = _scan(attack, card, towers, pull)
            if cost > budget:
                reason = f"需要 {cost} 费，超过当前预算"
            elif damages == _UNKNOWN:
                reason = "没有已生效且结算完整的档位"
            else:
                entry = _card_result(card, cost, attack_cost-cost, damages,
                                     earliest, latest, radius)
                if entry is not None:
                    ranked.append(entry)
                    continue
                reason = "目标范围内没有完整有效的浮动窗口"
        omitted.append(dict(id=card, cost=cost, reason=reason, damages=list(damages)))
    ranked.sort(key=_rank)  # keep the supplied deck order for equally good cards
    best = ranked[0]
    return dict(attack=attack, attack_cost=attack_cost, budget=budget, towers=towers,
                pull=pull, earliest=earliest, latest=latest, radius=radius,
                best=best, baseline=baseline, ranked=ranked, omitted=omitted,
                candidates=sum(r["valid_count"] for r in ranked),
                ties=[r for r in ranked if _rank(r) == _rank(best)])
