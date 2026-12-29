"""Streamlit entry point. Run from the repository root with streamlit run streamlit_app.py."""
import json
from pathlib import Path

import streamlit as st

from dashboard import planner, policy, single, views as v
from training.duel import BY_ID
from training.waves import CLASSIC

ROOT = Path(__file__).resolve().parent
PRESETS = {
    '留炮防猪': [('Archers', 5, 2), ('Hog Rider', 8, 2), ('Skeleton Army', 5, 3), ('Balloon', 0, 0)],
    '保塔与回报': [('Skeleton Army', 16, 1), ('Balloon', 4, 1),
                ('Wall Breakers', 3, 4), ('Skeleton Army', 4, 0)],
}
ELIGIBLE_DECK = [k for k in BY_ID if k not in ('Mirror', 'Clone') and type(BY_ID[k]['cost']) is int]


def card_label(card):
    return f"{v.name(card)} · {BY_ID[card]['cost']}"


def reset():
    for key in list(st.session_state):
        if key.startswith('dl_') and key != 'dl_mode':
            del st.session_state[key]


def apply_preset():
    for i, (card, tick, income) in enumerate(PRESETS[st.session_state.dl_preset]):
        st.session_state[f'dl_w{i}'] = card
        st.session_state[f'dl_t{i}'] = tick
        if i < 3:
            st.session_state[f'dl_i{i}'] = income
    st.session_state.dl_elixir = 6
    st.session_state.dl_route = '全局最优'


def waves_controls():
    selected = st.selectbox('进攻示例', list(PRESETS), key='dl_preset', on_change=apply_preset)
    base_schedule = PRESETS[selected]
    st.html('<div class="dl-fields"><span>进攻牌 · 费用</span><span>生效秒</span><span>回费</span></div>')
    supported = single.attack_ids()
    waves = []
    for i, (card, tick, income) in enumerate(base_schedule):
        cols = st.columns([2.1, 1.13, .94], gap='small', vertical_alignment='center')
        with cols[0]:
            a = st.selectbox(f'第{i+1}波进攻牌', supported, index=supported.index(card),
                             format_func=card_label, key=f'dl_w{i}', label_visibility='collapsed')
        with cols[1]:
            t = st.selectbox(f'第{i+1}波生效秒数', list(range(41)), index=tick,
                             format_func=lambda n: f'{n/10:.1f}', key=f'dl_t{i}', label_visibility='collapsed')
        with cols[2]:
            if i < 3:
                income = st.selectbox(f'第{i+1}波回复圣水', [1,2,3,4], index=income-1,
                                      key=f'dl_i{i}', label_visibility='collapsed')
            else:
                st.html('<div class="dl-final">结束</div>')
        waves.append(dict(attack=a, tick=t, income=income))
    budget = st.slider('开局圣水', 0, 10, 6, key='dl_elixir')
    objective = st.selectbox('优化目标', ['damage', 'return'], key='dl_objective',
                             format_func=lambda x: '塔伤最低，再省费' if x=='damage' else '折扣回报最高')
    models = {'Double DQN · 标准': policy.bundled(), 'Double DQN · 加练': policy.bundled(intensive=True)}
    model = models['Double DQN · 标准']
    with st.expander('自训模型与卡组'):
        st.caption('内置标准版与加练版的随机种子均为 2026。也可上传训练导出的 sequence-policy.json。文件会发送至当前应用服务器。')
        upload = st.file_uploader('连续防守模型 · 上限 5 MiB', type=['json'], key='dl_file')
        if upload:
            try:
                if upload.size > policy.LIMIT:
                    raise ValueError('模型文件超过 5 MiB。')
                model = policy.parse(upload.getvalue())
                models['Double DQN · 自训'] = model
                st.success('已载入自训模型及其卡组。')
            except ValueError as e:
                st.error(f'{e} 仍使用内置模型。')
        custom = st.toggle('自选牌组与顺序', key='dl_custom')
        deck = model['deck']
        if custom:
            deck = st.multiselect('按顺序选择八张牌', ELIGIBLE_DECK, default=deck, max_selections=8,
                                  format_func=v.name, key='dl_deck')
        st.caption('前四张为起手，其余依次补入。可以移除后重新按顺序添加。')
    return deck, waves, budget, objective, models, model['config']['gamma']


def single_controls():
    towers = st.select_slider('公主塔支援', options=[0, 1, 2], value=1,
                              format_func=lambda n: ['无塔火', '单塔', '双塔'][n], key='dl_towers')
    pull = st.toggle('建筑可以拉扯', value=True, key='dl_pull')
    allowed = single.attack_ids(towers, pull)
    if st.session_state.get('dl_attack', 'Hog Rider') not in allowed:
        st.session_state.dl_attack = 'Hog Rider'
    attack = st.selectbox('对方进攻', allowed, index=allowed.index('Hog Rider'),
                          format_func=card_label, key='dl_attack')
    st.caption(f'当前有 {len(allowed)} 种进攻可以计算完整时序。')
    pool = st.selectbox('防守候选', ['经典速猪八卡', '全部 124 张', '自选守牌'], key='dl_pool')
    deck = CLASSIC if pool=='经典速猪八卡' else list(BY_ID)
    if pool=='自选守牌':
        deck = st.multiselect('选择候选牌', ELIGIBLE_DECK, default=CLASSIC, format_func=v.name,
                              key='dl_subset')
    budget = st.slider('可用圣水', 0, 10, 5, key='dl_budget')
    center = st.slider('目标生效时间范围（秒）', 0., 4., (0., 4.), .1, format='%.1f', key='dl_range')
    radius = st.slider('操作浮动（± 秒）', 0., .5, .2, .1, format='%.1f', key='dl_radius')
    st.caption('时间范围限制目标值。浮动窗口可越过目标范围，但必须完整落在 0–4 秒之内。')
    return dict(attack=attack, deck=deck, budget=budget, towers=towers, pull=pull,
                earliest=round(center[0]*10), latest=round(center[1]*10), radius=round(radius*10))


def exports(payload, csv, stem):
    left, right = st.columns(2)
    left.download_button('下载完整结果 · JSON',
                         json.dumps(payload, ensure_ascii=False, allow_nan=False, indent=2).encode(),
                         file_name=stem+'.json', mime='application/json', width='stretch', on_click='ignore')
    right.download_button('下载对照表 · CSV', csv, file_name=stem+'.csv', mime='text/csv',
                          width='stretch', on_click='ignore')


def route_page(deck, waves, budget, objective, models, gamma):
    if len(deck) != 8:
        st.info(f'还需选择 {8-len(deck)} 张牌。前四张是起手，后四张按顺序补入。')
        return
    result = planner.compare(deck, waves, budget, objective, models, gamma)
    st.html(v.top('四波防守规划', '已知四波进攻，逐条比较可行的出牌顺序。每波最多使用一张牌。',
                  f"穷举 {result['count']:,} 条路线"))
    st.html(v.route_header(result, objective))
    options = {'全局最优':result['optimal']}
    for p in result['alternatives'][1:]:
        options['首波 · '+v.name(p['steps'][0]['defense'])] = p
    options['逐波贪心'] = result['greedy']
    options.update(v.networks(result))
    left, right = st.columns([1.2,1], vertical_alignment='center')
    if st.session_state.get('dl_route') not in options:
        st.session_state.dl_route = '全局最优'
    choice = right.selectbox('查看路线', list(options), key='dl_route', label_visibility='collapsed',
                             help='选择另一张首波守牌，后三波按当前目标重新优化。也可以选择模型或逐波贪心。')
    plan = options[choice]
    subtitle = '' if choice == '全局最优' else f"　<span>{choice}　/　塔伤 {plan['damage']:,}　·　{plan['cost']} 费</span>"
    left.html(f'<div class="dl-heading">逐波拆解{subtitle}</div>')
    st.html(v.cards(plan))
    label = '首波取舍' if choice == '全局最优' else '与最优解比较'
    st.html(f'<div class="dl-callout"><b>{label}</b><span>'+v.insight(result, plan, choice=='全局最优')+'</span></div>')
    st.html(v.energy(plan))
    st.html('<div class="dl-heading">策略对照</div>')
    st.html(v.comparison(result))
    skipped = {}
    for net in result['networks']:
        if net['reason']:
            skipped.setdefault(net['reason'], []).append(net['label'])
    for reason, labels in skipped.items():
        st.caption('本组未展示 ' + '、'.join(labels) + '。' + reason + '。')
    st.caption('全局规划知道后续进攻。逐波贪心只比较本波回报。Double DQN 只能看当前可用信息。'
               f'所有路线统一按 γ = {gamma:g} 评分。')
    with st.expander('查看每波手牌、候选首牌与计算依据'):
        rows = [[s['wave'], ' · '.join(map(v.name,s['hand'])), v.name(s['next']),
                 f"{s['hpBefore']} → {s['hpAfter']}", f"{s['reward']:+.3f}"] for s in plan['steps']]
        st.html(v.table(['波次','出牌前手牌','下一张','塔血','即时回报'],rows))
        rows = [[v.name(p['steps'][0]['defense']),p['damage'],p['cost'],f"{p['return']:+.3f}",
                 ' → '.join(v.name(s['defense']) for s in p['steps'][1:]) or '已结束']
                for p in result['alternatives']]
        st.html(v.table(['固定首牌','总塔伤','花费','折扣回报','后续最优动作'], rows))
        st.markdown(f"""每波独立结算。整组保留塔血、圣水和牌序，单位不跨波。出牌后由队首补位，打出的牌排到队尾。不出牌就不抽牌。前三波回费按左侧设置，最多存 10 费。

塔伤模式会先比较总塔伤，同为失守时优先撑到更晚的波次，再比较花费与回报。回报模式优先最大化折扣回报，折扣系数为 {gamma:g}。每波无伤得 1 分，有伤扣除损伤占满血比例的平方根。每费扣 0.03 分，倒塔再扣 1 分。

这里的最优只针对给定四波、卡组、时机与规则。费用差仅算实际经历的波次。参战条件为 11 级普通形态、单公主塔、可拉扯、3.5 格接敌。无效、未生效或费用不足的牌不能选。""")
    exports(dict(version='four-wave-report-v1', objective=objective, deck=deck, waves=waves,
                 elixir=budget, gamma=gamma, selectedLabel=choice, selectedRank=result['plans'].index(plan)+1,
                 model='uploaded' if 'Double DQN · 自训' in models else 'builtin',
                 **result), v.plan_export(result), 'four-wave-plan')


def single_page(params):
    result = single.solve(**params)
    best = result['best']
    st.html(v.top('单波防守时机', '比较每张守牌的生效时机与操作容错，包含不出牌的对照。',
                  f"比较 {result['candidates']:,} 个方案"))
    st.html(v.single_header(result))
    if len(result['ties'])>1:
        st.caption('同等最优的动作　'+'、'.join(v.name(r['id']) for r in result['ties']))
    ranked = result['ranked']
    names = {v.name(r['id']):r for r in ranked}
    left, right = st.columns([1.2,1], vertical_alignment='center')
    left.html('<div class="dl-heading">逐档检查</div>')
    inspect = right.selectbox('查看守牌的塔伤分布', ['跟随最优解', *names], key='dl_inspect', label_visibility='collapsed')
    row = names.get(inspect, best)
    st.html(v.timing(result,row))
    st.html(v.heatmap(result))
    st.html('<div class="dl-heading">各牌最优结果</div>')
    rows = [[v.name(r['id']),v.second(r['tick']),f"{r['zero']}/{r['n']}",r['worst'],f"{r['mean']:.1f}",r['cost'],
             '—' if r['delta'] is None else f"{r['delta']:+}"] for r in ranked]
    st.html(v.table(['防守选择','目标生效','无伤档数','最坏塔伤','平均塔伤','花费','费差'],rows))
    st.caption('每张牌先选自身的最佳时机。依次比较无伤档位占比、最坏塔伤、平均塔伤和出牌费用。并列时展示最宽连续最优区间的中点，半档取早。不出牌单独计算，不计赚费。')
    with st.expander(f"未参与排名的 {len(result['omitted'])} 张牌与适用条件"):
        if result['omitted']:
            st.html(v.table(['守牌','未纳入原因'],[[v.name(r['id']),r['reason']] for r in result['omitted']]))
        st.write('0.1 秒是调节步长。浮动区间内每档等权，缺少完整结算或守牌未生效的窗口不可比较。无伤档数只反映规则计算，不能推断实战无伤概率。')
    exports(dict(version='single-wave-report-v1', deck=params['deck'], inspectedCard=row['id'], **result),
            v.single_export(result), 'defense-timing')


def main():
    st.set_page_config(page_title='Defense Lab · 防守决策分析', layout='wide', initial_sidebar_state='auto')
    st.html('<style>'+(ROOT/'dashboard/style.css').read_text(encoding='utf-8')+'</style>')
    with st.sidebar:
        st.html(v.brand())
        mode = st.radio('分析方式', ['四波规划','单波时机'], key='dl_mode', horizontal=True,
                        label_visibility='collapsed')
        params = waves_controls() if mode=='四波规划' else single_controls()
        st.button('恢复默认条件', on_click=reset, width='stretch')
        st.caption('11 级普通形态 · 规则估算。仅供赛后研究。')
    if mode=='四波规划':
        route_page(*params)
    else:
        single_page(params)
    st.caption('Defense Lab　·　非官方学习项目。计算基于离线规则，未接入游戏客户端。')


if __name__ == '__main__':
    main()
