# Sampling plan, set before counting

ALAN base 12d155d3ac4cee406eef1ad0d006ec677f845602. Use all ancestors
including the pinned tip in revisions.txt, from root onward. No date truncation.
Use non-merge commits affecting 1–20 distinct retained units, UTC committer
quarters. No rename following. Additions, deletions and path reuse count at
current paths. No lifetime adjustment. Squashes count once. Include bots
and mechanical work under the same cap. Each commit belongs wholly to one
quarter. No boundary censoring since clones must be complete.

* xdyn uses code/M/{inc,src} C++ sources and headers by (M, stem).
  Omit binary_stl_data, test_data_generator, test_* and run_all_tests,
  yml2test. Outside these paths are unit tests, base91x and submodules.
  Container M.
* Python uses .py including package initializers. Root files share a
  container per package, otherwise use first directory namespaced by package.
  Exclude directories vendor, _vendor, vendored, tests and test_*.py.
* mitmproxy/ excluding contrib (bundled external/generated sources), test,
  utils/emoji.py and tools/web/web_columns.py.
* django/ excluding numbered schema migrations under migrations directories.
  django.test is a shipped framework API. Keep django.contrib.
* pytest uses src/_pytest and src/pytest excluding _pytest/_py (legacy py
  copy). Keep pytester as shipped functionality. Omit top-level shim src/py.py.
* scrapy/ excluding templates and utils/test.py.
* No other content-based filtering. These path proxies may miss embedded
  third-party or generated fragments.

Use all current units for the hypothesis universe. Direct written internal
imports/includes determine directed reachability. Preserve conditional
imports. Resolve Python relative levels, exact named modules, the explicit
from-base and any imported child modules. Re-exports contribute paths via
their initializer's imports. No implicit parent initialization for dotted
imports, symbol inference, dynamic import evaluation or external edges.
For C++, resolve literal includes by unique header basename, ignoring
preprocessor conditions. Skip unresolved/ambiguous targets. No code execution.
