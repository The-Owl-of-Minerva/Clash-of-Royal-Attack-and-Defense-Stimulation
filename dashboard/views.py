"""Small, deterministic dashboard views. All card labels come from the local catalog."""
import csv
from base64 import b64encode
from io import StringIO

from training.duel import BY_ID


def name(key):
    return '不出牌' if key is None else BY_ID[key]['name']


def second(tick):
    return '—' if tick is None else f'{tick/10:.1f} s'


def intervals(runs):
    return '、'.join(f'{a/10:.1f}–{b/10:.1f} 秒' if a != b else f'{a/10:.1f} 秒'
                    for a, b in runs) or '无'


def csv_file(headings, rows):
    file = StringIO()
    writer = csv.writer(file)
    writer.writerow(headings)
    writer.writerows(rows)
    return file.getvalue().encode('utf-8-sig')


def _image(content, viewport, cls, label):
    # st.html sanitizes inline SVG. Use a self-contained image with a text equivalent.
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{viewport}" '
           f'font-family="sans-serif" text-anchor="middle">{content}</svg>')
    data = b64encode(svg.encode()).decode('ascii')
    return f'<img class="{cls}" alt="{label}" src="data:image/svg+xml;base64,{data}">'


def brand():
    shield = """
    <rect x="0" y="0" width="40" height="40" rx="12" fill="#0d5146"/>
    <path d="M9 10L20 7L31 10V20Q31 27 20 33Q9 27 9 20Z" stroke="#b3ecc8" stroke-width="1.7" fill="none"/>
    <path d="M14 21L18 24L26 15" fill="none" stroke="white" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>"""
    return ('<div class="dl-brand">' + _image(shield, '0 0 40 40', 'dl-icon', '') +
            '<div><strong>Defense Lab</strong><small>防守决策分析　/　0.9</small></div></div>')


def top(title, subtitle, count):
    return f"""<div class="dl-pagehead"><div><div class="dl-kicker">DEFENSE LAB　 /　策略分析</div>
    <h1>{title}</h1><p>{subtitle}</p></div><span class="dl-flag">{count}</span></div>"""


def hero(kicker, title, note, stats):
    values = ''.join(f'<div><small>{k}</small><b>{value}</b><span>{caption}</span></div>'
                     for k, value, caption in stats)
    return f"""<section class="dl-hero"><div class="dl-reco"><span>{kicker}</span><h2>{title}</h2>
    <div>{note}</div></div><div class="dl-figures">{values}</div></section>"""


def route_header(result, mode):
    opt = result['optimal']
    expenditure = sum(BY_ID[s['attack']]['cost'] for s in opt['steps'])
    delta = expenditure - opt['cost']
    if not opt['survived']:
        title = f"第 {len(opt['steps'])} 波失守"
    elif opt['damage']:
        title = f"守完四波，塔伤 {opt['damage']:,}"
    else:
        trade = f'赚 {delta} 费' if delta > 0 else '平费' if not delta else f'多花 {-delta} 费'
        title = '四波无伤，' + trade
    line = ' → '.join(name(s['defense']) for s in opt['steps'])
    return hero('全局最优　 /　' + ('优先保塔' if mode == 'damage' else '最高折扣回报'), title, line, [
        ('总塔伤', f"{opt['damage']:,}", '满血 3,052'), ('防守花费', str(opt['cost']), f"对方花费 {expenditure}"),
        ('剩余圣水', str(opt['elixir']), f"回报 {opt['return']:+.3f}")])


def cards(plan):
    panels = []
    for step in plan['steps']:
        gain = step['elixirAfter'] - step['elixirBefore'] + step['cost']
        loss = step['damage']
        move = step['defense']
        panels.append(f"""<article class="dl-step">
          <div class="dl-step-head"><span>第 {step['wave']} 波</span><span>{second(step['tick'])}</span></div>
          <div class="dl-att"><span>攻</span>{name(step['attack'])}</div>
          <div class="dl-def"><span>守</span><strong>{name(move)}</strong><em>{step['cost']} 费</em></div>
          <div class="dl-hp {'dl-loss' if loss else ''}">{'塔伤 '+str(loss) if loss else '零塔伤'}</div>
          <div class="dl-balance">圣水 <b>{step['elixirBefore']} → {step['elixirAfter']}</b><span>回 {gain} 费</span></div>
        </article>""")
    return '<div class="dl-cards">' + ''.join(panels) + '</div>'


def energy(plan):
    """Each wave has two separate observations. Straight segments carry no time meaning."""
    points = [plan['steps'][0]['elixirBefore']]
    for s in plan['steps']:
        points.extend([s['elixirBefore'] - s['cost'], s['elixirAfter']])
    x = lambda i: 38+85*i
    y = lambda amount: 137-11*amount
    path = ' '.join(f'{x(i)},{y(v)}' for i,v in enumerate(points))
    grid = ''.join(f'<path d="M38 {y(a)}H718" stroke="#dfe7e2" stroke-dasharray="3 4"/>'
                   f'<text x="18" y="{y(a)+4}" fill="#7a8b87" font-size="11">{a}</text>' for a in [0,5,10])
    dots = []
    for i, v in enumerate(points):
        col = '#ae6035' if i%2 else '#14765d'
        title = '开局' if not i else f"第 {(i+1)//2} 波"+('出牌后' if i%2 else '结算后')
        dots.append(f'<g><title>{title} · {v} 费</title><circle cx="{x(i)}" cy="{y(v)}" r="5" fill="{col}" stroke="#fff" stroke-width="2"/>'
                    f'<text x="{x(i)}" y="{y(v)-10}" font-weight="700" fill="{col}" font-size="13">{v}</text></g>')
    guides = ''.join(f'<text x="{x(i)+42}" y="163" font-size="12" fill="#506a61">第 {(i+1)//2} 波</text>'
                     for i in range(1, len(points), 2))
    chart = f"""{grid}<polygon points="{x(0)},137 {path} {x(len(points)-1)},137" fill="#e9f5ef" opacity=".72"/>
       <polyline points="{path}" fill="none" stroke="#22836c" stroke-linejoin="round" stroke-width="2.5"/>
       {''.join(dots)}{guides}"""
    alt = '开局及逐波出牌和结算后费用 ' + ', '.join(map(str,points))
    return f"""<div class="dl-box"><div class="dl-legend"><h3>圣水变化</h3>
       <span><i class="dl-dot ochre"></i>出牌后　<i class="dl-dot"></i>回费后</span></div>
       <div class="dl-scroll">{_image(chart, '0 0 756 174', 'dl-energy', alt)}</div></div>"""


def insight(result, plan, is_optimal):
    opt = result['optimal']
    if not is_optimal:
        diff = plan['damage']-opt['damage']
        spend = plan['cost']-opt['cost']
        return (f"这条路线共掉 {plan['damage']:,} 点塔血，花 {plan['cost']} 费。"
                f"相对全局最优，塔伤变化 {diff:+,}，出费变化 {spend:+}，折扣回报变化 {plan['return']-opt['return']:+.3f}。")
    first = opt['steps'][0]
    alternatives = [p for p in result['alternatives'] if
                    p['steps'][0]['cost'] < first['cost'] and p['steps'][0]['damage'] == first['damage']
                    and p['damage'] > opt['damage']]
    if alternatives:
        other = alternatives[0]
        alt = other['steps'][0]
        outcome = f"同样掉 {first['damage']} 点塔血" if first['damage'] else "同样无伤"
        action = '不出牌' if alt['defense'] is None else '改用'+name(alt['defense'])
        return (f"首波{action}能省 {first['cost']-alt['cost']} 费，{outcome}。"
                f"即使重新规划后续出牌，这条路线仍会多掉 {other['damage']-opt['damage']:,} 点塔血。")
    greedy = result['greedy']
    if greedy['damage'] > opt['damage']:
        return f"只按每波的即时回报选牌，共掉 {greedy['damage']:,} 点塔血。提前规划四波能少掉 {greedy['damage']-opt['damage']:,} 点。"
    if not opt['survived']:
        return '这条路线未能保住塔。可以调整开局圣水或起手四张，再比较可行路线。'
    if opt['cost'] < greedy['cost']:
        return f"对比逐波贪心，规划这组出牌一共节省 {greedy['cost']-opt['cost']} 费。"
    return '换一张首波守牌，查看在这个限制下重新规划后三波的结果。每次只改变一个条件，更容易看清差异。'


def table(columns, rows):
    head = ''.join(f'<th>{s}</th>' for s in columns)
    body = ''.join('<tr>'+''.join(f'<td>{cell}</td>' for cell in row)+'</tr>' for row in rows)
    return f'<div class="dl-scroll"><table class="dl-table"><thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>'


def networks(result):
    return {net['label']: result['plans'][net['rank']-1] for net in result['networks']
            if net['rank'] is not None}


def comparison(result):
    rows = []
    methods = {'全局规划': result['optimal'], **networks(result),
               '逐波贪心': result['greedy'], '不出牌': result['pass']}
    for title, p in methods.items():
        moves = ' → '.join(name(s['defense']) for s in p['steps'])
        status = '守住' if p['survived'] else f"第 {len(p['steps'])} 波失守"
        rows.append([title,moves,f"{p['damage']:,}",p['cost'],f"{p['return']:+.3f}",status])
    return table(['策略','防守顺序','塔伤','花费','折扣回报','结果'],rows)


def plan_export(result):
    return csv_file(['rank','defense_1','defense_2','defense_3','defense_4','damage','cost',
                     'hp_left','elixir_left','survived','discounted_return'],
                    ([i, *[s['defense'] or 'PASS' for s in p['steps']], *['']*(4-len(p['steps'])),
                      p['damage'], p['cost'], p['hp'], p['elixir'], p['survived'], p['return']]
                     for i,p in enumerate(result['plans'],1)))


def single_header(result):
    row = result['best']
    if row['id'] is None:
        title = '不出牌' if row['damage'] else '只靠塔火即可无伤'
        note = '当前条件下，没有可用守牌优于不出牌。'
    else:
        title = f"{name(row['id'])}　{second(row['tick'])}"
        note = '同等最优目标时机　'+intervals(row['windows'])
    return hero(f"{name(result['attack'])}　 /　建议防守",title,note,[
        ('无伤档数', f"{row['zero']} / {row['n']}", '等权样本'),
        ('最坏塔伤', f"{row['worst']:,}", f"均值 {row['mean']:.1f}"),
        ('防守花费', str(row['cost']), '不计赚费' if row['delta'] is None else f"费差 {row['delta']:+}")])


def timing(result, row):
    values = row['damages']
    peak = max(1, *[v for v in values if v is not None])
    columns = []
    for i,v in enumerate(values):
        color = 'skip' if v is None else 'hit' if v else 'clear'
        height = 10 if v is None or not v else 10+v*92/peak
        shade = '' if row['tick'] is None or not row['start']<=i<=row['end'] else ' inside'
        marker = ' center' if i == row['tick'] else ''
        label = '不可用' if v is None else str(v)+' 点塔伤'
        title = f"{second(i)} · {label}"
        columns.append(f'<div class="dl-col{shade}{marker}" title="{title}" aria-label="{title}">'
                       f'<i class="{color}" style="height:{height:.1f}px"></i>'
                       f'<small>{i/10:.1f}</small></div>')
    text = ('不出牌的对照值与生效时间无关。' if row['id'] is None else
            f"本牌目标 {second(row['tick'])}，浮动后 {row['start']/10:.1f}–{row['end']/10:.1f} 秒。"
            f"整个浮动窗口都无伤的目标时机为 {intervals(row['clean_windows'])}。")
    return f"""<div class="dl-box"><div class="dl-legend"><h3>{name(row['id'])} · 41 档原始塔伤</h3>
      <span><i class="dl-dot"></i>无伤　<i class="dl-dot ochre"></i>有伤　<i class="dl-dot grey"></i>不可用</span></div>
      <div class="dl-scroll"><div class="dl-bars">{''.join(columns)}</div></div>
      <p class="dl-desc">{text} 最高柱为 {max(v for v in values if v is not None):,} 点塔伤。横轴单位为秒。</p></div>"""


def heatmap(result, limit=12):
    rows = []
    for r in result['ranked'][:limit]:
        cells = []
        for i,v in enumerate(r['damages']):
            label = '不可用' if v is None else str(v)+' 点'
            bg = '#e1e6e5' if v is None else '#32a481' if not v else (
                '#923c26' if v>=1000 else '#c46237' if v>=400 else '#edab78')
            cells.append(f'<i title="{name(r["id"])} · {second(i)} · {label}" style="background:{bg}"></i>')
        rows.append(f'<div class="dl-heat"><strong>{name(r["id"])}</strong>{"".join(cells)}</div>')
    ticks = ''.join(f'<small>{i/10:.1f}</small>' if not i%5 else '<span></span>' for i in range(41))
    return f"""<div class="dl-box"><div class="dl-legend"><h3>各卡防守时机</h3><span>按推荐顺序 · 前 {len(rows)} 项</span></div>
      <div class="dl-scroll"><div class="dl-heatwrap">{''.join(rows)}<div class="dl-heat"><strong>秒</strong>{ticks}</div></div></div>
      <p class="dl-desc">绿色为零塔伤，橙色越深塔伤越高，灰色为不可用。每一格相差 0.1 秒，悬停查看数值。</p></div>"""


def single_export(result):
    return csv_file(['attack','defense','cost','target_s','mean_damage','worst_damage','zero_rate','excluded']+
                    [f'{i/10:.1f}s' for i in range(41)],
                    ([result['attack'], r['id'] or 'PASS', r['cost'],
                      r['tick']/10 if r.get('tick') is not None else None, r.get('mean'), r.get('worst'),
                      r.get('zero_rate'), r.get('reason'), *r['damages']]
                     for r in [*result['ranked'], *result['omitted']]))
