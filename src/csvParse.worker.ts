import Papa from "papaparse";

type RequestMsg = { type: "parse"; text: string };
type ResponseMsg =
  | { type: "ok"; rows: Record<string, string>[]; columns: string[] }
  | { type: "error"; message: string };

self.onmessage = (e: MessageEvent<RequestMsg>) => {
  try {
    if (!e.data || e.data.type !== "parse") return;
    const { data, meta } = Papa.parse<Record<string, string>>(e.data.text, {
      header: true,
      skipEmptyLines: true,
    });
    const allCols = (meta.fields ?? []).filter((f) => f !== "__rowId");
    const msg: ResponseMsg = { type: "ok", rows: data, columns: allCols };
    self.postMessage(msg);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    const msg: ResponseMsg = { type: "error", message };
    self.postMessage(msg);
  }
};

