import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build  # noqa: E402


class CheckTest(unittest.TestCase):
    def check(self, html, **opts):
        return build.check(None, opts, {'a.html': html})

    def test_known_names_pass(self):
        html = ('<pre data-lang="SQL">x</pre><pre><code class="language-c++">x</code></pre>'
                '<code data-lang="sv">x</code><pre>no language</pre>')
        self.assertEqual(self.check(html), [])

    def test_unknown_language(self):
        out = self.check('<p>\n<pre data-lang="cobol">x</pre>\n<code class="language-zzz">y</code>')
        self.assertEqual(out, ["a.html: line 2: code-blocks: unknown language 'cobol'",
                               "a.html: line 3: code-blocks: unknown language 'zzz'"])
        self.assertIn('defaultLang', self.check('', defaultLang='zzz')[0])

    def test_custom_language(self):
        self.assertEqual(self.check('<pre data-lang="pc">x</pre>', languages={'pseudo': {'aliases': ['pc']}}), [])
        out = self.check('', languages={'p': {'colour': 1, 'extends': 'nope', 'block': ['a']}})
        self.assertEqual(len(out), 3)

    def test_marks_beyond_listing(self):
        pre = '<pre data-mark="%s">\n    one\n    two &lt; three\n  </pre>'
        self.assertEqual(self.check(pre % '1-2'), [])
        self.assertEqual(self.check(pre % '3'),
                         ['a.html: line 1: code-blocks: data-mark: line 3 is beyond the listing (2 lines)'])
        self.assertIn('cannot read', self.check(pre % '2-1')[0])

    def test_line_count(self):
        self.assertEqual(build.line_count('a\nb\n'), 2)
        self.assertEqual(build.line_count('\n  a\n\n  b\n   '), 3)


if __name__ == '__main__':
    unittest.main()
