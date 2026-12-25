use std::{
    io::{BufRead, BufReader, Read, Write},
    net::{TcpListener, TcpStream},
    sync::mpsc::{sync_channel, SyncSender},
    time::{Duration, Instant},
};
type Reply = Option<(String, u128, u128)>;
type Job = (Instant, String, SyncSender<(Reply, u128)>);
pub fn serve(kind: &str, start: Instant, mut handle: impl FnMut(&str) -> Reply) {
    let port = std::env::var("ALAN_PORT").map_or(4317, |s| {
        s.parse::<u16>().expect("ALAN_PORT must be numeric")
    });
    let listener = TcpListener::bind(("127.0.0.1", port)).unwrap();
    eprintln!("ready {kind} {} ms", start.elapsed().as_millis());
    let (send, recv) = sync_channel::<Job>(8);
    std::thread::spawn(move || {
        for sock in listener.incoming().flatten() {
            let tx = send.clone();
            std::thread::spawn(move || {
                let _ = connection(sock, tx);
            });
        }
    });
    for (at, cmd, reply) in recv {
        let queued = at.elapsed().as_nanos();
        let _ = reply.send((handle(&cmd), queued));
    }
}
fn connection(mut sock: TcpStream, tx: SyncSender<Job>) -> std::io::Result<()> {
    let port = sock.local_addr()?.port();
    let local = format!("localhost:{port}");
    let ip = format!("127.0.0.1:{port}");
    sock.set_nodelay(true)?;
    sock.set_read_timeout(Some(Duration::from_secs(60)))?;
    let mut reader = BufReader::new(sock.try_clone()?);
    loop {
        let mut line = String::new();
        if reader.read_line(&mut line)? == 0 {
            return Ok(());
        }
        let mut fields = line.split_whitespace();
        let method = fields.next().unwrap_or("");
        let path = fields.next().unwrap_or("").split('?').next().unwrap();
        let mut len = 0;
        let mut host = false;
        let mut foreign = false;
        loop {
            let mut h = String::new();
            if reader.read_line(&mut h)? == 0 {
                return Ok(());
            }
            if h == "\r\n" {
                break;
            }
            if let Some((name, v)) = h.trim().split_once(": ") {
                match name.to_lowercase().as_str() {
                    "content-length" => len = v.parse().unwrap_or(4097),
                    "host" => host = v == local || v == ip,
                    "origin" => {
                        foreign = !v
                            .strip_prefix("http://")
                            .is_some_and(|host| host == local || host == ip)
                    }
                    _ => (),
                }
            }
        }
        if !host || foreign || len > 4096 {
            return Ok(());
        }
        let mut body = vec![0; len];
        reader.read_exact(&mut body)?;
        let mut timing = (0, 0, 0);
        let mut status = "200 OK";
        let (mime, bytes) = if path == "/api" && method == "POST" {
            let (send, recv) = sync_channel(1);
            tx.send((
                Instant::now(),
                String::from_utf8_lossy(&body).into_owned(),
                send,
            ))
            .unwrap();
            let (r, q) = recv.recv().unwrap();
            let (v, c, s) = r.unwrap_or_else(|| {
                status = "409 Conflict";
                ("{}".into(), 0, 0)
            });
            timing = (q, c, s);
            ("application/json", v.into_bytes())
        } else if path == "/ping" {
            ("text/plain", vec![49])
        } else if path == "/"
            || ((path.starts_with("/assets/") || path == "/local.wasm") && !path.contains(".."))
        {
            let mime = if path.ends_with(".js") {
                "text/javascript"
            } else if path.ends_with(".css") {
                "text/css"
            } else if path.ends_with(".wasm") {
                "application/wasm"
            } else {
                "text/html"
            };
            let path = if path == "/" { "/index.html" } else { path };
            (
                mime,
                std::fs::read(format!("web5/node_modules/.dist{path}"))?,
            )
        } else {
            status = "404 Not Found";
            ("text/plain", vec![])
        };
        let mut wire=format!("HTTP/1.1 {status}\r\nContent-Type: {mime}\r\nCache-Control: no-store\r\nContent-Length: {}\r\nX-Phases: {},{},{}\r\n\r\n",bytes.len(),timing.0,timing.1,timing.2).into_bytes();
        wire.extend(bytes);
        sock.write_all(&wire)?;
    }
}
