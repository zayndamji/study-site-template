import importlib.util
import pathlib
import unittest

PKG = pathlib.Path(__file__).resolve().parent.parent
_spec = importlib.util.spec_from_file_location('state_machine_build', PKG / 'build.py')
build = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(build)


class Outputs(unittest.TestCase):
    def test_good(self):
        self.assertEqual(build._output_problems({'verdict': False, 'edges': [{'on': ['a', 'b'], 'output': ['0', '1']}]}), [])
        self.assertEqual(build._output_problems({'states': [{'id': 'a', 'output': 'R'}]}), [])

    def test_bad(self):
        for spec in ({'verdict': 'no'},
                     {'states': [{'id': 'a', 'output': 'x'}], 'edges': [{'on': ['a'], 'output': '1'}]},
                     {'edges': [{'on': ['a', 'b'], 'output': ['1']}]},
                     {'edges': [{'on': ['Σ'], 'output': ['1']}]},
                     {'states': [{'id': 'a', 'output': ['x']}]}):
            self.assertTrue(build._output_problems(spec), spec)


if __name__ == '__main__':
    unittest.main()
