import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build  # noqa: E402


class Ctx:
    def __init__(self):
        self.warnings = []

    def warn(self, msg):
        self.warnings.append(msg)


def widget(lines, attrs=''):
    return (f'  <div class="widget oq" data-id="a"{attrs}>\n    <pre>x</pre>\n'
            f'    <script type="text/plain" class="oq-expected">\n{lines}\n    </script>\n  </div>')


def run(html):
    ctx = Ctx()
    return build.check(ctx, {'dedent': 'auto'}, {'a.html': html}), ctx.warnings


class Padding(unittest.TestCase):
    def test_normal_indentation_is_quiet(self):
        self.assertEqual(run(widget('      1\n      2')), ([], []))

    def test_all_lines_padded_warns_without_failing(self):
        problems, warnings = run(widget('        7\n       42'))
        self.assertEqual(problems, [])
        self.assertIn('data-dedent', warnings[0])

    def test_explicit_false_is_quiet(self):
        self.assertEqual(run(widget('  7\n 42', ' data-dedent="false"')), ([], []))

    def test_bad_value(self):
        self.assertIn('data-dedent', run(widget('1', ' data-dedent="no"'))[0][0])


if __name__ == '__main__':
    unittest.main()
