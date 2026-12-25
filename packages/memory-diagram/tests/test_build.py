import json
import sys
import unittest
from pathlib import Path

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import build  # noqa: E402

STACK = [{"name": "main", "vars": [{"name": "x", "value": 1, "id": "ix"}, {"name": "arr", "cells": [1, 2]}]}]


def check(spec):
    html = f'<div class="md-figure"><script type="application/json">{json.dumps(spec)}</script></div>'
    return build.check(None, {'classPrefix': 'md-'}, {'a.html': html})


def pointer(to, **more):
    return dict({"stack": STACK + [{"name": "f", "vars": [{"name": "p", "ptr": to}]}]}, **more)


class Targets(unittest.TestCase):
    def test_stack_targets_pass(self):
        for to in ('ix', 'main.x', 'main.arr', 'main.arr#1'):
            self.assertEqual(check(pointer(to)), [], to)

    def test_unknown_targets(self):
        for to in ('x', 'main.y', 'main.arr#2', 'g.x', 'nope'):
            out = check(pointer(to))
            self.assertEqual(len(out), 1, to)
            self.assertIn('unknown heap object or stack variable', out[0])

    def test_tracer_step_names_the_step(self):
        out = check({"stack": STACK, "steps": [{}, {"stack": [{"name": "f", "vars": [{"name": "p", "ptr": "main.x"}]}]}]})
        self.assertIn('(step 2)', out[0])

    def test_blocks_and_braces(self):
        good = {"heap": [{"id": "h", "blocks": [{"label": "a", "size": 48, "header": 8}],
                          "braces": [{"from": 0, "to": 1, "label": "x"}]}]}
        self.assertEqual(check(good), [])
        self.assertIn('size', check({"heap": [{"id": "h", "blocks": [{"size": 8, "header": 8, "footer": 8}]}]})[0])
        self.assertIn('size', check({"heap": [{"id": "h", "cells": [{"value": 1, "size": 0}]}]})[0])
        self.assertIn('brace', check({"heap": [{"id": "h", "cells": [1], "braces": [{"from": 0, "to": 1}]}]})[0])


if __name__ == '__main__':
    unittest.main()
