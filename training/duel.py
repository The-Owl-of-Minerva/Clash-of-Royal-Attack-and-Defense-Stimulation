"""Numerical training labels for one fixed exposure, aligned with coach/duel.js.

Uses the level-11 snapshot, automatic approach, 3.5-tile gap, compact groups,
no initial charge, and base forms only. Status/activation determine eligibility.
The contents of these labels never form part of the learned inputs.
"""
import json
import math
from pathlib import Path

CARDS = json.loads(Path(__file__).with_name("cards.json").read_text(encoding="utf-8"))
BY_ID = {c["id"]: c for c in CARDS}
SPEEDS = {"Slow": 0.9, "Medium": 1.2, "Fast": 1.8, "Very Fast": 2.4}
SIEGE = {"X-Bow", "Mortar", "Princess"}
ARRIVALS = {"Miner", "Goblin Barrel", "Graveyard", "Goblin Drill"}
GROUPS = {"Goblin Gang", "Rascals", "Goblinstein"}
CONTEXT = {"Mirror", "Clone"}
SPLIT = {"Golem": 2, "Elixir Golem": 2, "Lava Hound": 6, "Battle Ram": 2,
         "Goblin Cage": 1, "Skeleton Barrel": 7, "Suspicious Bush": 2, "Goblin Giant": 2,
         "Tombstone": 4, "Goblin Drill": 2, "Barbarian Hut": 1, "Goblin Hut": 1,
         "Night Witch": 1}
SPAWNS = {"Tombstone": 2, "Goblin Drill": 1, "Goblin Hut": 1, "Barbarian Hut": 3,
          "Night Witch": 2, "Witch": 4, "Furnace": 1}
CAVEATS = {
    "Phoenix", "Goblin Demolisher", "Goblin Machine", "Cannon Cart", "Mother Witch",
    "Goblin Curse", "Fisherman", "Tornado", "Royal Ghost", "Bandit", "Boss Bandit",
    "Mega Knight", "Bowler", "Giant Snowball", "Ice Wizard", "Electro Giant",
    "Skeleton Barrel", "Giant Skeleton", "Mortar", "Ram Rider", "Goblin Giant",
    "Suspicious Bush", "Elixir Golem", "Firecracker", "Royal Recruits", "Poison",
    "Earthquake", "Graveyard", "Goblin Drill", "Lumberjack", "Rage", "Sparky",
    "Monk", "Hunter", "Goblin Hut", "Little Prince",
}
TOWER_HP = 3052
EPS = 1e-5
HZ = 20
STEP = 1 / HZ


def initial(card):
    if not card or card["id"] == "Goblin Curse":
        return []
    return card["units"][:2 if card["id"] in GROUPS else 1]


def opening(card):
    units = initial(card)
    if not units or card.get("needs"):
        return None
    if card["id"] in ARRIVALS or card["id"] in SIEGE:
        return 0.0
    p = units[0]
    raw = 10 * max(0, 7.5 - (p.get("range") or 0.8)) / SPEEDS.get(p.get("speed"), 1.2)
    # Positive half-ties round upward as in JavaScript, not nearest-even.
    return math.floor(raw + 0.5) / 10


_LEAD = {c["id"]: c["units"][0] if c["units"] else {} for c in CARDS}
_UNCERTAIN = CAVEATS | {k for k, p in _LEAD.items() if p.get("spawn") or p.get("maxHit")}


def definitely_partial(attack, defense):
    """Fast exclusions for timed rows. Dynamic uncertainties still need calculate()."""
    if attack in _UNCERTAIN or defense in _UNCERTAIN or attack in CONTEXT or defense in CONTEXT:
        return True
    return defense is not None and (
        defense == "Vines" or (attack == "Goblin Barrel" and not BY_ID[defense].get("spell"))
        or (_LEAD[defense].get("target") == "building" and _LEAD[attack].get("target") != "building")
    )


def _allowed(p, q):
    target = p["target"]
    return (target == "both" or (target == "ground" and not q.get("air"))
            or (target == "building" and q.get("building"))
            or (target == "troop" and not q.get("building")))


class _Unit:
    __slots__ = ("card", "p", "index", "side", "walk", "hp", "shield", "born", "first",
                 "next", "stun", "lock", "chain", "parry", "spawn", "aux", "hidden")

    def __init__(self, card, index, side, walk, now, wait):
        self.card, self.index, self.side, self.walk = card, index, side, walk
        p = self.p = card["units"][index]
        self.hp, self.shield, self.born = p["hp"], p.get("shield", 0), now
        self.first = p.get("first", 4 if card["id"] == "Sparky" else 0.5)
        self.next = now + self.first + wait
        self.stun = self.chain = self.parry = 0
        self.lock = None
        self.spawn = now + 0.5 if p.get("spawn") else math.inf
        self.aux = now + 0.5
        self.hidden = card["id"] == "Suspicious Bush" and index == 0


class _Window:
    def __init__(self, a, d, pull):
        self.a, self.d, self.pull = a, d, pull
        self.approach = opening(a)
        self.speed = SPEEDS.get(_LEAD[a["id"]].get("speed"), 1.2)
        self.contact = min(3.5, self.approach * self.speed)
        self.sides = [[], []]
        self.pending = []
        self.timed = []
        self.fallen = False
        self.damage = self.now = self.wave = 0
        self.bound = None
        self.effective = None

    def deploy(self, side, card, index, count, walk):
        if index >= len(card["units"]):
            return
        p = card["units"][index]
        wait = 0
        if side:
            distance = max(0, self.contact - self.now * self.speed - p.get("range", 0.8))
            wait = distance / (self.speed + SPEEDS.get(p.get("speed"), 0))
        for _ in range(count):
            unit = _Unit(card, index, side, walk, self.now, wait)
            self.sides[side].append(unit)
            if p.get("life") or p.get("spawn"):
                self.timed.append(unit)

    def start(self, side, card):
        for i, p in enumerate(initial(card)):
            count = 3 if card["id"] == "Royal Recruits" else p.get("count", 1)
            if card["id"] == "Graveyard":
                self.pending.extend((self.now + j * 0.75, side, card) for j in range(count))
            else:
                self.deploy(side, card, i, count, 0 if side else self.approach)
        if not side and card["id"] == "Goblin Drill":
            self.damage = card["spell"]["crown"]

    def hurt(self, unit, amount, stun=0):
        if unit.hp <= 0:
            return
        if unit.shield > 0:
            unit.shield = max(0, unit.shield - amount)
        else:
            unit.hp -= amount
            if unit.hp <= 0:
                self.fallen = True
        if stun:
            end = self.now + stun
            unit.next += max(0, end - max(self.now, unit.stun))
            unit.stun = max(end, unit.stun)
            unit.chain = 0

    def casualties(self):
        # Resolve an entire damage batch in attacker/defender order before
        # processing the next, preserving the order of newly released units.
        while self.fallen:
            self.fallen = False
            fallen = [x for group in self.sides for x in group if x.hp <= 0]
            self.sides = [[x for x in group if x.hp > 0] for group in self.sides]
            for x in fallen:
                name, death = x.card["id"], x.p.get("death")
                if death:
                    if not x.side and x.walk <= 0.5 + EPS:
                        self.damage = min(TOWER_HP, self.damage + death)
                    for y in self.sides[1 - x.side]:
                        if y.p.get("air") and name in ("Bomb Tower", "Skeleton Barrel"):
                            continue
                        if (x.lock is y or (y.lock is x and y.p.get("range", 0) <= 1.6)
                                or not self.contact):
                            self.hurt(y, death)
                number = SPLIT.get(name, 0) if not x.index else (
                    2 if name == "Elixir Golem" and x.index == 1 else 0)
                if number:
                    self.deploy(x.side, x.card, x.index + 1, number, x.walk)

    def cast(self):
        spell = self.d["spell"]
        name = self.d["id"]
        start = self.effective + (0.8 if name == "Void" else 0)
        if start + self.wave * (0.15 if name == "Arrows" else 1) > self.now + EPS:
            return
        pool = [x for x in self.sides[0] if not spell.get("ground") or not x.p.get("air")]
        if spell.get("limit"):
            pool.sort(key=lambda x: -x.hp)
        victims = pool[:spell.get("limit")]
        if name == "Vines":
            if self.bound is None:
                self.bound = victims
            victims = self.bound
        for x in victims:
            hit = spell["hit"]
            if x.p.get("building") and spell.get("buildingHit"):
                hit = spell["buildingHit"]
            elif spell.get("middle") and len(pool) > 1:
                hit = spell["crowd" if len(pool) > 4 else "middle"]
            self.hurt(x, hit, spell.get("stun", 0))
        self.wave += 1
        self.casualties()

    def act(self, x):
        now = self.now
        if x.hp <= 0 or x.stun > now + EPS or x.born > now:
            return
        p, name, side = x.p, x.card["id"], x.side
        enemies = self.sides[1 - side]
        if name == "Ram Rider" and not x.index and x.aux <= now + EPS:
            victim = next((y for y in enemies if y.hp > 0 and not y.p.get("building")
                           and not y.hidden), None)
            if victim:
                rider = x.card["units"][1]
                self.hurt(victim, rider["hit"])
                x.aux = now + rider["rate"]
        if not p["hit"] and p["target"] != "building":
            return
        targets = [] if x.lock == "tower" else [
            y for y in enemies if y.hp > 0 and not y.hidden and _allowed(p, y.p)
            and (side or self.pull or not y.p.get("building"))]
        target = targets[0] if targets else None
        if not target and side:
            return
        if x.walk > EPS and (not target or (not x.lock and
                self.contact - now * self.speed - p.get("range", 0.8) > EPS)):
            x.walk = max(0, x.walk - STEP)
            return
        lock = target or "tower"
        if x.lock != lock:
            x.chain = 0
            if not side:
                # A single defense card can introduce only one building.
                if target and target.p.get("building") and self.pull and x.walk > EPS:
                    x.walk += 1.5 / self.speed
                x.next = max(x.next, now + x.first)
            x.lock = lock
        if x.next > now + EPS:
            return
        amount, shots = p["hit"], p.get("shots", 1)
        if p.get("maxHit"):
            if x.chain >= 10:
                amount = p["maxHit"]
            elif x.chain >= 5:
                amount = math.floor(p["maxHit"] / 4 + 0.5)
        if p.get("combo") and x.chain % 3 == 2:
            amount = p["combo"]
        if p.get("melee") and target and target.p.get("range", math.inf) <= 1.6:
            amount = p["melee"]
        if not target:
            self.damage = min(TOWER_HP, self.damage + p.get("crown", amount * shots))
        else:
            if name == "Electro Wizard" and shots > 1:
                victims = [targets[i % len(targets)] for i in range(shots)]
                shots = 1
            elif p.get("splash"):
                center = side and self.a["id"] == "Goblin Barrel" and name == "Fire Spirit"
                victims = targets[:2] if center else targets
            else:
                victims = targets[:p.get("chain", 1)]
            melee = p.get("range", math.inf) <= 1.6
            for y in victims:
                if y.card["id"] == "Ronin" and not p.get("air") and melee and y.parry <= now + EPS:
                    self.hurt(x, amount * 2)
                    y.parry = now + 3.5
                    continue
                for _ in range(shots):
                    self.hurt(y, amount, p.get("stun", 0))
                if y.p.get("reflect") and melee:
                    self.hurt(x, y.p["reflect"], y.p.get("reflectStun", 0))
        x.chain += 1
        if not p.get("rate"):
            x.hp = 0
            self.fallen = True
        rate = max(0.4, 1.2 - x.chain // 3 * 0.4) if name == "Little Prince" else p.get("rate", 1)
        x.next = max(now, x.stun) + (rate or 1)
        self.casualties()

    def schedule(self):
        if self.pending:
            later = []
            for due, side, card in self.pending:
                if due <= self.now + EPS:
                    self.deploy(side, card, 0, 1, 0)
                else:
                    later.append((due, side, card))
            self.pending = later
        for x in self.timed:
            if x.hp <= 0:
                continue
            if x.p.get("life") and self.now > x.born:
                x.hp -= x.p["hp"] * STEP / x.p["life"]
                if x.hp <= 0:
                    self.fallen = True
                    continue
            if x.spawn <= self.now + EPS and x.card["id"] in SPAWNS:
                self.deploy(x.side, x.card, 1, SPAWNS[x.card["id"]], x.walk)
                x.spawn = self.now + x.p["spawn"]
        self.casualties()

    def resolve(self, delay, towers):
        self.start(0, self.a)
        tower_next = 0.4
        scheduled = math.ceil(delay * HZ - 1e-9)
        if self.a["id"] in SIEGE:
            towers = 0
        spell = self.d and self.d.get("spell")
        for tick in range(30 * HZ + 1):
            self.now = tick / HZ
            if self.d and tick == scheduled:
                self.effective = self.now
                self.start(1, self.d)
                p = _LEAD[self.d["id"]]
                if p.get("entry"):
                    for y in self.sides[0]:
                        if _allowed(p, y.p):
                            self.hurt(y, p["entry"], p.get("stun", 0))
                    self.casualties()
            if self.timed or self.pending or self.fallen:
                self.schedule()
            if spell and self.effective is not None and self.wave < spell["waves"]:
                self.cast()
            if towers and tower_next <= self.now + EPS:
                target = next((x for x in self.sides[0] if not x.hidden), None)
                if target:
                    for _ in range(towers):
                        self.hurt(target, 109)
                    tower_next = self.now + 0.8
                    self.casualties()
            for side in (1, 0):
                # Casualties replace (rather than mutate) each active list.
                for x in self.sides[side]:
                    self.act(x)
            # Auxiliary damage can finish the last unit before a batch closes.
            # Match the browser's "alive" check without releasing a new group.
            empty = not self.sides[0] or (self.fallen and not any(x.hp > 0 for x in self.sides[0]))
            if self.damage >= TOWER_HP or (empty and not any(
                    not side for _, side, _ in self.pending)):
                break


def calculate(attack, defense, *, delay=0, towers=1, pull=True):
    """Return status, damage, elapsed time and activation time for one observation."""
    if (type(delay) not in (float, int) or not 0 <= delay <= 4
            or type(towers) is not int or towers not in (0, 1, 2) or type(pull) is not bool):
        raise ValueError("invalid delay, towers, or pull")
    if attack not in BY_ID or (defense is not None and defense not in BY_ID):
        raise ValueError("unknown card")
    a, d = BY_ID[attack], BY_ID[defense] if defense else None
    result = {"status": "context", "damage": None, "time": None, "effectiveDelay": None}
    if attack in CONTEXT or defense in CONTEXT:
        return result
    if a["kind"] == "building" and attack not in SIEGE and attack != "Goblin Drill":
        result["status"] = "passive"
        return result
    if a["kind"] == "spell" and attack not in {"Goblin Barrel", "Graveyard", "Barbarian Barrel", "Royal Delivery"}:
        result["status"] = "partial" if attack in {"Void", "Lightning", "Vines"} else "leak"
        result["damage"] = a["spell"]["crown"] * a["spell"]["waves"]
        return result

    window = _Window(a, d, pull)
    window.resolve(delay, towers)
    uncertain = definitely_partial(attack, defense)
    remains = any(x.hp > 0 for x in window.sides[0])
    if remains and window.damage < TOWER_HP:
        uncertain = True
    if (attack == "Balloon" and not window.damage and not remains
            and window.approach - 0.8 <= window.now < window.approach
            and (not d or d["kind"] != "building")):
        uncertain = True
    return {"status": "partial" if uncertain else "leak" if window.damage else "clear",
            "damage": window.damage, "time": window.now, "effectiveDelay": window.effective}
