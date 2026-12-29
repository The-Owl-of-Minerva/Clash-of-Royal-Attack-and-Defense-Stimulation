"""Exercise Streamlit reruns, including transitions that invalidate a selection."""
import re
import unittest
from pathlib import Path

try:
    from streamlit.testing.v1 import AppTest
except ModuleNotFoundError as exc:
    if exc.name != 'streamlit':
        raise
    AppTest = None


APP = Path(__file__).resolve().parents[1] / 'streamlit_app.py'


@unittest.skipIf(AppTest is None, 'Install the dashboard requirements to run UI tests')
class DashboardTests(unittest.TestCase):
    def setUp(self):
        self.app = AppTest.from_file(str(APP), default_timeout=30)
        self.render()

    def render(self, downloads=2):
        self.app.run()
        self.assertEqual([e.message for e in self.app.exception], [])
        self.assertEqual([e.value for e in self.app.error], [])
        self.assertEqual(len(self.app.get('download_button')), downloads)
        # Streamlit exposes st.html as a generic element in AppTest.
        markup = ' '.join(e.proto.body for e in self.app.get('html'))
        return ' '.join(re.sub(r'<[^>]+>', ' ', markup).split())

    def test_default_plan_and_forced_cannon(self):
        app = self.app
        self.assertEqual(app.selectbox(key='dl_preset').value, '留炮防猪')
        self.assertEqual(app.slider(key='dl_elixir').value, 6)
        route = app.selectbox(key='dl_route')
        self.assertEqual(route.value, '全局最优')
        self.assertIn('Double DQN · 标准', route.options)
        self.assertIn('Double DQN · 加练', route.options)
        default = self.render()
        self.assertIn('穷举 163 条路线', default)
        self.assertIn('四波无伤，赚 2 费 火球 → 加农炮 → 滚木 → 火枪手', default)
        self.assertIn('攻 弓箭手 守 火球', default)
        app.selectbox(key='dl_route').select('首波 · 加农炮')
        alternative = self.render()
        self.assertIn('四波无伤，赚 2 费', alternative)
        self.assertIn('攻 弓箭手 守 加农炮', alternative)
        self.assertIn('攻 野猪骑士 守 火球 4 费 塔伤 951', alternative)
        self.assertIn('塔伤变化 +951', alternative)

    def test_preset_changes_schedule_objective_and_reset(self):
        app = self.app
        app.slider(key='dl_elixir').set_value(7)
        app.selectbox(key='dl_route').select('逐波贪心')
        self.render()
        app.selectbox(key='dl_preset').select('保塔与回报')
        damage = self.render()
        self.assertEqual(app.slider(key='dl_elixir').value, 6)
        self.assertEqual(app.selectbox(key='dl_route').value, '全局最优')
        for key, expected in [('dl_w', ['Skeleton Army', 'Balloon', 'Wall Breakers', 'Skeleton Army']),
                              ('dl_t', [16, 4, 3, 4]), ('dl_i', [1, 1, 4])]:
            self.assertEqual([app.selectbox(key=key+str(i)).value for i in range(len(expected))], expected)
        self.assertIn('守完四波，塔伤 1,822', damage)
        app.selectbox(key='dl_objective').select('return')
        self.assertIn('最高折扣回报 守完四波，塔伤 2,800', self.render())
        app.button[0].click()
        self.assertIn('四波无伤', self.render())
        self.assertEqual(app.selectbox(key='dl_objective').value, 'damage')
        self.assertEqual(app.selectbox(key='dl_w0').value, 'Archers')

    def test_unavailable_route_and_incomplete_custom_deck(self):
        app = self.app
        app.selectbox(key='dl_route').select('Double DQN · 标准')
        self.render()
        app.slider(key='dl_elixir').set_value(0)
        self.assertIn('攻 弓箭手 守 不出牌', self.render())
        route = app.selectbox(key='dl_route')
        self.assertEqual(route.value, '全局最优')
        self.assertEqual(route.options, ['全局最优', '逐波贪心'])
        self.assertTrue(any('未展示 Double DQN' in c.value for c in app.caption))
        app.toggle(key='dl_custom').set_value(True)
        self.render()
        deck = app.multiselect(key='dl_deck').value
        app.multiselect(key='dl_deck').set_value(deck[:-1])
        self.render(downloads=0)
        self.assertIn('还需选择 1 张牌', app.info[0].value)
        app.multiselect(key='dl_deck').set_value(deck)
        self.render()
        self.assertFalse(app.info)

    def test_single_wave_timing_low_budget_and_reset(self):
        app = self.app
        app.radio(key='dl_mode').set_value('单波时机')
        page = self.render()
        self.assertIn('野猪骑士 / 建议防守 加农炮 0.5 s', page)
        self.assertIn('0.2–0.8 秒 无伤档数 5 / 5', page)
        app.selectbox(key='dl_inspect').select('火枪手')
        self.assertIn('火枪手 · 41 档原始塔伤', self.render())
        app.slider(key='dl_budget').set_value(0)
        low = self.render()
        self.assertIn('建议防守 不出牌', low)
        self.assertIn('最坏塔伤 1,902', low)
        self.assertEqual(app.selectbox(key='dl_inspect').value, '跟随最优解')
        self.assertEqual(app.selectbox(key='dl_inspect').options, ['跟随最优解', '不出牌'])
        app.button[0].click()
        self.assertIn('建议防守 加农炮', self.render())
        self.assertEqual(app.radio(key='dl_mode').value, '单波时机')
        self.assertEqual(app.slider(key='dl_budget').value, 5)

    def test_single_wave_pools_and_unsupported_attack_fallback(self):
        app = self.app
        app.radio(key='dl_mode').set_value('单波时机')
        self.render()
        app.selectbox(key='dl_pool').select('全部 124 张')
        self.render()
        self.assertGreater(len(app.selectbox(key='dl_inspect').options), 10)
        app.selectbox(key='dl_pool').select('自选守牌')
        self.render()
        app.multiselect(key='dl_subset').set_value(['Cannon'])
        self.render()
        self.assertEqual(app.selectbox(key='dl_inspect').options, ['跟随最优解', '加农炮', '不出牌'])
        app.selectbox(key='dl_attack').select('Ice Golem')
        self.render()
        self.assertEqual(app.selectbox(key='dl_attack').value, 'Ice Golem')
        app.select_slider(key='dl_towers').set_value(0)
        self.render()
        self.assertEqual(app.selectbox(key='dl_attack').value, 'Hog Rider')
        app.multiselect(key='dl_subset').set_value([])
        self.assertIn('建议防守 不出牌', self.render())
