# Results ledger

Same and path are sequential exclusions among BH hits. Time and RSS refer to the baseline Python run. See [field definitions](README.md).

|Repo|Units|Commits|Tests|BH|Same|Path|Left|s|KiB|
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
|[xdyn](results/xdyn/ranked.csv)|193|1487|18528|181|156|21|4|1.26|85352|
|[mitmproxy](results/mitmproxy/ranked.csv)|229|2323|26106|98|64|26|8|1.85|89916|
|[django](results/django/ranked.csv)|886|16101|392055|1793|1428|264|101|7.26|166676|
|[pytest](results/pytest/ranked.csv)|77|3190|2926|73|52|21|0|1.35|87040|
|[scrapy](results/scrapy/ranked.csv)|206|3519|21115|296|217|52|27|1.50|87420|

## Paired decisions

Each ID links to its frozen review. Features list the two activity counts in ascending order, overlap quarters and directory distance. A dash means no qualifying rank. Stars denote robust selections. The last three columns are the tighter cap, excess and ratio ranks.

|Repo|Rank|Selected|Features|Control|Features|Within target|10|Excess|Ratio|
|---|---:|---|---|---|---|---|---:|---:|---:|
|django|1★|[P07 C](reviews/one.md#p07--c--medium)|[38, 102, 36, 5]|[P09 E](reviews/two.md#p09--e--high)|[38, 98, 36, 5]|True|1|2|12|
|django|2★|[P17 E](reviews/three.md#p17--e--high)|[37, 96, 85, 3]|[P06 D](reviews/one.md#p06--d--high)|[37, 96, 75, 3]|True|2|7|3|
|django|3★|[P14 B](reviews/two.md#p14--b--high)|[60, 75, 65, 2]|[P19 D](reviews/three.md#p19--d--medium)|[60, 79, 68, 2]|True|5|5|8|
|django|4|[P05 E](reviews/one.md#p05--e--medium)|[13, 42, 42, 4]|[P01 D](reviews/one.md#p01--d--high)|[13, 39, 40, 4]|True|7|21|1|
|django|5|[P15 E](reviews/three.md#p15--e--medium)|[66, 90, 71, 3]|[P13 D](reviews/two.md#p13--d--high)|[60, 89, 68, 3]|True|17|4|15|
|scrapy|1★|[P08 D](reviews/two.md#p08--d--high)|[12, 49, 70, 2]|[P10 C](reviews/two.md#p10--c--high)|[12, 48, 66, 2]|True|4|9|1|
|scrapy|2★|[P16 C](reviews/three.md#p16--c--high)|[46, 92, 66, 1]|[P03 D](reviews/one.md#p03--d--high)|[48, 98, 67, 1]|True|5|1|14|
|scrapy|3|[P12 D](reviews/two.md#p12--d--high)|[12, 92, 67, 1]|[P11 A](reviews/two.md#p11--a--medium)|[11, 98, 69, 1]|True|—|18|2|
|scrapy|4|[P02 C](reviews/one.md#p02--c--high)|[48, 79, 67, 1]|[P04 C](reviews/one.md#p04--c--high)|[49, 79, 67, 1]|True|—|5|11|
|scrapy|5★|[P20 A](reviews/three.md#p20--a--high)|[22, 45, 47, 2]|[P18 D](reviews/three.md#p18--d--high)|[22, 48, 47, 2]|True|1|19|3|

## Classification rates

Entries give count and percent within each arm. Stable is the subset passing both robustness checks. Precision among selected pairs uses the candidate A+B column.

|Repo|Arm|n|A|B|A+B|C|D+E|F+G|
|---|---|---:|---:|---:|---:|---:|---:|---:|
|django|candidates|5|0 (0%)|1 (20%)|1 (20%)|1 (20%)|3 (60%)|0 (0%)|
|django|controls|5|0 (0%)|0 (0%)|0 (0%)|0 (0%)|5 (100%)|0 (0%)|
|django|stable|3|0 (0%)|1 (33%)|1 (33%)|1 (33%)|1 (33%)|0 (0%)|
|pytest|candidates|0|0 (—)|0 (—)|0 (—)|0 (—)|0 (—)|0 (—)|
|pytest|controls|0|0 (—)|0 (—)|0 (—)|0 (—)|0 (—)|0 (—)|
|pytest|stable|0|0 (—)|0 (—)|0 (—)|0 (—)|0 (—)|0 (—)|
|scrapy|candidates|5|1 (20%)|0 (0%)|1 (20%)|2 (40%)|2 (40%)|0 (0%)|
|scrapy|controls|5|1 (20%)|0 (0%)|1 (20%)|2 (40%)|2 (40%)|0 (0%)|
|scrapy|stable|3|1 (33%)|0 (0%)|1 (33%)|1 (33%)|1 (33%)|0 (0%)|
|pooled|candidates|10|1 (10%)|1 (10%)|2 (20%)|3 (30%)|5 (50%)|0 (0%)|
|pooled|controls|10|1 (10%)|0 (0%)|1 (10%)|2 (20%)|7 (70%)|0 (0%)|
|pooled|stable|6|1 (17%)|1 (17%)|2 (33%)|2 (33%)|2 (33%)|0 (0%)|
