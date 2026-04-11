**Add save/load to BuDa**

Add save (Cmd+S) and load (drag-and-drop or file picker) to the existing BuDa app.

**Save** — download a zip file containing two files:

`data.csv` — one row per leaf node, one column per hierarchy level, plus a `connected` column:
```
level_1,level_2,level_3,connected
System A,A.core,A.core.rx,
System A,A.core,A.core.tx,n3;n7
System A,A.iface,,
System B,B.engine,,
```
- The number of level columns equals the maximum depth of the graph
- Intermediate nodes (those that have children) do not get their own row — they are implied by shared level values across rows
- `connected` is a semicolon-separated list of target node ids for edges originating from this node
- Node positions (x, y) go in the JSON, not the CSV

`buda.json`:
```json
{
  "version": 1,
  "projection": {
    "hierarchy": ["level_1", "level_2", "level_3"],
    "edge_rule": { "type": "column", "col": "connected", "separator": ";" }
  },
  "layout": {
    "n1": { "x": 100, "y": 200 }
  },
  "collapsed": ["n5"],
  "viewport": { "x": 0, "y": 0, "zoom": 1.0 }
}
```

Use JSZip (cdnjs) for zip creation.

**Load** — accept a zip via drag-and-drop onto the canvas or a file picker button. Parse the CSV and JSON, reconstruct the canonical graph and app state. Use PapaParse (cdnjs) for CSV parsing.

**Constraints**
- No changes to the existing graph editing logic
- No changes to the rendering layer
- Load must go through the existing canonical graph construction path — do not directly manipulate Cytoscape
