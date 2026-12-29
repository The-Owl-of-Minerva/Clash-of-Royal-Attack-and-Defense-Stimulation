"""Static action features shared with the offline coach (coach/features.js).

Only initial card properties and declared conditions are available here.
No outcome, remaining HP, simulated event, or per-dataset statistic is used.
"""
from math import isfinite
from types import SimpleNamespace

from .duel import CARDS, initial, opening

version = 'duel-v1'
_speeds = {'Slow': 0.9, 'Medium': 1.2, 'Fast': 1.8, 'Very Fast': 2.4}
_side = ('cost total_hp lead_hp lead_shield count air building buildings_only '
         'speed range first period volley dps area').split()
names = [f'{prefix}_{key}' for prefix in ('attack', 'defense') for key in _side] + [
    'no_play', 'cost_gap', 'delay', 'towers', 'pull', 'approach', 'lock_margin', 'hit_margin',
    'tower_coverage', 'tower_pressure', 'attack_death', 'attack_followup', 'attack_crown_hit',
    'defense_followup', 'spell', 'spell_wave', 'spell_waves', 'entry', 'stun',
    'can_strike', 'can_block', 'can_burst', 'windup_margin', 'guard_time', 'retaliation',
    'volley_ratio', 'dps_ratio', 'burst_ratio', 'support_ratio', 'combined_pressure',
]


def _squash(x, scale):
    return x / (x + scale)


def _signed(x):
    return x / (abs(x) + 1)


def _can_hit(p, q):
    target = p.get('target')
    return (target == 'both' or (target == 'ground' and not q.get('air'))
            or (target == 'building' and bool(q.get('building')))
            or (target == 'troop' and not q.get('building')))


def _volley(p):
    return p['hit'] * (p.get('shots') or 1)


def _describe(card):
    # Mixed groups contribute their actual subgroup sizes and stats.
    key = card['id']
    units = [(u, 3 if key == 'Royal Recruits' else u.get('count') or 1)
             for u in initial(card)]
    p = units[0][0] if units else {}
    hp = count = shots = dps = 0
    for u, n in units:
        hp += (u['hp'] + u.get('shield', 0)) * n
        count += n
        shots += _volley(u) * n
        if u.get('rate'):
            dps += (_volley(u) / u['rate']) * n
    speed = _speeds.get(p.get('speed'), 0)
    first = p.get('first', 4 if key == 'Sparky' else 0.5 if p.get('hp') else 0)
    cost = card.get('cost') or 0
    side = [
        cost / 10, _squash(hp, 1200), _squash(p.get('hp', 0), 800),
        _squash(p.get('shield', 0), 220), _squash(count, 2), int(bool(p.get('air'))),
        int(bool(p.get('building'))), int(p.get('target') == 'building'),
        speed / 2.4, p.get('range', 0) / 12, first / 4, p.get('rate', 0) / 5,
        _squash(shots, 300), _squash(dps, 270), int(bool(p.get('splash') or p.get('chain'))),
    ]
    return SimpleNamespace(
        side=side, units=units, p=p, hp=hp, count=count, speed=speed, first=first, cost=cost,
        spell=card.get('spell') or {}, approach=opening(card) or 0,
        followup=int(len(card['units']) > len(units) or bool(p.get('spawn'))),
        outside=key in ('Princess', 'X-Bow', 'Mortar'),
    )


_roster = {c['id']: _describe(c) for c in CARDS}
_skip = _describe({'id': None, 'units': []})


def _capacity(side, enemy):
    """Opening strike and continuous DPS, capped by the lead target's health."""
    first = dps = 0
    if enemy.count:
        for u, n in side.units:
            if not _can_hit(u, enemy.p):
                continue
            per_hit = min(_volley(u), enemy.p['hp'] + enemy.p.get('shield', 0))
            coverage = enemy.count if u.get('splash') else min(u.get('chain') or 1, enemy.count)
            total = per_hit * n * coverage
            first += total
            if u.get('rate'):
                dps += total / u['rate']
    return first, dps


def _burst(d, a):
    s = d.spell
    if not s or not a.count or (s.get('ground') and a.p.get('air')):
        return 0
    if a.p.get('building') and s.get('buildingHit'):
        return s['buildingHit']
    if s.get('middle') and a.count > 1:
        return s['crowd'] if a.count > 4 else s['middle']
    return s['hit']


def encode(attack: str, defense: str | None, *, delay=0, towers=1, pull=True) -> list[float]:
    """Encode a single attack and response. A None defense is the pass action."""
    if (type(delay) not in (int, float) or not isfinite(delay) or not 0 <= delay <= 4
            or type(towers) is not int or towers not in (0, 1, 2) or not isinstance(pull, bool)):
        raise ValueError('无效的单防条件')
    try:
        a = _roster[attack]
        d = _skip if defense is None else _roster[defense]
    except KeyError as exc:
        raise ValueError(f'未知卡牌 {exc}') from exc
    wait = 0 if defense is None else delay
    lure = bool(d.p.get('building')) and pull
    hit_time = a.approach + a.first
    aim_time = hit_time - wait
    support = 0 if a.outside else towers
    tower_dps = support * 109 / 0.8
    hp, speed = max(1, a.hp), a.speed or 1.2
    offense, offense_dps = _capacity(a, d)
    strike, strike_dps = _capacity(d, a)
    can_block = (d.count and _can_hit(a.p, d.p) and (not d.p.get('building') or lure)
                 and wait <= a.approach)
    guard = 0
    if can_block:
        guard = min(12, d.hp / max(1, offense_dps or offense) + (1.5 / speed if lure else 0))
    wave = _burst(d, a)
    spell = wave * d.spell['waves'] * min(a.count, d.spell.get('limit') or a.count) if wave else 0
    entry = d.p.get('entry', 0) * a.count if a.count and _can_hit(d.p, a.p) else 0
    stun = d.spell.get('stun', 0) if wave else d.p.get('stun', 0) if strike else 0
    distance = min(3.5, a.approach * speed)
    windup = d.first + max(0, distance - wait * speed - d.p.get('range', 0.8)) / (speed + d.speed)
    margin = aim_time - windup
    runway = margin + guard + stun
    fire = 0 if runway < 0 else strike + runway * strike_dps
    window = hit_time + guard + stun
    total = fire + spell + entry + tower_dps * window
    return [
        *a.side, *d.side,
        int(defense is None), (a.cost - d.cost) / 10, wait / 4, towers / 2, int(lure),
        a.approach / 8, _signed(a.approach - wait), _signed(aim_time),
        support / 2, _squash(tower_dps * max(0, hit_time), hp),
        _squash(a.p.get('death', 0), 200), a.followup,
        _squash(a.p.get('crown', a.p.get('hit', 0)), 250),
        d.followup, int(bool(d.spell)), _squash(wave, 250), _squash(d.spell.get('waves', 0), 2),
        _squash(entry, 250), _squash(stun, 1), int(strike > 0), int(can_block), int(spell + entry > 0),
        _signed(margin) if d.count else 0, _squash(guard, 3), _squash(offense_dps, max(1, d.hp)),
        _squash(strike, hp), _squash(strike_dps, hp), _squash(spell + entry, hp),
        _squash(tower_dps * max(0, window), hp), _squash(total, hp),
    ]
