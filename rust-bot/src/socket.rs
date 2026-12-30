//! The little of Socket.IO a bot needs, over one WebSocket: join a namespace, send and
//! receive events, answer pings.

use serde_json::{json, Value};
use std::io::ErrorKind;
use std::net::TcpStream;
use std::time::{Duration, Instant};
use tungstenite::stream::MaybeTlsStream;
use tungstenite::{Message, WebSocket};

/// The server pings every 25 seconds
const SILENCE: Duration = Duration::from_secs(60);

pub struct Socket {
    ws: WebSocket<MaybeTlsStream<TcpStream>>,
    namespace: String,
    heard: Instant,
}

pub type Result<T> = std::result::Result<T, String>;

impl Socket {
    /// `server` like https://example.com, `namespace` like /bot
    pub fn connect(server: &str, namespace: &str) -> Result<Socket> {
        let server = server.trim_end_matches('/');
        let server = server.strip_prefix("http").map_or_else(|| server.to_string(), |rest| format!("ws{rest}"));
        let (ws, _) = tungstenite::connect(format!("{server}/socket.io/?EIO=4&transport=websocket")).map_err(|e| e.to_string())?;
        // Reading gives up quickly, so the bot can also send what it has thought of
        let tcp = match ws.get_ref() {
            MaybeTlsStream::Plain(tcp) => tcp,
            MaybeTlsStream::Rustls(tls) => &tls.sock,
            _ => return Err("unknown kind of connection".into()),
        };
        tcp.set_read_timeout(Some(Duration::from_millis(20))).map_err(|e| e.to_string())?;
        tcp.set_nodelay(true).map_err(|e| e.to_string())?;
        Ok(Socket { ws, namespace: namespace.to_string(), heard: Instant::now() })
    }

    pub fn emit(&mut self, event: &str, data: Value) -> Result<()> {
        self.send(format!("42{},{}", self.namespace, json!([event, data])))
    }

    fn send(&mut self, text: String) -> Result<()> {
        self.ws.send(Message::Text(text)).map_err(|e| e.to_string())
    }

    /// The next event, or None if nothing came for a moment. "connect" is the first.
    pub fn receive(&mut self) -> Result<Option<(String, Value)>> {
        let text = match self.ws.read() {
            Ok(Message::Text(text)) => text,
            Ok(Message::Close(_)) => return Err("the server closed the connection".into()),
            Ok(_) => return Ok(None),
            Err(tungstenite::Error::Io(e)) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) => {
                return if self.heard.elapsed() > SILENCE { Err("the server went silent".into()) } else { Ok(None) };
            }
            Err(e) => return Err(e.to_string()),
        };
        self.heard = Instant::now();
        let in_namespace = |kind: &str| text.strip_prefix(kind)?.strip_prefix(&self.namespace);
        if text.starts_with('0') {
            self.send(format!("40{},", self.namespace))?;
        } else if text == "2" {
            self.send("3".into())?;
        } else if in_namespace("40").is_some() {
            return Ok(Some(("connect".into(), Value::Null)));
        } else if in_namespace("41").is_some() || in_namespace("44").is_some() {
            return Err(format!("the server refused: {text}"));
        } else if let Some(body) = in_namespace("42").and_then(|rest| rest.strip_prefix(',')) {
            let mut list: Vec<Value> = serde_json::from_str(body).map_err(|e| e.to_string())?;
            let data = if list.len() > 1 { list.swap_remove(1) } else { Value::Null };
            return Ok(list.first().and_then(Value::as_str).map(|name| (name.to_string(), data)));
        }
        Ok(None)
    }
}
