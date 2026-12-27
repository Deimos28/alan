"""Small, reviewed recognizers for this shop. Require an invocation, not an address."""

import os
import re
import subprocess
import sys
import duckdb

db = duckdb.connect("facts.duckdb")
git = ["git", "-C", os.environ["DEMO"]]
rpc = {
    "product-reviews": "GetProductReviews GetAverageProductReviewScore AskProductAIAssistant",
    "ad": "GetAds",
    "cart": "GetCart AddItem EmptyCart",
    "checkout": "PlaceOrder",
    "product-catalog": "ListProducts GetProduct SearchProducts",
    "recommendation": "ListRecommendations",
    "currency": "Convert GetSupportedCurrencies",
    "payment": "Charge",
    "shipping": "GetQuote ShipOrder",
    "email": "SendOrderConfirmation",
}
methods = {op.lower(): (service, op) for service, ops in rpc.items() for op in ops.split()}
for rev in sys.argv[1:]:
    paths = dict(db.execute("select path,name from service where rev=?", [rev]).fetchall())
    files = subprocess.check_output(git + ["ls-tree", "-r", "--name-only", rev]).decode().splitlines()

    def read(path):
        return (
            subprocess.check_output(git + ["show", rev + ":" + path]).decode() if path in files else ""
        )

    def emit(target, kind, operation):
        if target in paths.values() and target != caller:
            db.execute(
                "insert into call_site values (?,?,?,?,?,?,?)",
                [rev, caller, target, kind, operation, file, i],
            )

    for file in files:
        caller = paths.get("/".join(file.split("/")[:2]) + "/")
        if not caller or not file.endswith((".ts", ".go", ".java", ".cs", ".kt", ".rs", ".py", ".rb")):
            continue
        if re.search(
            r"/(tests?|generated|protos?|gen|vendor)/|_test\.|\.test\.|pb\.go|_pb2|Tests?\.", file
        ):
            continue
        text = read(file)
        mock_client = False
        for i, line in enumerate(text.splitlines(), 1):
            if line.strip().startswith(("//", "#", "*")):
                continue
            client = (
                (caller == "frontend" and "gateway" in file.lower() and "client." in line)
                or (caller == "checkout" and re.search(r"(?:Client|Service)\.\w+\(ctx", line))
                or (caller == "recommendation" and re.search(r"\.ListProducts\(|\.listProducts\(", line))
            )
            if client:
                for method in re.findall(r"\.(\w+)\(", line):
                    if method.lower() in methods:
                        target, op = methods[method.lower()]
                        emit(target, "grpc", op)
            if caller in ("checkout", "frontend") and re.search("NewRequest|fetch\\(", line):
                for route, target in [
                    ("/get-quote", "shipping"),
                    ("/ship-order", "shipping"),
                    ("/send_order_confirmation", "email"),
                ]:
                    if route in line:
                        emit(target, "http", "POST " + route)
            if caller == "product-reviews":
                if "product_catalog_stub.GetProduct(" in line:
                    emit("product-catalog", "grpc", "GetProduct")
                if "base_url=" in line:
                    mock_client = "llm_mock_url" in line
                if "client.chat.completions.create(" in line and (
                    mock_client
                    or (
                        "LLM_BASE_URL=http://${LLM_HOST}" in read(".env")
                        and read(".env").count("LLM_BASE_URL=") == 1
                    )
                ):
                    emit("llm", "http", "POST /v1/chat/completions")
            if (
                caller == "shipping"
                and (
                    "client.request(Method::POST, quote_service_addr)" in line
                    or ".post(quote_service_addr)" in line
                )
                and "/getquote" in text
            ):
                emit("quote", "http", "POST /getquote")
            if caller == "checkout" and "KafkaProducerClient.Input() <-" in line:
                emit("kafka", "publish", "orders")
            if caller in ("accounting", "fraud-detection") and re.search(
                r"\bsubscribe\(|consumerGroup\.Consume\(", line, re.I
            ):
                emit("kafka", "consume", "orders")
            if caller == "chatbot" and "requests.post(" in line and "agentBaseUrl" in text:
                emit("agent", "http", "POST /prompt")
            if (
                caller == "load-generator"
                and "agent_endpoint" in line
                and "/prompt" in line
                and "client.post(" in text
            ):
                emit("agent", "http", "POST /prompt")
            if caller == "agent" and (
                "MCPAdapter(self.mcp_server_url)" in line
                or "connect_to_mcp_server(self.mcp_server_url)" in line
            ):
                emit("mcp", "http", "MCP /mcp")
    # Shared HTTP tools are copied into two different images. Attribute only registered tools.
    for folder, caller in paths.items():
        if caller not in ("agent", "mcp") or "shared/tools.py" not in read(folder + "Dockerfile"):
            continue
        file = "src/shared/tools.py"
        route = None
        for i, line in enumerate(read(file).splitlines(), 1):
            if 'url = f"http://{BASE_URL}' in line:
                route = line.split("BASE_URL}")[1].strip('"')
            if route and (m := re.search(r"await client\.(get|post|request)\(", line)):
                emit("frontend", "http", ("DELETE" if m[1] == "request" else m[1].upper()) + " " + route)
