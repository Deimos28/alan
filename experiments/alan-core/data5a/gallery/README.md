# ALAN · Experiment 5 in pictures

[Read the research report](../../REPORT-5A.md) · [Benchmark tables](../summary.csv)

**Start here.** Open [20 ms](remote20.mp4?raw=1) and [100 ms](remote100.mp4?raw=1) in landscape. The orange pointer follows the same sequence in both clips. Watch the link counts when Checkout opens and the orange traffic rule turns on. If GitHub shows a file page, choose **View raw** or **Download**.

![Checkout and Payments expanded](expanded.png)

## Five real-time recordings

Each clip is an H.264 MP4 under 0.5 MB. RTT is the configured delay. The header shows the strategy and underlying record count. The footer shows that recording's timing and body bytes. Recording itself adds work, so use the separate benchmark logs for performance comparisons.

| Tap to play | What to watch |
|---|---|
| [Explore at 20 ms](remote20.mp4?raw=1) | Open the API, visit another service and backtrack. |
| [Explore at 100 ms](remote100.mp4?raw=1) | Same path and pauses with an extra 80 ms configured latency. |
| [Reversible history](history.mp4?raw=1) | The footer changes to Local history. A zero-byte step can defer reconciliation. |
| [Change the evidence](filters.mp4?raw=1) | Tighten, relax, try a threshold outside coverage, then switch to cross-team links and calls. |
| [Open 160 containers](stress.mp4?raw=1) | All 1,200 clustered links are retained. The map becomes difficult to read at overview scale. |

The first four clips use the 71-record commerce fixture for readability. The stress clip uses a separate 10,000-leaf fixture. **The 100M-record result is shown below as a screenshot.** No video of a small graph is evidence of full-scale latency.

## Inspect the transitions

Tap a screenshot to zoom. Dashed links aggregate evidence across a collapsed boundary. Small numerical labels show member counts during this recording pass.

### 1 · Initial selection
![Six services in the initial commerce view](initial.png)

### 2 · Cross-team relationships
![Only evidence connecting different teams](teams.png)

### 3 · Tighten to .95
![Restrictive selection](narrow.png)

### 4 · Relax to .70
![Expanded eligibility](broad.png)

### 5 · Reopen Checkout
![Restored descendants at the initial threshold](restored.png)

### 6 · High fanout
![One hundred and sixty visible child containers](wide.png)

### 7 · Actual target-scale server

The first software trace operation leaves 2,002 nodes and 4,004 links on canvas. At this zoom, individual endpoints are hard to distinguish. This is a practical legibility limit even if the native computation is fast.

![Full software projection after the first operation](software.png)

Run `sh run5.sh gallery` from experiments/alan-core to regenerate. The [capture script](../../web5/gallery.mjs) samples Chromium's timestamped screencast at 20 fps, holding frames over pauses. [Two-step Chromium timeline](../trace.json.gz) is from a separate 20 ms run. Decompress before opening in a local performance viewer.
