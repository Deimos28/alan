## P08 | D | High

At the pin, `scrapy/core/downloader/middleware.py:4–15` and `scrapy/extension.py:4–15` independently warn and re-export different classes. Commit `49ed471a6` converted five manager modules to this pattern, including `scrapy/middleware.py:4–15`. The warning boilerplate imposes no requirement that the two exports change together.

There was substantive parallel work before the move. Commit `294abed13` switched both settings lookups to class-key deduplication. The implementations now call the same helper with distinct keys in `scrapy/core/downloader/_middleware.py:95–99` and `scrapy/_extension.py:15–19`. The normalization lives in `scrapy/settings/__init__.py:358–395`. That shared dependency explains the older edits without implying duplicated normalization in the assigned files.

## P09 | E | High

Commit `83fcfc9ec8` added expression arguments to PostgreSQL indexes and advertised expression-index support on SQLite in the same feature. The PostgreSQL classes forward expressions to the generic index and supply backend-specific SQL (`django/contrib/postgres/indexes.py:18–38,47–51,146–153`). The generic check reads the current connection’s features (`django/db/models/indexes.py:159–175`). SQLite now inherits that flag from `django/db/backends/base/features.py:335` via `django/db/backends/sqlite3/features.py:6,13–15`. Commit `ffe756d624` removed the SQLite override independently. No PostgreSQL-specific setting or format must track SQLite. Other joint edits include bulk formatting and a cached-property migration (`9c19aff7c7`, `816ea69cb8`).

## P10 | C | High

Commit `f67c87db6` shows the exact former import from `scrapy.utils.template` and its redirection to `scrapy.utils._template`. At the pin, `scrapy/commands/genspider.py:15,139–143,168–170` imports and calls `string_camelcase` and `render_templatefile`. The old path `scrapy/utils/template.py:5–9,17–21` explicitly re-exports those same objects from `scrapy/utils/_template.py:12–23,29–39`. The missed relationship is a former direct dependency now visible through shared imports and re-exports. Removing a helper name affects both import lists. Changing the warning alone has no effect on the command.

## P11 | A | Medium

The exported shutdown installer and the embedded shell both write the process-wide SIGINT handler. `scrapy/utils/ossignal.py:5–9,17–21` re-exports the installer implemented in `scrapy/utils/_ossignals.py:16–30`. A crawler can install its shutdown callback on startup (`scrapy/crawler.py:24,951–954`). `scrapy/shell.py:141–142,292–302` ignores Ctrl-C during inspection and saves and restores the previous callback on normal return. Leaving SIG_IGN installed disables subsequent Ctrl-C shutdown. Reinstalling a shutdown callback during inspection could instead let Ctrl-C stop the crawl. Commit `8ee481747` added restoration and `edc353c97` added the handler-identity assertion in `tests/test_command_shell.py:443–453`.

Scope matters. The standalone shell disables crawler handler installation (`scrapy/commands/shell.py:150–157`), and the test checks any previous handler. Joint edit `69cd2e247` merely moved reactor imports. Since `f67c87db6`, the crawler imports the private implementation directly. The finding applies to the behavior exported at the assigned path during an active crawl. There is no dependency on the compatibility wrapper itself.

## P12 | D | High

Commit `49ed471a6` moved multiple manager implementations and left deprecation modules. `scrapy/core/spidermw.py:4–17` also preserves a module-specific `ScrapeFunc` alias, while `scrapy/extension.py:4–15` exposes only `ExtensionManager`. The wrappers share warning boilerplate but contain no common protocol that either reads from the other.

Older edits `26586ef5a` and `294abed13` migrated both implementations to revised settings APIs. The private classes now implement the same base hook (`scrapy/_middleware.py:79–86`) for separate dictionaries, `SPIDER_MIDDLEWARES` and `EXTENSIONS` (`scrapy/core/_spidermw.py:46–53`, `scrapy/_extension.py:12–19`). Shared settings and base-class changes explain that history. The pinned pair contains neither implementation.

## P13 | D | High

`django/contrib/admin/utils.py:277–292` calls ngettext for model verbose names. `django/templatetags/i18n.py:134–146,158–190` builds translation keys from template tokens, selects a plural form and interpolates context. Both consume translation services independently. No shared message schema or handoff was found. Commit `c651331b34` migrated gettext aliases across 129 files, including these calls. Other joint edits include import sorting (`0ed7d15563`) and Black formatting (`9c19aff7c7`).

## P14 | B | High

Commit `3ae9117c46` introduced matching option loops in `include` and `blocktranslate`. Both consume options, reject repeated options, require a nonempty `with` mapping and reject unknown options (`django/template/loader_tags.py:332–360`, `django/templatetags/i18n.py:499–515,542–556`). A one-sided change could let an empty `with` compile in one tag while raising a syntax error in the other, or let a second `with` clause overwrite the first. Separate tests enforce these validation rules (`tests/template_tests/syntax_tests/test_include.py:151–160,181–184`, `tests/template_tests/syntax_tests/i18n/test_blocktranslate.py:488–508`).

The shared helper `django/template/base.py:1308–1347` consumes bindings and may return an empty dictionary. It does not enforce those outer rules. The two tags intentionally differ on legacy binding syntax and tag-specific options. Coordinated maintenance applies only to the duplicated checks. The shared engine lookup change in `1bfcc950ab` is separate evidence of an API migration.
